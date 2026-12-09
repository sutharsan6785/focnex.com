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
import { EditorialImage } from './EditorialImage';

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
      if (activeTab === 'past') return bMs - aMs;
      return aMs - bMs;
    });

    return list;
  }, [reminders, activeTab, categoryFilter, repeatFilter, searchQuery, nowMs, todayStr, taskLookup]);

  const tabs: Array<{ id: ReminderTab; label: string; count: number }> = [
    { id: 'upcoming', label: 'Upcoming', count: counts.upcoming },
    { id: 'today', label: 'Today', count: counts.today },
    { id: 'overdue', label: 'Overdue', count: counts.overdue },
    { id: 'past', label: 'Past & Done', count: counts.past },
    { id: 'all', label: 'All', count: counts.all },
  ];

  return (
    <div className="space-y-6">
      {/* Editorial Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E4DED3] dark:border-[#303541]">
        <div>
          <p className="text-[11px] uppercase tracking-[0.16em] text-[#9B8054] dark:text-[#C6A66B] font-medium">
            Timely Alerts
          </p>
          <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-medium text-[#252821] dark:text-[#F5F1E8] tracking-tight">
            Reminders
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-[#77786F] dark:text-[#A7A9B1] tabular-nums font-body">
            {counts.upcoming} upcoming · {counts.today} today
            {counts.overdue > 0 ? ` · ${counts.overdue} overdue` : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={() => onOpenNewReminder()}
          className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold btn-editorial-primary rounded-xl whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Reminder
        </button>
      </div>

      {/* Contextual Browser Notification Prompt */}
      {(!notificationsEnabled || browserPermission !== 'granted') && (
        <div className="editorial-subtle rounded-2xl px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            {browserPermission === 'denied' ? (
              <BellOff className="w-4 h-4 text-rose-700 dark:text-rose-400 mt-0.5 shrink-0" />
            ) : (
              <Bell className="w-4 h-4 text-[#9B8054] dark:text-[#C6A66B] mt-0.5 shrink-0" />
            )}
            <div className="min-w-0">
              <p className="text-sm font-medium text-[#252821] dark:text-[#F5F1E8]">
                {browserPermission === 'denied'
                  ? 'Browser notifications are blocked'
                  : browserPermission === 'unsupported'
                  ? 'Desktop browser notifications are unavailable here'
                  : 'Enable desktop alerts for scheduled reminders'}
              </p>
              <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] mt-0.5 font-body">
                {browserPermission === 'denied'
                  ? 'In-app alerts still work while FocusAI is open. Check Settings to re-enable browser permissions.'
                  : browserPermission === 'unsupported'
                  ? 'FocusAI will deliver in-app notification banners and chimes while this tab is open.'
                  : 'Permission is only requested when you opt in. Customize chimes and lead times in Settings.'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2 w-full sm:w-auto shrink-0">
            {browserPermission === 'denied' || browserPermission === 'unsupported' ? (
              <button
                type="button"
                onClick={onOpenSettings}
                className="w-full sm:w-auto min-h-[38px] px-4 py-2 text-xs font-medium btn-editorial-secondary rounded-xl whitespace-nowrap shrink-0"
              >
                Notification Settings
              </button>
            ) : (
              <button
                type="button"
                onClick={() => void onEnableNotifications()}
                className="w-full sm:w-auto min-h-[38px] px-4 py-2 text-xs font-semibold btn-editorial-primary rounded-xl whitespace-nowrap shrink-0"
              >
                Enable Desktop Alerts
              </button>
            )}
          </div>
        </div>
      )}

      {/* Filter & Search Toolbar */}
      <div className="editorial-surface rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="w-full lg:w-auto max-w-full min-w-0 flex items-center gap-1 p-1 bg-[#ECE8DF]/70 dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] rounded-xl overflow-x-auto">
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                    active
                      ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] shadow-xs border border-[#E4DED3]/80 dark:border-[#303541]'
                      : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
                  }`}
                >
                  {tab.label} ({tab.count})
                </button>
              );
            })}
          </div>

          <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full lg:w-auto">
            <select
              aria-label="Filter by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'All' | Category)}
              className="w-full sm:w-auto min-w-0 min-h-[40px] px-3 py-2 text-xs bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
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
              className="w-full sm:w-auto min-w-0 min-h-[40px] px-3 py-2 text-xs bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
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

        <div className="relative">
          <Search className="w-4 h-4 text-[#77786F] dark:text-[#A7A9B1] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search reminders by title, note, category, or linked task..."
            className="w-full min-h-[42px] pl-10 pr-4 py-2 text-sm bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] placeholder:text-[#77786F]/70 dark:placeholder:text-[#A7A9B1]/60 border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B] font-body"
          />
        </div>
      </div>

      {/* Hairline Reminders List */}
      <div className="editorial-surface rounded-2xl overflow-visible">
        {filteredReminders.length > 0 ? (
          <div className="divide-y divide-[#E4DED3] dark:divide-[#303541]">
            {filteredReminders.map((rem) => {
              const targetMs = getEffectiveReminderEpochMs(rem);
              const isCompleted = rem.status === 'completed';
              const isOverdue = !isCompleted && (rem.status === 'missed' || targetMs < nowMs - 60000);
              const linkedTask = rem.taskId ? taskLookup.get(rem.taskId) : undefined;
              const snoozeOpen = openSnoozeId === rem.reminderId;

              return (
                <div
                  key={rem.reminderId}
                  className="px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[#F5F2EC]/65 dark:hover:bg-[#171B24]/60 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start gap-2.5">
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
                            ? 'text-[#829080] dark:text-[#C6A66B] cursor-default'
                            : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#9B8054] dark:hover:text-[#C6A66B]'
                        }`}
                      >
                        <CheckCircle2 className="w-[18px] h-[18px]" />
                      </button>

                      <div className="min-w-0 flex-1 pt-0.5">
                        <div className="flex items-center gap-2 flex-wrap">
                          <button
                            type="button"
                            onClick={() => onEditReminder(rem)}
                            className={`text-sm font-medium text-left break-words hover:text-[#9B8054] dark:hover:text-[#C6A66B] transition-colors ${
                              isCompleted
                                ? 'line-through text-[#77786F] dark:text-[#A7A9B1]/65'
                                : 'text-[#252821] dark:text-[#F5F1E8]'
                            }`}
                          >
                            {rem.title}
                          </button>

                          {isOverdue && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-rose-700 dark:text-rose-400">
                              <AlertCircle className="w-3.5 h-3.5" />
                              Overdue
                            </span>
                          )}
                          {rem.status === 'snoozed' && !isOverdue && (
                            <span className="inline-flex items-center gap-1 text-xs font-medium text-[#9B8054] dark:text-[#C6A66B]">
                              <AlarmClock className="w-3.5 h-3.5" />
                              Snoozed
                            </span>
                          )}
                          {isCompleted && (
                            <span className="text-xs font-medium text-[#829080] dark:text-[#7189A8]">
                              Completed
                            </span>
                          )}
                        </div>

                        {rem.description && (
                          <p className="mt-1 text-xs text-[#77786F] dark:text-[#A7A9B1] line-clamp-2 break-words font-body leading-relaxed">
                            {rem.description}
                          </p>
                        )}

                        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#77786F] dark:text-[#A7A9B1]">
                          <span className="tabular-nums text-[#252821] dark:text-[#F5F1E8]/85">
                            {formatDisplayDate(rem.date, todayStr)} · {formatDisplayTime(rem.time)}
                          </span>
                          {!isCompleted && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span
                                className={`tabular-nums ${
                                  isOverdue
                                    ? 'text-rose-700 dark:text-rose-400 font-medium'
                                    : 'text-[#9B8054] dark:text-[#C6A66B]'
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
                              <span className="inline-flex items-center gap-1 text-[#252821] dark:text-[#F5F1E8]">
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
                              <span className="inline-flex items-center gap-1 text-[#829080] dark:text-[#7189A8] max-w-full">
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
                            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium btn-editorial-secondary rounded-lg whitespace-nowrap shrink-0"
                          >
                            <AlarmClock className="w-3.5 h-3.5" />
                            Snooze
                          </button>

                          {snoozeOpen && (
                            <div className="absolute left-0 lg:left-auto lg:right-0 mt-1.5 w-40 bg-[#FFFEFA] dark:bg-[#1D2330] border border-[#E4DED3] dark:border-[#303541] rounded-xl shadow-lg py-1 z-30">
                              <button
                                type="button"
                                onClick={() => {
                                  setOpenSnoozeId(null);
                                  void onSnoozeReminder(rem, defaultSnoozeMinutes);
                                }}
                                className="w-full min-h-[34px] text-left px-3 py-1.5 text-xs font-medium text-[#9B8054] dark:text-[#C6A66B] hover:bg-[#F5F2EC] dark:hover:bg-[#171B24]"
                              >
                                Default ({defaultSnoozeMinutes}m)
                              </button>
                              <div className="my-1 border-t border-[#E4DED3] dark:border-[#303541]" />
                              {SNOOZE_CHOICES.map((choice) => (
                                <button
                                  key={choice.minutes}
                                  type="button"
                                  onClick={() => {
                                    setOpenSnoozeId(null);
                                    void onSnoozeReminder(rem, choice.minutes);
                                  }}
                                  className="w-full min-h-[34px] text-left px-3 py-1.5 text-xs text-[#252821] dark:text-[#F5F1E8] hover:bg-[#F5F2EC] dark:hover:bg-[#171B24]"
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
                          className="inline-flex items-center justify-center px-3 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] hover:bg-[#ECE8DF]/75 dark:hover:bg-[#171B24] rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          Edit
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => onDuplicateReminder(rem)}
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium btn-editorial-secondary rounded-lg whitespace-nowrap shrink-0"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Schedule Again
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void onDeleteReminder(rem.reminderId)}
                      aria-label={`Delete reminder "${rem.title}"`}
                      className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 p-2 sm:p-1.5 flex items-center justify-center text-[#77786F] dark:text-[#A7A9B1] hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="px-6 py-14 flex flex-col items-center text-center">
            <div className="w-56 aspect-[16/9] rounded-xl overflow-hidden border border-[#E4DED3] dark:border-[#303541] mb-5">
              <EditorialImage imageKey="emptyDesk" className="w-full h-full" />
            </div>
            <h3 className="font-editorial text-xl font-medium text-[#252821] dark:text-[#F5F1E8]">
              No reminders scheduled
            </h3>
            <p className="mt-1.5 text-xs sm:text-sm text-[#77786F] dark:text-[#A7A9B1] max-w-sm font-body">
              {searchQuery || categoryFilter !== 'All' || repeatFilter !== 'All'
                ? 'Try clearing your search or filter selections.'
                : 'Schedule a reminder for timely browser and in-app alerts.'}
            </p>
            <button
              type="button"
              onClick={() => onOpenNewReminder()}
              className="mt-5 min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold btn-editorial-primary rounded-xl"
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
