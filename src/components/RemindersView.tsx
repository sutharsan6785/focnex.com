import { useMemo, useState } from 'react';
import {
  AlarmClock,
  AlertCircle,
  Bell,
  BellOff,
  CheckCircle2,
  Copy,
  Link2,
  Plus,
  Repeat,
  Search,
  Trash2,
} from 'lucide-react';
import {
  BrowserPermissionState,
  CATEGORIES,
  Category,
  ReminderFormInput,
  ReminderItem,
  REPEAT_OPTIONS,
  RepeatType,
  TaskItem,
} from '../types';
import {
  formatCountdown,
  formatDisplayDate,
  formatDisplayTime,
  getEffectiveReminderEpochMs,
  getTodayInTimezone,
} from '../utils/datetime';

type ReminderTab = 'upcoming' | 'today' | 'overdue' | 'past' | 'all';

interface RemindersViewProps {
  reminders: ReminderItem[];
  tasks: TaskItem[];
  timezone: string;
  nowMs: number;
  defaultSnoozeMinutes: number;
  browserPermission: BrowserPermissionState;
  notificationsEnabled: boolean;
  onEnableNotifications: () => Promise<void>;
  onOpenSettings: () => void;
  onOpenNewReminder: (prefill?: Partial<ReminderFormInput>) => void;
  onEditReminder: (reminder: ReminderItem) => void;
  onCompleteReminder: (reminder: ReminderItem) => Promise<void>;
  onSnoozeReminder: (reminder: ReminderItem, minutes: number) => Promise<void>;
  onDeleteReminder: (reminderId: string) => Promise<void>;
  onDuplicateReminder: (reminder: ReminderItem) => void;
}

const SNOOZE_CHOICES = [
  { label: '5 min', minutes: 5 },
  { label: '15 min', minutes: 15 },
  { label: '30 min', minutes: 30 },
  { label: '1 hour', minutes: 60 },
  { label: '3 hours', minutes: 180 },
];

export function RemindersView({
  reminders,
  tasks,
  timezone,
  nowMs,
  defaultSnoozeMinutes,
  browserPermission,
  notificationsEnabled,
  onEnableNotifications,
  onOpenSettings,
  onOpenNewReminder,
  onEditReminder,
  onCompleteReminder,
  onSnoozeReminder,
  onDeleteReminder,
  onDuplicateReminder,
}: RemindersViewProps) {
  const [activeTab, setActiveTab] = useState<ReminderTab>('upcoming');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | Category>('All');
  const [repeatFilter, setRepeatFilter] = useState<'All' | RepeatType>('All');
  const [openSnoozeId, setOpenSnoozeId] = useState<string | null>(null);

  const todayStr = getTodayInTimezone(timezone);

  const taskLookup = useMemo(() => {
    const map = new Map<string, TaskItem>();
    for (const t of tasks) map.set(t.taskId, t);
    return map;
  }, [tasks]);

  const counts = useMemo(() => {
    let upcoming = 0;
    let today = 0;
    let overdue = 0;
    let past = 0;

    for (const r of reminders) {
      const epoch = getEffectiveReminderEpochMs(r);
      if (r.status === 'completed') {
        past++;
        continue;
      }
      if (r.status === 'missed' || epoch < nowMs - 60000) {
        overdue++;
        past++;
      } else {
        upcoming++;
        if (r.date === todayStr) today++;
      }
    }
    return { upcoming, today, overdue, past, all: reminders.length };
  }, [reminders, nowMs, todayStr]);

  const filteredReminders = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();

    const list = reminders.filter((r) => {
      const epoch = getEffectiveReminderEpochMs(r);
      const isOverdue = r.status !== 'completed' && (r.status === 'missed' || epoch < nowMs - 60000);

      if (activeTab === 'upcoming' && (r.status === 'completed' || isOverdue)) return false;
      if (activeTab === 'today' && (r.status === 'completed' || isOverdue || r.date !== todayStr)) {
        return false;
      }
      if (activeTab === 'overdue' && !isOverdue) return false;
      if (activeTab === 'past' && r.status !== 'completed' && !isOverdue) return false;

      if (categoryFilter !== 'All' && r.category !== categoryFilter) return false;
      if (repeatFilter !== 'All' && r.repeatType !== repeatFilter) return false;

      if (q) {
        const linkedTaskTitle = r.taskId ? taskLookup.get(r.taskId)?.title || '' : '';
        const haystack = `${r.title} ${r.description} ${r.category} ${linkedTaskTitle}`.toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });

    list.sort((a, b) => {
      const aMs = getEffectiveReminderEpochMs(a);
      const bMs = getEffectiveReminderEpochMs(b);
      if (activeTab === 'past') return bMs - aMs; // Most recent past first
      return aMs - bMs; // Chronological ascending for upcoming/today/overdue
    });

    return list;
  }, [reminders, activeTab, categoryFilter, repeatFilter, searchQuery, nowMs, todayStr, taskLookup]);

  const tabs: Array<{ id: ReminderTab; label: string; count: number }> = [
    { id: 'upcoming', label: 'Upcoming', count: counts.upcoming },
    { id: 'today', label: 'Today', count: counts.today },
    { id: 'overdue', label: 'Overdue', count: counts.overdue },
    { id: 'past', label: 'Past & Completed', count: counts.past },
    { id: 'all', label: 'All', count: counts.all },
  ];

  return (
    <div className="space-y-4 sm:space-y-5">
      {/* Contextual Browser Notification Prompt (only asks when user clicks) */}
      {(!notificationsEnabled || browserPermission !== 'granted') && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl px-4 sm:px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            {browserPermission === 'denied' ? (
              <BellOff className="w-4 h-4 text-red-600 dark:text-red-400 mt-0.5 shrink-0" />
            ) : (
              <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400 mt-0.5 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                {browserPermission === 'denied'
                  ? 'Browser notifications are blocked'
                  : browserPermission === 'unsupported'
                  ? 'Desktop browser notifications are unavailable in this browser'
                  : 'Enable desktop alerts for scheduled reminders'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {browserPermission === 'denied'
                  ? 'In-app alerts still work while FocusAI is open. Open Settings for steps to re-enable browser notifications.'
                  : browserPermission === 'unsupported'
                  ? 'FocusAI will deliver in-app notification banners and sound chimes while this tab is open.'
                  : 'Permission is only requested when you opt in. Configure sounds and lead times anytime in Settings.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
            {browserPermission === 'denied' || browserPermission === 'unsupported' ? (
              <button
                type="button"
                onClick={onOpenSettings}
                className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Notification Settings
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void onEnableNotifications()}
                className="w-full sm:w-auto min-h-[42px] sm:min-h-0 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                Enable Browser Notifications
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 space-y-3">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="w-full lg:w-auto max-w-full min-w-0 flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg overflow-x-auto">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[38px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => onOpenNewReminder()}
            className="w-full sm:w-auto min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start lg:self-auto"
          >
            <Plus className="w-3.5 h-3.5" />
            New Reminder
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search reminders..."
              className="w-full min-h-[44px] sm:min-h-0 pl-9 pr-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
            />
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'All' | Category)}
              className="w-full sm:w-auto min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="All">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>

            <select
              aria-label="Filter by repeat cadence"
              value={repeatFilter}
              onChange={(e) => setRepeatFilter(e.target.value as 'All' | RepeatType)}
              className="w-full sm:w-auto min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg"
            >
              <option value="All">All Repeats</option>
              {REPEAT_OPTIONS.map((r) => (
                <option key={r} value={r}>
                  Repeat: {r}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {/* Reminders List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-visible">
        {filteredReminders.length > 0 ? (
          <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
            {filteredReminders.map((rem) => {
              const targetMs = getEffectiveReminderEpochMs(rem);
              const isCompleted = rem.status === 'completed';
              const isOverdue = !isCompleted && (rem.status === 'missed' || targetMs < nowMs - 60000);
              const linkedTask = rem.taskId ? taskLookup.get(rem.taskId) : undefined;
              const snoozeOpen = openSnoozeId === rem.reminderId;

              return (
                <div
                  key={rem.reminderId}
                  className="px-4 sm:px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-2">
                      <button
                        type="button"
                        disabled={isCompleted}
                        onClick={() => void onCompleteReminder(rem)}
                        aria-label={
                          isCompleted
                            ? `${rem.title} is completed`
                            : `Mark "${rem.title}" completed`
                        }
                        className={`min-h-[36px] min-w-[36px] -ml-2 -my-1.5 flex items-center justify-center shrink-0 transition-colors ${
                          isCompleted
                            ? 'text-emerald-600 dark:text-emerald-400 cursor-default'
                            : 'text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400'
                        }`}
                      >
                        <CheckCircle2 className="w-4 h-4" />
                      </button>

                      <div className="min-w-0 flex-1 pt-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => onEditReminder(rem)}
                            className={`text-sm font-medium text-left break-words hover:text-blue-600 dark:hover:text-blue-400 transition-colors ${
                              isCompleted
                                ? 'line-through text-slate-400 dark:text-slate-500'
                                : 'text-slate-900 dark:text-slate-100'
                            }`}
                          >
                            {rem.title}
                          </button>

                          {isOverdue && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-red-600 dark:text-red-400">
                              <AlertCircle className="w-3.5 h-3.5" />
                              Overdue
                            </span>
                          )}
                          {rem.status === 'snoozed' && !isOverdue && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                              <AlarmClock className="w-3.5 h-3.5" />
                              Snoozed
                            </span>
                          )}
                          {isCompleted && (
                            <span className="text-xs font-medium text-emerald-600 dark:text-emerald-400">
                              Completed
                            </span>
                          )}
                        </div>

                        {rem.description && (
                          <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 line-clamp-2 break-words">
                            {rem.description}
                          </p>
                        )}

                        <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono-tabular text-slate-700 dark:text-slate-300">
                            {formatDisplayDate(rem.date, todayStr)} · {formatDisplayTime(rem.time)}
                          </span>
                          {!isCompleted && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`tabular-nums ${
                                  isOverdue
                                    ? 'text-red-600 dark:text-red-400 font-medium'
                                    : 'text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {formatCountdown(targetMs, nowMs)}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{rem.category}</span>
                          <span aria-hidden="true">·</span>
                          <span>{rem.timezone}</span>
                          {rem.repeatType !== 'Never' && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300">
                                <Repeat className="w-3 h-3" />
                                {rem.repeatType}
                              </span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>
                            {rem.notificationEnabled
                              ? `Alert: ${rem.notificationType}`
                              : 'Alert muted'}
                          </span>
                          {linkedTask && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 max-w-full">
                                <Link2 className="w-3 h-3 shrink-0" />
                                <span className="truncate">Task: {linkedTask.title}</span>
                              </span>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Action Controls */}
                  <div className="flex flex-wrap items-center gap-1.5 pl-7 lg:pl-0 shrink-0 relative">
                    {!isCompleted ? (
                      <>
                        <div className="relative">
                          <button
                            type="button"
                            onClick={() =>
                              setOpenSnoozeId(snoozeOpen ? null : rem.reminderId)
                            }
                            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 min-h-[38px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
                          >
                            <AlarmClock className="w-3.5 h-3.5" />
                            Snooze
                          </button>

                          {snoozeOpen && (
                            <div className="absolute left-0 lg:left-auto lg:right-0 mt-1.5 w-40 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg shadow-lg py-1 z-30">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenSnoozeId(null);
                                  void onSnoozeReminder(rem, defaultSnoozeMinutes);
                                }}
                                className="w-full min-h-[36px] text-left px-3 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-slate-50 dark:hover:bg-slate-800"
                              >
                                Default ({defaultSnoozeMinutes}m)
                              </button>
                              <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                              {SNOOZE_CHOICES.map((choice) => (
                                <button
                                  key={choice.minutes}
                                  type="button"
                                  onClick={() => {
                                    setOpenSnoozeId(null);
                                    void onSnoozeReminder(rem, choice.minutes);
                                  }}
                                  className="w-full min-h-[36px] text-left px-3 py-1.5 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                                >
                                  +{choice.label}
                                </button>
                              ))}
                            </div>
                          )}
                        </div>

                        <button
                          type="button"
                          onClick={() => onEditReminder(rem)}
                          className="inline-flex items-center justify-center px-3 py-1.5 min-h-[38px] sm:min-h-0 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100/70 sm:bg-transparent dark:bg-slate-800/70 sm:dark:bg-transparent hover:bg-slate-200/70 sm:hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                        >
                          Edit
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onDuplicateReminder(rem)}
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 min-h-[38px] sm:min-h-0 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100/70 sm:bg-transparent dark:bg-slate-800/70 sm:dark:bg-transparent hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Schedule Again
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void onDeleteReminder(rem.reminderId)}
                      aria-label={`Delete reminder "${rem.title}"`}
                      className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-2 sm:p-1.5 flex items-center justify-center text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
              No reminders match this view
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {searchQuery || categoryFilter !== 'All' || repeatFilter !== 'All'
                ? 'Try clearing your search or filter selections.'
                : 'Create a reminder to schedule browser and in-app alerts.'}
            </p>
            <button
              type="button"
              onClick={() => onOpenNewReminder()}
              className="mt-4 min-h-[42px] sm:min-h-0 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Reminder
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
