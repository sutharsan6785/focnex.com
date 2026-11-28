import React, { useMemo, useState } from 'react';
import {
  AlarmClock,
  AlertCircle,
  ArrowRight,
  Bell,
  BellPlus,
  CalendarClock,
  CheckCircle2,
  Clock,
  Link2,
  Plus,
  Repeat,
  Sparkles,
} from 'lucide-react';
import {
  CATEGORIES,
  Category,
  NavSection,
  ReminderFormInput,
  ReminderItem,
  TaskItem,
} from '../types';
import {
  formatCountdown,
  formatDisplayDate,
  formatDisplayTime,
  getEffectiveReminderEpochMs,
  getTodayInTimezone,
} from '../utils/datetime';

interface DashboardViewProps {
  reminders: ReminderItem[];
  tasks: TaskItem[];
  timezone: string;
  defaultReminderTime: string;
  defaultSnoozeMinutes: number;
  nowMs: number;
  loading: boolean;
  onQuickCreateReminder: (input: ReminderFormInput) => Promise<void>;
  onOpenNewReminder: (prefill?: Partial<ReminderFormInput>) => void;
  onEditReminder: (reminder: ReminderItem) => void;
  onCompleteReminder: (reminder: ReminderItem) => Promise<void>;
  onSnoozeReminder: (reminder: ReminderItem, minutes: number) => Promise<void>;
  onNavigate: (section: NavSection) => void;
  onOpenNewTask: () => void;
  onCompleteTask: (task: TaskItem) => Promise<void>;
  onSeedSampleSchedule: () => Promise<void>;
}

export function DashboardView({
  reminders,
  tasks,
  timezone,
  defaultReminderTime,
  defaultSnoozeMinutes,
  nowMs,
  loading,
  onQuickCreateReminder,
  onOpenNewReminder,
  onEditReminder,
  onCompleteReminder,
  onSnoozeReminder,
  onNavigate,
  onOpenNewTask,
  onCompleteTask,
  onSeedSampleSchedule,
}: DashboardViewProps) {
  const todayStr = getTodayInTimezone(timezone);
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDate, setQuickDate] = useState(todayStr);
  const [quickTime, setQuickTime] = useState(defaultReminderTime || '09:00');
  const [quickCategory, setQuickCategory] = useState<Category>('Study');
  const [quickSaving, setQuickSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const taskLookup = useMemo(() => {
    const map = new Map<string, TaskItem>();
    for (const t of tasks) map.set(t.taskId, t);
    return map;
  }, [tasks]);

  const { overdueReminders, todayReminders, upcomingReminders, nextScheduled } = useMemo(() => {
    const active = reminders
      .filter((r) => r.status !== 'completed')
      .map((r) => ({ reminder: r, epochMs: getEffectiveReminderEpochMs(r) }))
      .sort((a, b) => a.epochMs - b.epochMs);

    const overdue: ReminderItem[] = [];
    const today: ReminderItem[] = [];
    const upcoming: ReminderItem[] = [];
    let next: { reminder: ReminderItem; epochMs: number } | null = null;

    for (const entry of active) {
      const { reminder, epochMs } = entry;
      if (reminder.status === 'missed' || epochMs < nowMs - 60000) {
        overdue.push(reminder);
      } else {
        if (!next) next = entry;
        if (reminder.date === todayStr) {
          today.push(reminder);
        } else {
          upcoming.push(reminder);
        }
      }
    }

    return {
      overdueReminders: overdue,
      todayReminders: today,
      upcomingReminders: upcoming,
      nextScheduled: next,
    };
  }, [reminders, nowMs, todayStr]);

  const activeTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'completed').slice(0, 6),
    [tasks]
  );

  const handleQuickAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title) return;
    setQuickSaving(true);
    try {
      await onQuickCreateReminder({
        title,
        description: '',
        date: quickDate || todayStr,
        time: quickTime || defaultReminderTime || '09:00',
        timezone,
        taskId: '',
        category: quickCategory,
        repeatType: 'Never',
        notificationType: 'Both',
        status: 'scheduled',
        notificationEnabled: true,
      });
      setQuickTitle('');
    } finally {
      setQuickSaving(false);
    }
  };

  const renderReminderRow = (rem: ReminderItem, variant: 'overdue' | 'today' | 'upcoming') => {
    const linkedTask = rem.taskId ? taskLookup.get(rem.taskId) : undefined;
    const targetMs = getEffectiveReminderEpochMs(rem);

    return (
      <div
        key={rem.reminderId}
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-3.5 px-5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2 min-w-0">
            <button
              type="button"
              onClick={() => void onCompleteReminder(rem)}
              aria-label={`Mark "${rem.title}" completed`}
              className="text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors shrink-0"
            >
              <CheckCircle2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onEditReminder(rem)}
              className="text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-blue-600 dark:hover:text-blue-400 truncate text-left transition-colors"
            >
              {rem.title}
            </button>
          </div>
          <div className="mt-1 pl-6 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
            <span
              className={`font-mono-tabular font-medium ${
                variant === 'overdue'
                  ? 'text-red-600 dark:text-red-400'
                  : rem.status === 'snoozed'
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-slate-700 dark:text-slate-300'
              }`}
            >
              {formatDisplayDate(rem.date, todayStr)} · {formatDisplayTime(rem.time)}
            </span>
            <span aria-hidden="true">·</span>
            <span>{rem.category}</span>
            {rem.repeatType !== 'Never' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Repeat className="w-3 h-3" />
                  {rem.repeatType}
                </span>
              </>
            )}
            {rem.status === 'snoozed' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-amber-600 dark:text-amber-400 font-medium">Snoozed</span>
              </>
            )}
            {variant === 'overdue' && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-red-600 dark:text-red-400 font-medium tabular-nums">
                  {formatCountdown(targetMs, nowMs)}
                </span>
              </>
            )}
            {linkedTask && (
              <>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1 text-blue-600 dark:text-blue-400 truncate max-w-[200px]">
                  <Link2 className="w-3 h-3 shrink-0" />
                  <span className="truncate">{linkedTask.title}</span>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex items-center gap-1.5 pl-6 sm:pl-0 shrink-0">
          <button
            type="button"
            onClick={() => void onSnoozeReminder(rem, defaultSnoozeMinutes)}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <AlarmClock className="w-3.5 h-3.5" />
            Snooze
          </button>
          <button
            type="button"
            onClick={() => onEditReminder(rem)}
            className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Edit
          </button>
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-24 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse"
            />
          ))}
        </div>
        <div className="h-64 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Due Today</p>
          <p className="mt-2 text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
            {todayReminders.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Scheduled in {timezone}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Upcoming</p>
          <p className="mt-2 text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
            {upcomingReminders.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Future scheduled alerts
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Overdue &amp; Missed</p>
          <p
            className={`mt-2 text-2xl font-semibold font-mono-tabular ${
              overdueReminders.length > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {overdueReminders.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {overdueReminders.length > 0 ? 'Needs attention or snooze' : 'All caught up'}
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Active Tasks</p>
          <p className="mt-2 text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
            {tasks.filter((t) => t.status !== 'completed').length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {tasks.filter((t) => t.status === 'completed').length} completed total
          </p>
        </div>
      </div>

      {/* Empty Workspace Onboarding Bar */}
      {reminders.length === 0 && tasks.length === 0 && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Your FocusAI workspace is ready
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Create your first reminder below, or load a sample schedule of tasks and linked reminders in Firestore to test notifications right away.
            </p>
          </div>
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              disabled={seeding}
              onClick={async () => {
                setSeeding(true);
                try {
                  await onSeedSampleSchedule();
                } finally {
                  setSeeding(false);
                }
              }}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              {seeding ? 'Loading...' : 'Load Sample Schedule'}
            </button>
            <button
              type="button"
              onClick={() => onOpenNewReminder()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              New Reminder
            </button>
          </div>
        </div>
      )}

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-6 items-start">
        {/* Left 2 Columns: Dedicated Reminders Section */}
        <div className="xl:col-span-2 space-y-6">
          {/* Next Scheduled Reminder Spotlight */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between gap-4 mb-4">
              <div className="flex items-center gap-2">
                <CalendarClock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Next Scheduled Reminder
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reminders')}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                All Reminders
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {nextScheduled ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono-tabular font-semibold text-blue-600 dark:text-blue-400">
                      {formatCountdown(nextScheduled.epochMs, nowMs)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono-tabular">
                      {formatDisplayDate(nextScheduled.reminder.date, todayStr)} at{' '}
                      {formatDisplayTime(nextScheduled.reminder.time)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{nextScheduled.reminder.category}</span>
                    {nextScheduled.reminder.repeatType !== 'Never' && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span>{nextScheduled.reminder.repeatType}</span>
                      </>
                    )}
                  </div>
                  <h3 className="mt-1.5 text-lg font-semibold text-slate-900 dark:text-slate-100 truncate">
                    {nextScheduled.reminder.title}
                  </h3>
                  {nextScheduled.reminder.description && (
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 line-clamp-2">
                      {nextScheduled.reminder.description}
                    </p>
                  )}
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void onCompleteReminder(nextScheduled.reminder)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Complete
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onSnoozeReminder(nextScheduled.reminder, defaultSnoozeMinutes)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <AlarmClock className="w-3.5 h-3.5" />
                    Snooze {defaultSnoozeMinutes}m
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No upcoming reminders scheduled right now.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenNewReminder()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0 self-start"
                >
                  <BellPlus className="w-3.5 h-3.5" />
                  Schedule Reminder
                </button>
              </div>
            )}
          </section>

          {/* Quick Reminder Creation Bar */}
          <form
            onSubmit={handleQuickAdd}
            className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4"
          >
            <div className="flex flex-col md:flex-row items-stretch md:items-center gap-2.5">
              <input
                type="text"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Quick add a reminder..."
                maxLength={140}
                className="flex-1 min-w-0 px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
              />
              <div className="flex flex-wrap sm:flex-nowrap items-center gap-2">
                <input
                  type="date"
                  aria-label="Quick reminder date"
                  value={quickDate}
                  onChange={(e) => setQuickDate(e.target.value)}
                  className="px-2.5 py-2 text-xs font-mono-tabular bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <input
                  type="time"
                  aria-label="Quick reminder time"
                  value={quickTime}
                  onChange={(e) => setQuickTime(e.target.value)}
                  className="px-2.5 py-2 text-xs font-mono-tabular bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <select
                  aria-label="Quick reminder category"
                  value={quickCategory}
                  onChange={(e) => setQuickCategory(e.target.value as Category)}
                  className="px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <button
                  type="submit"
                  disabled={quickSaving || !quickTitle.trim()}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {quickSaving ? 'Adding...' : 'Add'}
                </button>
              </div>
            </div>
          </form>

          {/* Overdue & Missed Reminders */}
          {overdueReminders.length > 0 && (
            <section className="bg-white dark:bg-slate-900 border border-red-200 dark:border-red-900/70 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-red-100 dark:border-red-900/50 flex items-center justify-between">
                <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
                  <AlertCircle className="w-4 h-4" />
                  <h2 className="text-sm font-semibold">
                    Overdue &amp; Missed ({overdueReminders.length})
                  </h2>
                </div>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Chronological order
                </span>
              </div>
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {overdueReminders.map((r) => renderReminderRow(r, 'overdue'))}
              </div>
            </section>
          )}

          {/* Today's Reminders */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Bell className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Today&apos;s Reminders ({todayReminders.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onOpenNewReminder({ date: todayStr })}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                + Add for today
              </button>
            </div>
            {todayReminders.length > 0 ? (
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {todayReminders.map((r) => renderReminderRow(r, 'today'))}
              </div>
            ) : (
              <div className="px-5 py-8 text-center">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No remaining reminders scheduled for today.
                </p>
              </div>
            )}
          </section>

          {/* Upcoming Reminders */}
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-slate-500 dark:text-slate-400" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  Upcoming Reminders ({upcomingReminders.length})
                </h2>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('calendar')}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
              >
                Open Calendar
              </button>
            </div>
            {upcomingReminders.length > 0 ? (
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {upcomingReminders.slice(0, 8).map((r) => renderReminderRow(r, 'upcoming'))}
              </div>
            ) : (
              <div className="px-5 py-8 text-center">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No upcoming reminders scheduled after today.
                </p>
              </div>
            )}
          </section>
        </div>

        {/* Right Column: Integrated Tasks Summary */}
        <div className="space-y-6">
          <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Active Tasks
              </h2>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={onOpenNewTask}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0"
                >
                  + Task
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate('tasks')}
                  className="text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 whitespace-nowrap shrink-0"
                >
                  View all
                </button>
              </div>
            </div>

            {activeTasks.length > 0 ? (
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {activeTasks.map((task) => {
                  const linkedCount = reminders.filter(
                    (r) => r.taskId === task.taskId && r.status !== 'completed'
                  ).length;

                  return (
                    <div key={task.taskId} className="px-5 py-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => void onCompleteTask(task)}
                            aria-label={`Complete task "${task.title}"`}
                            className="mt-0.5 text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors shrink-0"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                          <div className="min-w-0">
                            <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                              {task.title}
                            </p>
                            <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                              <span className="font-mono-tabular">
                                {formatDisplayDate(task.dueDate, todayStr)}
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{task.category}</span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  task.priority === 'high'
                                    ? 'text-red-600 dark:text-red-400 font-medium'
                                    : task.priority === 'medium'
                                    ? 'text-amber-600 dark:text-amber-400 font-medium'
                                    : ''
                                }
                              >
                                {task.priority.charAt(0).toUpperCase() + task.priority.slice(1)}
                              </span>
                              {linkedCount > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-blue-600 dark:text-blue-400 tabular-nums">
                                    {linkedCount} reminder{linkedCount > 1 ? 's' : ''}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() =>
                            onOpenNewReminder({
                              title: task.title,
                              date: task.dueDate,
                              time: task.dueTime || defaultReminderTime,
                              category: task.category,
                              taskId: task.taskId,
                            })
                          }
                          title="Add reminder for this task"
                          aria-label={`Add reminder for ${task.title}`}
                          className="p-1.5 text-slate-400 hover:text-blue-600 dark:hover:text-blue-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors shrink-0"
                        >
                          <BellPlus className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="px-5 py-8 text-center">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No active tasks yet.
                </p>
                <button
                  type="button"
                  onClick={onOpenNewTask}
                  className="mt-3 inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Task
                </button>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
