import { AlarmClock, AlertCircle, BellRing, CheckCircle2, Clock, X } from 'lucide-react';
import { ActiveAlert, ReminderItem } from '../types';
import { formatDisplayTime } from '../utils/datetime';

interface NotificationBannerProps {
  alerts: ActiveAlert[];
  defaultSnoozeMinutes: number;
  onComplete: (reminder: ReminderItem, alertId: string) => Promise<void>;
  onSnooze: (reminder: ReminderItem, minutes: number, alertId: string) => Promise<void>;
  onDismiss: (alertId: string) => void;
  onInspect: (reminder: ReminderItem) => void;
}

export function NotificationBanner({
  alerts,
  defaultSnoozeMinutes,
  onComplete,
  onSnooze,
  onDismiss,
  onInspect,
}: NotificationBannerProps) {
  if (alerts.length === 0) return null;

  return (
    <div
      className="fixed top-3 left-3 right-3 sm:top-4 sm:left-auto sm:right-4 z-50 flex flex-col gap-3 sm:w-full sm:max-w-sm pointer-events-none"
      aria-live="assertive"
    >
      {alerts.map((alert) => {
        const isMissed = alert.kind === 'missed';
        const isUpcoming = alert.kind === 'upcoming';
        const label = isMissed
          ? 'Missed Reminder'
          : isUpcoming
          ? 'Upcoming Reminder'
          : 'Reminder Due';

        return (
          <div
            key={alert.id}
            className="pointer-events-auto bg-[#FFFEFA] dark:bg-[#1D2330] border border-[#E4DED3] dark:border-[#303541] rounded-2xl shadow-xl p-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <div className="mt-0.5 shrink-0">
                  {isMissed ? (
                    <AlertCircle className="w-4 h-4 text-rose-700 dark:text-rose-400" />
                  ) : isUpcoming ? (
                    <Clock className="w-4 h-4 text-[#9B8054] dark:text-[#C6A66B]" />
                  ) : (
                    <BellRing className="w-4 h-4 text-[#9B8054] dark:text-[#C6A66B]" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-xs">
                    <span
                      className={`font-medium ${
                        isMissed
                          ? 'text-rose-700 dark:text-rose-400'
                          : 'text-[#9B8054] dark:text-[#C6A66B]'
                      }`}
                    >
                      {label}
                    </span>
                    <span className="text-[#77786F] dark:text-[#A7A9B1]" aria-hidden="true">
                      ·
                    </span>
                    <span className="tabular-nums text-[#77786F] dark:text-[#A7A9B1]">
                      {formatDisplayTime(alert.reminder.time)}
                    </span>
                    <span className="text-[#77786F] dark:text-[#A7A9B1]" aria-hidden="true">
                      ·
                    </span>
                    <span className="text-[#77786F] dark:text-[#A7A9B1] truncate">
                      {alert.reminder.category}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => onInspect(alert.reminder)}
                    className="mt-1 text-left text-sm font-semibold text-[#252821] dark:text-[#F5F1E8] hover:text-[#9B8054] dark:hover:text-[#C6A66B] transition-colors block break-words w-full"
                  >
                    {alert.reminder.title}
                  </button>
                  {alert.reminder.description && (
                    <p className="mt-0.5 text-xs text-[#77786F] dark:text-[#A7A9B1] line-clamp-2 font-body">
                      {alert.reminder.description}
                    </p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => onDismiss(alert.id)}
                aria-label="Dismiss notification"
                className="min-h-[34px] min-w-[34px] -mt-1 -mr-1 flex items-center justify-center text-[#77786F] hover:text-[#252821] dark:text-[#A7A9B1] dark:hover:text-[#F5F1E8] rounded-lg transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="mt-3 pt-3 border-t border-[#E4DED3] dark:border-[#303541] flex flex-wrap items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => void onComplete(alert.reminder, alert.id)}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-semibold btn-editorial-primary rounded-lg whitespace-nowrap shrink-0"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                Complete
              </button>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => void onSnooze(alert.reminder, defaultSnoozeMinutes, alert.id)}
                  className="inline-flex items-center justify-center gap-1 px-2.5 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium btn-editorial-secondary rounded-lg whitespace-nowrap shrink-0"
                >
                  <AlarmClock className="w-3.5 h-3.5" />
                  Snooze {defaultSnoozeMinutes}m
                </button>
                <button
                  type="button"
                  onClick={() => void onSnooze(alert.reminder, 60, alert.id)}
                  className="px-2.5 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium btn-editorial-secondary rounded-lg whitespace-nowrap shrink-0"
                >
                  1h
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
