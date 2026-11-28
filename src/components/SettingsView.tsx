import { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  BellOff,
  CheckCircle2,
  Cloud,
  Globe,
  Moon,
  Send,
  ShieldAlert,
  Sun,
  Volume2,
} from 'lucide-react';
import { FIREBASE_MESSAGING_SENDER_ID, FIREBASE_PROJECT_ID } from '../firebase';
import {
  getNotificationCapability,
  NotificationCapability,
  registerFocusServiceWorker,
  requestBrowserNotificationPermission,
  showBrowserDesktopNotification,
} from '../services/pushArchitecture';
import { AppTheme, NotificationSettings, SoundTone, UserProfile } from '../types';
import { detectBrowserTimezone, getTimezoneOptions } from '../utils/datetime';
import { playNotificationSound } from '../utils/sound';

interface SettingsViewProps {
  profile: UserProfile;
  onUpdateProfile: (updates: {
    displayName?: string;
    timezone?: string;
    theme?: AppTheme;
    notificationSettings?: NotificationSettings;
  }) => Promise<void>;
  onPermissionSync: () => void;
}

const LEAD_TIME_OPTIONS = [5, 10, 15, 30, 60];
const SNOOZE_OPTIONS = [5, 10, 15, 30, 60];
const SOUND_TONES: Array<{ value: SoundTone; label: string }> = [
  { value: 'chime', label: 'Chime' },
  { value: 'bell', label: 'Bell' },
  { value: 'soft', label: 'Soft Pulse' },
  { value: 'none', label: 'Silent' },
];

export function SettingsView({
  profile,
  onUpdateProfile,
  onPermissionSync,
}: SettingsViewProps) {
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [timezone, setTimezone] = useState(profile.timezone);
  const [ns, setNs] = useState<NotificationSettings>(profile.notificationSettings);
  const [capability, setCapability] = useState<NotificationCapability>(() =>
    getNotificationCapability()
  );
  const [saving, setSaving] = useState(false);
  const [savedBanner, setSavedBanner] = useState('');
  const [swStatus, setSwStatus] = useState<string>('');
  const [testNotice, setTestNotice] = useState('');

  useEffect(() => {
    setDisplayName(profile.displayName);
    setTimezone(profile.timezone);
    setNs(profile.notificationSettings);
  }, [profile]);

  const timezoneOptions = getTimezoneOptions(timezone);

  const persistSettings = async (
    nextNs: NotificationSettings,
    extra?: { displayName?: string; timezone?: string; theme?: AppTheme }
  ) => {
    setSaving(true);
    setSavedBanner('');
    try {
      await onUpdateProfile({
        ...extra,
        notificationSettings: nextNs,
      });
      setSavedBanner('Settings saved to your Firestore profile.');
      window.setTimeout(() => setSavedBanner(''), 3000);
    } finally {
      setSaving(false);
    }
  };

  const handleToggleMasterNotifications = async () => {
    const nextEnabled = !ns.enabled;
    const cap = getNotificationCapability();
    let perm = cap.permission;

    // Only request browser permission when the user explicitly turns notifications ON
    if (nextEnabled && cap.supported && cap.permission === 'default') {
      perm = await requestBrowserNotificationPermission();
    }

    const updatedCap = getNotificationCapability();
    setCapability(updatedCap);
    onPermissionSync();

    const nextNs: NotificationSettings = {
      ...ns,
      enabled: nextEnabled && perm !== 'denied' ? true : nextEnabled,
      permissionStatus: updatedCap.permission,
    };
    setNs(nextNs);
    await persistSettings(nextNs);
  };

  const handleRequestPermissionClick = async () => {
    const result = await requestBrowserNotificationPermission();
    const updatedCap = getNotificationCapability();
    setCapability(updatedCap);
    onPermissionSync();

    const nextNs: NotificationSettings = {
      ...ns,
      enabled: result === 'granted' ? true : ns.enabled,
      permissionStatus: result,
    };
    setNs(nextNs);
    await persistSettings(nextNs);
  };

  const handleSendTestNotification = () => {
    setTestNotice('');
    const cap = getNotificationCapability();
    setCapability(cap);

    if (!cap.supported) {
      setTestNotice('This browser does not support the Web Notifications API.');
      return;
    }
    if (cap.permission !== 'granted') {
      setTestNotice('Browser notification permission is not granted yet.');
      return;
    }

    const ok = showBrowserDesktopNotification({
      title: 'FocusAI Test Reminder',
      body: `Desktop notifications are active in ${timezone}.`,
      tag: `focusai-test-${Date.now()}`,
    });

    if (ns.soundEnabled && ns.soundTone !== 'none') {
      playNotificationSound(ns.soundTone);
    }

    setTestNotice(
      ok
        ? 'Test desktop notification dispatched.'
        : 'Browser blocked the desktop notification popup.'
    );
  };

  const handleRegisterServiceWorker = async () => {
    const res = await registerFocusServiceWorker();
    if (res.registered) {
      setSwStatus(`Service worker registered (${res.scope}). Ready for FCM VAPID wiring.`);
    } else {
      setSwStatus(res.error || 'Could not register service worker.');
    }
  };

  return (
    <div className="max-w-4xl space-y-6">
      {savedBanner && (
        <div className="px-4 py-3 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          {savedBanner}
        </div>
      )}

      {/* 1. Profile, Timezone & Appearance */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Profile, Timezone &amp; Appearance
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Reminders are evaluated accurately in your configured IANA timezone.
          </p>
        </div>

        <div className="p-6 space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="settings-name"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Display Name
              </label>
              <input
                id="settings-name"
                type="text"
                maxLength={100}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
            </div>

            <div>
              <label
                htmlFor="settings-email"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Account Email
              </label>
              <input
                id="settings-email"
                type="email"
                disabled
                value={profile.email}
                className="w-full px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-950/60 text-slate-500 dark:text-slate-400 border border-slate-200 dark:border-slate-800 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-end">
            <div>
              <label
                htmlFor="settings-tz"
                className="flex items-center gap-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                <Globe className="w-3.5 h-3.5 text-slate-400" />
                User Timezone
              </label>
              <div className="flex items-center gap-2">
                <select
                  id="settings-tz"
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="flex-1 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
                >
                  {timezoneOptions.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => setTimezone(detectBrowserTimezone())}
                  className="px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  Auto-Detect
                </button>
              </div>
            </div>

            <div>
              <span className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Workspace Theme
              </span>
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg w-fit">
                <button
                  type="button"
                  onClick={() => void persistSettings(ns, { theme: 'light' })}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    profile.theme === 'light'
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Sun className="w-3.5 h-3.5" />
                  Light
                </button>
                <button
                  type="button"
                  onClick={() => void persistSettings(ns, { theme: 'dark' })}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    profile.theme === 'dark'
                      ? 'bg-slate-800 text-slate-100 shadow-xs'
                      : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <Moon className="w-3.5 h-3.5" />
                  Dark
                </button>
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() =>
                void persistSettings(ns, {
                  displayName: displayName.trim() || profile.displayName,
                  timezone,
                })
              }
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving...' : 'Save Profile & Timezone'}
            </button>
          </div>
        </div>
      </section>

      {/* 2. Notification Settings */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Notification Settings
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Persisted in your Firestore profile (`users/{profile.userId}`).
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={ns.enabled}
            aria-label="Enable notifications"
            onClick={() => void handleToggleMasterNotifications()}
            className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
              ns.enabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
            }`}
          >
            <span
              className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                ns.enabled ? 'translate-x-5' : 'translate-x-0.5'
              }`}
            />
          </button>
        </div>

        <div className="p-6 space-y-6">
          {/* Browser Notification Permission Block */}
          <div className="p-4 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-xl space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                {capability.permission === 'granted' ? (
                  <Bell className="w-4 h-4 text-emerald-600 dark:text-emerald-400 mt-0.5 shrink-0" />
                ) : capability.permission === 'denied' ? (
                  <BellOff className="w-4 h-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-amber-600 dark:text-amber-400 mt-0.5 shrink-0" />
                )}
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Browser Notification Permission:{' '}
                    <span
                      className={
                        capability.permission === 'granted'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : capability.permission === 'denied'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }
                    >
                      {capability.supported
                        ? capability.permission.charAt(0).toUpperCase() +
                          capability.permission.slice(1)
                        : 'Unavailable'}
                    </span>
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    {capability.permission === 'granted'
                      ? 'Desktop notifications are permitted while FocusAI is open.'
                      : capability.permission === 'denied'
                      ? 'Browser notifications are currently blocked by your browser settings and will not fire until re-enabled.'
                      : !capability.supported
                      ? 'Your current browser or embedded context does not expose the Web Notifications API.'
                      : 'Click "Request Permission" to allow desktop notifications when reminders are due.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {capability.supported && capability.permission === 'default' && (
                  <button
                    type="button"
                    onClick={() => void handleRequestPermissionClick()}
                    className="px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    Request Permission
                  </button>
                )}
                {capability.supported && capability.permission === 'granted' && (
                  <button
                    type="button"
                    onClick={handleSendTestNotification}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-500 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Send Test Notification
                  </button>
                )}
              </div>
            </div>

            {testNotice && (
              <p className="text-xs font-medium text-blue-600 dark:text-blue-400">{testNotice}</p>
            )}

            {/* Denied Recovery Guide */}
            {capability.permission === 'denied' && (
              <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-red-600 dark:text-red-400">
                  <ShieldAlert className="w-3.5 h-3.5" />
                  How to re-enable notifications in browser settings
                </div>
                <ul className="text-xs text-slate-600 dark:text-slate-400 space-y-1.5 list-disc pl-5">
                  <li>
                    <strong className="text-slate-800 dark:text-slate-200">Chrome / Edge:</strong>{' '}
                    Click the lock or site-settings icon in the address bar →{' '}
                    <em>Site settings</em> → set <em>Notifications</em> to <strong>Allow</strong>,
                    then reload FocusAI.
                  </li>
                  <li>
                    <strong className="text-slate-800 dark:text-slate-200">Safari (macOS):</strong>{' '}
                    Open <em>Safari → Settings → Websites → Notifications</em>, locate this site,
                    and change it to <strong>Allow</strong>.
                  </li>
                  <li>
                    <strong className="text-slate-800 dark:text-slate-200">Firefox:</strong> Click
                    the permissions icon next to the URL, clear the blocked Notifications setting,
                    and click Request Permission again.
                  </li>
                </ul>
              </div>
            )}
          </div>

          {/* Timing & Behavior Preferences */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label
                htmlFor="settings-default-time"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Default Reminder Time
              </label>
              <input
                id="settings-default-time"
                type="time"
                value={ns.defaultTime}
                onChange={(e) => setNs({ ...ns, defaultTime: e.target.value })}
                className="w-full px-3 py-2 text-sm font-mono-tabular bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              />
            </div>

            <div>
              <label
                htmlFor="settings-snooze"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Default Snooze Duration
              </label>
              <select
                id="settings-snooze"
                value={ns.snoozeDefaultMinutes}
                onChange={(e) => setNs({ ...ns, snoozeDefaultMinutes: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg"
              >
                {SNOOZE_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m >= 60 ? `${m / 60} hour` : `${m} minutes`}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label
                htmlFor="settings-lead"
                className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
              >
                Upcoming Alert Lead Time
              </label>
              <select
                id="settings-lead"
                disabled={!ns.upcomingAlertsEnabled}
                value={ns.upcomingLeadMinutes}
                onChange={(e) => setNs({ ...ns, upcomingLeadMinutes: Number(e.target.value) })}
                className="w-full px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-50"
              >
                {LEAD_TIME_OPTIONS.map((m) => (
                  <option key={m} value={m}>
                    {m} minutes before
                  </option>
                ))}
              </select>
            </div>
          </div>

          {/* Toggles List */}
          <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 border-t border-b border-slate-200/80 dark:border-slate-800/80">
            {[
              {
                key: 'notifyOnDue' as const,
                title: 'Notify at scheduled reminder time',
                desc: 'Deliver desktop and in-app notifications when a reminder reaches its scheduled time.',
                checked: ns.notifyOnDue,
              },
              {
                key: 'upcomingAlertsEnabled' as const,
                title: 'Upcoming reminder alerts',
                desc: `Send an early heads-up alert ${ns.upcomingLeadMinutes} minutes before a scheduled reminder.`,
                checked: ns.upcomingAlertsEnabled,
              },
              {
                key: 'notifyOnOverdue' as const,
                title: 'Missed & overdue reminder alerts',
                desc: 'Highlight reminders whose scheduled time passed while you were away.',
                checked: ns.notifyOnOverdue,
              },
              {
                key: 'soundEnabled' as const,
                title: 'Notification sound chime',
                desc: 'Play a gentle audio alert when a reminder triggers while FocusAI is open.',
                checked: ns.soundEnabled,
              },
            ].map((item) => (
              <div key={item.key} className="py-3.5 flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    {item.title}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">{item.desc}</p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={item.checked}
                  onClick={() => setNs({ ...ns, [item.key]: !item.checked })}
                  className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors ${
                    item.checked ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                      item.checked ? 'translate-x-5' : 'translate-x-0.5'
                    }`}
                  />
                </button>
              </div>
            ))}
          </div>

          {/* Sound Tone Picker */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Volume2 className="w-4 h-4 text-slate-400" />
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Sound Preference
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                aria-label="Notification sound tone"
                disabled={!ns.soundEnabled}
                value={ns.soundTone}
                onChange={(e) => setNs({ ...ns, soundTone: e.target.value as SoundTone })}
                className="px-3 py-1.5 text-xs bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg disabled:opacity-50"
              >
                {SOUND_TONES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={!ns.soundEnabled || ns.soundTone === 'none'}
                onClick={() => playNotificationSound(ns.soundTone)}
                className="px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Preview Sound
              </button>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="button"
              disabled={saving}
              onClick={() => void persistSettings(ns)}
              className="px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              {saving ? 'Saving...' : 'Save Notification Preferences'}
            </button>
          </div>
        </div>
      </section>

      {/* 3. Background & Push Notification Architecture (Real-World Limitation) */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4">
          <div className="flex items-center gap-2">
            <Cloud className="w-4 h-4 text-blue-600 dark:text-blue-400" />
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Background Push &amp; Firebase Cloud Messaging Readiness
            </h2>
          </div>
          <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
            Project: {FIREBASE_PROJECT_ID}
          </span>
        </div>

        <div className="p-6 space-y-4 text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          <p>
            <strong className="text-slate-900 dark:text-slate-100">Real-world browser limitation:</strong>{' '}
            Client-side timers and the Web Notifications API only fire while FocusAI is open in a
            browser tab. If the browser or website is completely closed, missed reminders are
            detected and surfaced automatically the next time you open FocusAI.
          </p>

          <p>
            To deliver guaranteed background push notifications even when FocusAI is closed, the
            application is pre-wired for{' '}
            <strong className="text-slate-900 dark:text-slate-100">
              Firebase Cloud Messaging (FCM)
            </strong>{' '}
            with a push-ready Service Worker (<code>/firebase-messaging-sw.js</code>) and an{' '}
            <code>fcmToken</code> field in your Firestore profile.
          </p>

          <div className="flex flex-wrap items-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => void handleRegisterServiceWorker()}
              className="px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              Register Notification Service Worker
            </button>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Service Worker API:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {capability.serviceWorkerSupported ? 'Supported' : 'Unsupported'}
              </strong>{' '}
              · Push API:{' '}
              <strong className="text-slate-800 dark:text-slate-200">
                {capability.pushManagerSupported ? 'Supported' : 'Unsupported'}
              </strong>
            </span>
          </div>

          {swStatus && (
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400">{swStatus}</p>
          )}

          <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <p className="font-semibold text-slate-900 dark:text-slate-100">
              Additional Firebase Configuration Required for Closed-Tab Push Delivery:
            </p>
            <ol className="list-decimal pl-5 space-y-1.5">
              <li>
                <strong>Enable Web Push Certificates (VAPID Key):</strong> In Firebase Console →
                Project Settings → Cloud Messaging (Sender ID:{' '}
                <code className="font-mono-tabular">{FIREBASE_MESSAGING_SENDER_ID}</code>), generate
                a Web Push key pair and pass it to <code>getToken(messaging, {'{ vapidKey }'})</code>{' '}
                to store the device token in <code>users/{'{userId}'}.notificationSettings.fcmToken</code>.
              </li>
              <li>
                <strong>Deploy Scheduled Cloud Function / Cloud Tasks Job:</strong> On a Firebase
                Blaze plan, deploy a 1-minute scheduled Cloud Function (<code>onSchedule</code>)
                that queries due Firestore <code>reminders</code> where{' '}
                <code>status == &quot;scheduled&quot;</code> and <code>notificationEnabled == true</code>,
                dispatches payloads via <code>admin.messaging().send()</code>, and writes{' '}
                <code>lastNotifiedAt</code> atomically to prevent duplicates.
              </li>
              <li>
                <strong>Service Worker Handling:</strong> <code>public/firebase-messaging-sw.js</code>{' '}
                already handles incoming <code>push</code> payloads and{' '}
                <code>notificationclick</code> actions (<em>Mark Completed</em> and{' '}
                <em>Snooze 15m</em>) and relays them back to FocusAI.
              </li>
            </ol>
          </div>
        </div>
      </section>
    </div>
  );
}
