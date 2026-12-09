import { useCallback, useEffect, useRef, useState } from 'react';
import {
  markReminderMissed,
  recordReminderNotified,
} from '../services/firestoreService';
import {
  getNotificationCapability,
  showBrowserDesktopNotification,
} from '../services/pushArchitecture';
import { ActiveAlert, NotificationSettings, ReminderItem } from '../types';
import { formatDisplayTime, getEffectiveReminderEpochMs } from '../utils/datetime';
import { playNotificationSound } from '../utils/sound';

interface UseReminderSchedulerParams {
  reminders: ReminderItem[];
  settings: NotificationSettings | null;
  onSelectReminder: (reminder: ReminderItem) => void;
  onCompleteReminder: (reminder: ReminderItem) => Promise<void>;
  onSnoozeReminder: (reminder: ReminderItem, minutes: number) => Promise<void>;
  onMarkReminderMissed?: (reminderId: string) => Promise<void>;
  onRecordReminderNotified?: (
    reminderId: string,
    kind: 'due' | 'lead',
    isoTimestamp: string
  ) => Promise<void>;
}

const MISSED_GRACE_MS = 2 * 60 * 1000; // 2 minutes after scheduled time => missed

export function useReminderScheduler({
  reminders,
  settings,
  onSelectReminder,
  onCompleteReminder,
  onSnoozeReminder,
  onMarkReminderMissed,
  onRecordReminderNotified,
}: UseReminderSchedulerParams) {
  const [activeAlerts, setActiveAlerts] = useState<ActiveAlert[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  // Session-level deduplication keys prevent double-firing even before Firestore echoes back
  const notifiedKeysRef = useRef<Set<string>>(new Set());
  const remindersRef = useRef<ReminderItem[]>(reminders);
  const settingsRef = useRef<NotificationSettings | null>(settings);
  const markMissedRef = useRef(onMarkReminderMissed);
  const recordNotifiedRef = useRef(onRecordReminderNotified);

  useEffect(() => {
    remindersRef.current = reminders;
  }, [reminders]);

  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);

  useEffect(() => {
    markMissedRef.current = onMarkReminderMissed;
    recordNotifiedRef.current = onRecordReminderNotified;
  }, [onMarkReminderMissed, onRecordReminderNotified]);

  const dismissAlert = useCallback((alertId: string) => {
    setActiveAlerts((prev) => prev.filter((a) => a.id !== alertId));
  }, []);

  const dismissAlertsForReminder = useCallback((reminderId: string) => {
    setActiveAlerts((prev) => prev.filter((a) => a.reminderId !== reminderId));
  }, []);

  const triggerAlert = useCallback(
    (reminder: ReminderItem, kind: 'due' | 'upcoming' | 'missed', leadMinutes?: number) => {
      const currentSettings = settingsRef.current;
      const now = Date.now();
      const alertId = `${reminder.reminderId}:${kind}:${reminder.date}:${reminder.time}:${reminder.snoozedUntil || 'base'}`;

      let desktopFired = false;
      const cap = getNotificationCapability();
      const allowDesktop =
        Boolean(currentSettings?.enabled) &&
        cap.supported &&
        cap.permission === 'granted' &&
        reminder.notificationEnabled &&
        reminder.notificationType !== 'In-App';

      if (allowDesktop) {
        const prefix =
          kind === 'upcoming'
            ? `Upcoming in ${leadMinutes ?? currentSettings?.upcomingLeadMinutes ?? 15} min: `
            : kind === 'missed'
            ? 'Missed Reminder: '
            : '';
        const bodyParts = [
          reminder.description || `${reminder.category} · ${formatDisplayTime(reminder.time)}`,
          reminder.repeatType !== 'Never' ? `Repeats ${reminder.repeatType}` : '',
        ].filter(Boolean);

        desktopFired = showBrowserDesktopNotification({
          title: `${prefix}${reminder.title}`,
          body: bodyParts.join(' · '),
          tag: alertId,
          onClick: () => onSelectReminder(reminder),
        });
      }

      const showInApp = reminder.notificationType !== 'Browser' || !desktopFired;
      if (showInApp) {
        setActiveAlerts((prev) => {
          if (prev.some((a) => a.id === alertId)) return prev;
          return [
            {
              id: alertId,
              reminderId: reminder.reminderId,
              reminder,
              kind,
              triggeredAt: now,
            },
            ...prev.slice(0, 4),
          ];
        });
      }

      if (currentSettings?.soundEnabled && currentSettings.soundTone !== 'none') {
        playNotificationSound(currentSettings.soundTone);
      }
    },
    [onSelectReminder]
  );

  const evaluateReminders = useCallback(() => {
    const currentNow = Date.now();
    setNowMs(currentNow);

    const currentSettings = settingsRef.current;
    const list = remindersRef.current;
    if (!currentSettings || list.length === 0) return;

    const leadMs = (currentSettings.upcomingLeadMinutes || 15) * 60 * 1000;
    const markMissedFn = markMissedRef.current || markReminderMissed;
    const recordNotifiedFn = recordNotifiedRef.current || recordReminderNotified;

    for (const rem of list) {
      if (rem.status === 'completed') continue;

      const scheduledMs = getEffectiveReminderEpochMs(rem);
      const occurrenceKey = `${rem.reminderId}:${rem.date}:${rem.time}:${rem.snoozedUntil || 'orig'}`;

      // 1. Missed reminder detection
      if ((rem.status === 'scheduled' || rem.status === 'snoozed') && currentNow > scheduledMs + MISSED_GRACE_MS) {
        const missedKey = `missed:${occurrenceKey}`;
        if (!notifiedKeysRef.current.has(missedKey)) {
          notifiedKeysRef.current.add(missedKey);
          void markMissedFn(rem.reminderId).catch(() => undefined);

          const alreadyNotifiedForOccurrence =
            Boolean(rem.lastNotifiedAt) && Date.parse(rem.lastNotifiedAt) >= scheduledMs - 60000;

          if (
            rem.notificationEnabled &&
            currentSettings.notifyOnOverdue &&
            !alreadyNotifiedForOccurrence
          ) {
            const iso = new Date(currentNow).toISOString();
            void recordNotifiedFn(rem.reminderId, 'due', iso).catch(() => undefined);
            triggerAlert({ ...rem, status: 'missed' }, 'missed');
          }
        }
        continue;
      }

      // 2. Due reminder trigger
      if (
        (rem.status === 'scheduled' || rem.status === 'snoozed') &&
        currentNow >= scheduledMs &&
        currentNow <= scheduledMs + MISSED_GRACE_MS
      ) {
        const dueKey = `due:${occurrenceKey}`;
        const alreadyNotified =
          Boolean(rem.lastNotifiedAt) && Date.parse(rem.lastNotifiedAt) >= scheduledMs - 60000;

        if (!notifiedKeysRef.current.has(dueKey) && !alreadyNotified) {
          notifiedKeysRef.current.add(dueKey);
          if (rem.notificationEnabled && currentSettings.notifyOnDue) {
            const iso = new Date(currentNow).toISOString();
            void recordNotifiedFn(rem.reminderId, 'due', iso).catch(() => undefined);
            triggerAlert(rem, 'due');
          }
        }
        continue;
      }

      // 3. Upcoming lead alert
      if (
        rem.status === 'scheduled' &&
        rem.notificationEnabled &&
        currentSettings.upcomingAlertsEnabled &&
        currentNow >= scheduledMs - leadMs &&
        currentNow < scheduledMs
      ) {
        const leadKey = `lead:${occurrenceKey}`;
        const alreadyLeadNotified =
          Boolean(rem.lastLeadNotifiedAt) &&
          Date.parse(rem.lastLeadNotifiedAt) >= scheduledMs - leadMs - 60000;

        if (!notifiedKeysRef.current.has(leadKey) && !alreadyLeadNotified) {
          notifiedKeysRef.current.add(leadKey);
          const iso = new Date(currentNow).toISOString();
          void recordNotifiedFn(rem.reminderId, 'lead', iso).catch(() => undefined);
          const minsRemaining = Math.max(1, Math.round((scheduledMs - currentNow) / 60000));
          triggerAlert(rem, 'upcoming', minsRemaining);
        }
      }
    }
  }, [triggerAlert]);

  // Run scheduler every 5 seconds and on tab focus/visibility restore
  useEffect(() => {
    evaluateReminders();
    const interval = window.setInterval(evaluateReminders, 5000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        evaluateReminders();
      }
    };
    window.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', evaluateReminders);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', evaluateReminders);
    };
  }, [evaluateReminders, reminders, settings]);

  // Listen for Service Worker notification action clicks (for FCM / Push notifications)
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('serviceWorker' in navigator)) return;

    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data || data.type !== 'FOCUSAI_NOTIFICATION_ACTION') return;
      const target = remindersRef.current.find((r) => r.reminderId === data.reminderId);
      if (!target) return;

      if (data.action === 'complete' && target.status !== 'completed') {
        void onCompleteReminder(target);
      } else if (data.action === 'snooze' && target.status !== 'completed') {
        const mins = settingsRef.current?.snoozeDefaultMinutes || 15;
        void onSnoozeReminder(target, mins);
      } else {
        onSelectReminder(target);
      }
    };

    navigator.serviceWorker.addEventListener('message', handleMessage);
    return () => navigator.serviceWorker.removeEventListener('message', handleMessage);
  }, [onCompleteReminder, onSelectReminder, onSnoozeReminder]);

  return {
    activeAlerts,
    nowMs,
    dismissAlert,
    dismissAlertsForReminder,
  };
}
