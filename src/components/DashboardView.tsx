import React, { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  AlarmClock,
  AlertCircle,
  ArrowRight,
  Bell,
  BellPlus,
  Bot,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  Clock,
  Link2,
  Plus,
  Repeat,
  Sparkles,
  TrendingUp,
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
  userName: string;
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
  onEditTask: (task: TaskItem) => void;
  onCompleteTask: (task: TaskItem) => Promise<void>;
  onSeedSampleSchedule: () => Promise<void>;
}

function getGreetingForHour(hour: number): string {
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}

export function DashboardView({
  userName,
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
  onEditTask,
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

  // Live formatted date, time, and greeting in user's configured timezone
  const { greeting, formattedDate, formattedClock } = useMemo(() => {
    const nowDate = new Date(nowMs);
    let hour = nowDate.getHours();
    let dateLabel = todayStr;
    let timeLabel = '';
    try {
      const hourStr = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hour: 'numeric',
        hour12: false,
      }).format(nowDate);
      hour = Number(hourStr) || hour;
      dateLabel = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        weekday: 'long',
        month: 'long',
        day: 'numeric',
        year: 'numeric',
      }).format(nowDate);
      timeLabel = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hour: 'numeric',
        minute: '2-digit',
        hour12: true,
      }).format(nowDate);
    } catch {
      dateLabel = nowDate.toDateString();
      timeLabel = nowDate.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    }
    return {
      greeting: getGreetingForHour(hour),
      formattedDate: dateLabel,
      formattedClock: timeLabel,
    };
  }, [nowMs, timezone, todayStr]);

  const taskLookup = useMemo(() => {
    const map = new Map<string, TaskItem>();
    for (const t of tasks) map.set(t.taskId, t);
    return map;
  }, [tasks]);

  const taskMetrics = useMemo(() => {
    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.status === 'completed').length;
    const pendingTasks = totalTasks - completedTasks;
    const completedReminders = reminders.filter((r) => r.status === 'completed').length;
    const combinedTotal = totalTasks + reminders.length;
    const combinedDone = completedTasks + completedReminders;
    const productivityPct =
      combinedTotal > 0 ? Math.round((combinedDone / combinedTotal) * 100) : 0;

    return {
      totalTasks,
      completedTasks,
      pendingTasks,
      productivityPct,
    };
  }, [tasks, reminders]);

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

  const todayTasks = useMemo(
    () => tasks.filter((t) => t.dueDate === todayStr && t.status !== 'completed'),
    [tasks, todayStr]
  );

  const activeTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'completed').slice(0, 6),
    [tasks]
  );

  // Recent Activities derived live from Firestore updatedAt/createdAt timestamps
  const recentActivities = useMemo(() => {
    type ActivityEntry = {
      id: string;
      kind: 'task' | 'reminder';
      title: string;
      statusLabel: string;
      category: string;
      timestampMs: number;
      completed: boolean;
      onOpen: () => void;
    };

    const items: ActivityEntry[] = [];
    for (const t of tasks) {
      const ts = t.updatedAt?.toMillis?.() ?? t.createdAt?.toMillis?.() ?? 0;
      items.push({
        id: `t-${t.taskId}`,
        kind: 'task',
        title: t.title,
        statusLabel:
          t.status === 'completed'
            ? 'Completed task'
            : t.status === 'in_progress'
            ? 'In progress'
            : 'Task scheduled',
        category: t.category,
        timestampMs: ts,
        completed: t.status === 'completed',
        onOpen: () => onEditTask(t),
      });
    }
    for (const r of reminders) {
      const ts = r.updatedAt?.toMillis?.() ?? r.createdAt?.toMillis?.() ?? 0;
      items.push({
        id: `r-${r.reminderId}`,
        kind: 'reminder',
        title: r.title,
        statusLabel:
          r.status === 'completed'
            ? 'Completed reminder'
            : r.status === 'snoozed'
            ? 'Snoozed reminder'
            : r.status === 'missed'
            ? 'Missed reminder'
            : 'Reminder set',
        category: r.category,
        timestampMs: ts,
        completed: r.status === 'completed',
        onOpen: () => onEditReminder(r),
      });
    }

    items.sort((a, b) => b.timestampMs - a.timestampMs);
    return items.slice(0, 6);
  }, [tasks, reminders, onEditTask, onEditReminder]);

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
        className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 sm:gap-3 py-3.5 px-4 sm:px-5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-start gap-2 min-w-0">
            <button
              type="button"
              onClick={() => void onCompleteReminder(rem)}
              aria-label={`Mark "${rem.title}" completed`}
              className="min-h-[36px] min-w-[36px] -ml-2 -my-1.5 flex items-center justify-center text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors shrink-0"
            >
              <CheckCircle2 className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => onEditReminder(rem)}
              className="text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 break-words sm:truncate text-left transition-colors min-w-0 flex-1 pt-0.5"
            >
              {rem.title}
            </button>
          </div>
          <div className="mt-1 pl-7 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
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
                <span className="inline-flex items-center gap-1 text-indigo-600 dark:text-indigo-400 max-w-full sm:max-w-[200px]">
                  <Link2 className="w-3 h-3 shrink-0" />
                  <span className="truncate">{linkedTask.title}</span>
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 pl-7 sm:pl-0 shrink-0">
          <button
            type="button"
            onClick={() => void onSnoozeReminder(rem, defaultSnoozeMinutes)}
            className="inline-flex items-center justify-center gap-1 px-3 py-1.5 min-h-[38px] sm:min-h-0 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100/80 sm:bg-transparent dark:bg-slate-800/80 sm:dark:bg-transparent hover:bg-slate-200/80 sm:hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            <AlarmClock className="w-3.5 h-3.5" />
            Snooze
          </button>
          <button
            type="button"
            onClick={() => onEditReminder(rem)}
            className="inline-flex items-center justify-center px-3 py-1.5 min-h-[38px] sm:min-h-0 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100/80 sm:bg-transparent dark:bg-slate-800/80 sm:dark:bg-transparent hover:bg-slate-200/80 sm:hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
          >
            Edit
          </button>
        </div>
      </div>
    );
  };

  if (loading) {
    return (
      <div className="space-y-4 sm:space-y-6">
        <div className="h-24 glass-surface border border-slate-200 dark:border-slate-800 rounded-2xl animate-pulse" />
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="h-28 glass-surface border border-slate-200 dark:border-slate-800 rounded-xl animate-pulse"
            />
          ))}
        </div>
        <div className="h-64 glass-surface border border-slate-200 dark:border-slate-800 rounded-2xl animate-pulse" />
      </div>
    );
  }

  const firstName = userName.trim().split(/\s+/)[0] || 'there';

  const statCards = [
    {
      label: 'Total Tasks',
      value: String(taskMetrics.totalTasks),
      sub: `${todayTasks.length} due today`,
      accent: 'text-slate-900 dark:text-white',
    },
    {
      label: 'Completed Tasks',
      value: String(taskMetrics.completedTasks),
      sub: `${reminders.filter((r) => r.status === 'completed').length} reminders done`,
      accent: 'text-emerald-600 dark:text-emerald-400',
    },
    {
      label: 'Pending Tasks',
      value: String(taskMetrics.pendingTasks),
      sub: `${overdueReminders.length} overdue alerts`,
      accent:
        overdueReminders.length > 0
          ? 'text-amber-600 dark:text-amber-400'
          : 'text-slate-900 dark:text-white',
    },
    {
      label: 'Productivity',
      value: `${taskMetrics.productivityPct}%`,
      sub: 'Overall completion rate',
      accent: 'text-indigo-600 dark:text-indigo-400',
      progress: taskMetrics.productivityPct,
    },
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Welcome Banner with Live Date/Time & Quick Actions */}
      <motion.section
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
        className="glass-surface border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
      >
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
            <span>{formattedDate}</span>
            <span aria-hidden="true">·</span>
            <span className="font-mono-tabular font-medium text-indigo-600 dark:text-indigo-400">
              {formattedClock}
            </span>
            <span aria-hidden="true">·</span>
            <span className="truncate">{timezone}</span>
          </div>
          <h2 className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-white font-display">
            {greeting}, {firstName}
          </h2>
          <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
            You have <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-200">{taskMetrics.pendingTasks}</span> pending tasks and{' '}
            <span className="font-mono-tabular font-semibold text-slate-900 dark:text-slate-200">{todayReminders.length}</span> reminders scheduled today.
          </p>
        </div>

        {/* Quick Action Buttons */}
        <div className="flex flex-wrap items-center gap-2 w-full lg:w-auto shrink-0">
          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={onOpenNewTask}
            className="flex-1 sm:flex-none min-h-[42px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white accent-gradient rounded-lg transition-all whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            New Task
          </motion.button>
          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => onOpenNewReminder()}
            className="flex-1 sm:flex-none min-h-[42px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <BellPlus className="w-3.5 h-3.5 shrink-0" />
            New Reminder
          </motion.button>
          <motion.button
            whileHover={{ y: -1 }}
            whileTap={{ scale: 0.98 }}
            type="button"
            onClick={() => onNavigate('assistant')}
            className="w-full sm:w-auto min-h-[42px] sm:min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950/60 border border-indigo-200 dark:border-indigo-800/70 hover:bg-indigo-100 dark:hover:bg-indigo-900/50 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Bot className="w-3.5 h-3.5 shrink-0" />
            Ask AI Assistant
          </motion.button>
        </div>
      </motion.section>

      {/* Animated Statistic Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {statCards.map((card, idx) => (
          <motion.div
            key={card.label}
            initial={{ opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, delay: idx * 0.04, ease: [0.16, 1, 0.3, 1] }}
            whileHover={{ y: -2 }}
            className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 min-w-0 transition-colors hover:border-indigo-500/40"
          >
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-medium text-slate-500 dark:text-slate-400 truncate">
                {card.label}
              </p>
              {card.progress !== undefined && (
                <TrendingUp className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
              )}
            </div>
            <p className={`mt-2 text-2xl sm:text-3xl font-bold font-mono-tabular ${card.accent}`}>
              {card.value}
            </p>
            {card.progress !== undefined ? (
              <div className="mt-2.5 h-1.5 bg-slate-200 dark:bg-slate-800 rounded-full overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${card.progress}%` }}
                  transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full accent-gradient rounded-full"
                />
              </div>
            ) : (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 truncate">{card.sub}</p>
            )}
          </motion.div>
        ))}
      </div>

      {/* Empty Workspace Onboarding Bar */}
      {reminders.length === 0 && tasks.length === 0 && (
        <div className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              Your FocusAI workspace is ready
            </h3>
            <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
              Create your first task or reminder, ask the AI Assistant to build your day, or load a
              sample schedule in Firestore.
            </p>
          </div>
          <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5 w-full sm:w-auto shrink-0">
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
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Sparkles className="w-4 h-4" />
              {seeding ? 'Loading...' : 'Load Sample Schedule'}
            </button>
            <button
              type="button"
              onClick={onOpenNewTask}
              className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white accent-gradient rounded-lg transition-all whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              Create Task
            </button>
          </div>
        </div>
      )}

      {/* Main 2-Column Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 sm:gap-6 items-start">
        {/* Left 2 Columns: Schedule & Reminders */}
        <div className="xl:col-span-2 space-y-5 sm:space-y-6 min-w-0">
          {/* Next Scheduled Reminder Spotlight */}
          <section className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2 min-w-0">
                <CalendarClock className="w-4 h-4 text-indigo-600 dark:text-indigo-400 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Next Scheduled Reminder
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reminders')}
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
              >
                All Reminders
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {nextScheduled ? (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                    <span className="font-mono-tabular font-semibold text-indigo-600 dark:text-indigo-400">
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
                  <h4 className="mt-1.5 text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 break-words sm:truncate">
                    {nextScheduled.reminder.title}
                  </h4>
                  {nextScheduled.reminder.description && (
                    <p className="mt-1 text-sm text-slate-600 dark:text-slate-400 line-clamp-2">
                      {nextScheduled.reminder.description}
                    </p>
                  )}
                </div>

                <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full sm:w-auto shrink-0">
                  <button
                    type="button"
                    onClick={() => void onCompleteReminder(nextScheduled.reminder)}
                    className="min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Complete
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void onSnoozeReminder(nextScheduled.reminder, defaultSnoozeMinutes)
                    }
                    className="min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <AlarmClock className="w-3.5 h-3.5" />
                    Snooze {defaultSnoozeMinutes}m
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-1">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  No upcoming reminders scheduled right now.
                </p>
                <button
                  type="button"
                  onClick={() => onOpenNewReminder()}
                  className="w-full sm:w-auto min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white accent-gradient rounded-lg transition-all whitespace-nowrap shrink-0"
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
            className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4"
          >
            <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
              <input
                type="text"
                value={quickTitle}
                onChange={(e) => setQuickTitle(e.target.value)}
                placeholder="Quick add a reminder..."
                maxLength={140}
                className="flex-1 min-w-0 min-h-[44px] sm:min-h-0 px-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500"
              />
              <div className="grid grid-cols-2 sm:flex sm:items-center gap-2 w-full lg:w-auto">
                <input
                  type="date"
                  aria-label="Quick reminder date"
                  value={quickDate}
                  onChange={(e) => setQuickDate(e.target.value)}
                  className="w-full sm:w-auto min-w-0 min-h-[44px] sm:min-h-0 px-2.5 py-2 text-xs font-mono-tabular bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <input
                  type="time"
                  aria-label="Quick reminder time"
                  value={quickTime}
                  onChange={(e) => setQuickTime(e.target.value)}
                  className="w-full sm:w-auto min-w-0 min-h-[44px] sm:min-h-0 px-2.5 py-2 text-xs font-mono-tabular bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg"
                />
                <select
                  aria-label="Quick reminder category"
                  value={quickCategory}
                  onChange={(e) => setQuickCategory(e.target.value as Category)}
                  className="w-full sm:w-auto min-w-0 min-h-[44px] sm:min-h-0 px-2.5 py-2 text-xs bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg"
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
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-medium text-white accent-gradient disabled:opacity-50 rounded-lg transition-all whitespace-nowrap shrink-0"
                >
                  <Plus className="w-3.5 h-3.5" />
                  {quickSaving ? 'Adding...' : 'Add'}
                </button>
              </div>
            </div>
          </form>

          {/* Overdue & Missed Reminders */}
          {overdueReminders.length > 0 && (
            <section className="glass-surface border border-red-200 dark:border-red-900/70 rounded-xl overflow-hidden">
              <div className="px-4 sm:px-5 py-3.5 border-b border-red-100 dark:border-red-900/50 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-red-600 dark:text-red-400">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <h3 className="text-sm font-semibold">
                    Overdue &amp; Missed ({overdueReminders.length})
                  </h3>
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

          {/* Today's Schedule (Reminders + Tasks Due Today) */}
          <section className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Bell className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Today&apos;s Schedule ({todayReminders.length + todayTasks.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onOpenNewReminder({ date: todayStr })}
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
              >
                + Add for today
              </button>
            </div>

            {todayReminders.length > 0 || todayTasks.length > 0 ? (
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {todayReminders.map((r) => renderReminderRow(r, 'today'))}
                {todayTasks.map((task) => (
                  <div
                    key={`today-task-${task.taskId}`}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-3.5 px-4 sm:px-5 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => void onCompleteTask(task)}
                        aria-label={`Complete task "${task.title}"`}
                        className="min-h-[36px] min-w-[36px] -ml-2 -my-1.5 flex items-center justify-center text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors shrink-0"
                      >
                        <CheckSquare className="w-4 h-4" />
                      </button>
                      <div className="min-w-0 flex-1 pt-0.5">
                        <button
                          type="button"
                          onClick={() => onEditTask(task)}
                          className="text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 text-left break-words transition-colors"
                        >
                          {task.title}
                        </button>
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span className="font-mono-tabular text-indigo-600 dark:text-indigo-400">
                            Task due today{task.dueTime ? ` · ${formatDisplayTime(task.dueTime)}` : ''}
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
                            {task.priority.charAt(0).toUpperCase() + task.priority.slice(1)} priority
                          </span>
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => onEditTask(task)}
                      className="self-start sm:self-center ml-7 sm:ml-0 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      Open
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="px-5 py-8 text-center">
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Nothing else scheduled for today. Enjoy focused deep work or ask FocusAI to plan ahead.
                </p>
              </div>
            )}
          </section>

          {/* Upcoming Reminders */}
          <section className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Clock className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Upcoming Reminders ({upcomingReminders.length})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('calendar')}
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
              >
                Open Calendar
              </button>
            </div>
            {upcomingReminders.length > 0 ? (
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {upcomingReminders.slice(0, 6).map((r) => renderReminderRow(r, 'upcoming'))}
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

        {/* Right Column: Active Tasks + Recent Activities */}
        <div className="space-y-5 sm:space-y-6 min-w-0">
          {/* Active Tasks */}
          <section className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Active Tasks
              </h3>
              <div className="flex items-center gap-3 shrink-0">
                <button
                  type="button"
                  onClick={onOpenNewTask}
                  className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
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
                    <div key={task.taskId} className="px-4 sm:px-5 py-3.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2 min-w-0">
                          <button
                            type="button"
                            onClick={() => void onCompleteTask(task)}
                            aria-label={`Complete task "${task.title}"`}
                            className="min-h-[36px] min-w-[36px] -ml-2 -my-1.5 flex items-center justify-center text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors shrink-0"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                          <div className="min-w-0 pt-0.5">
                            <button
                              type="button"
                              onClick={() => onEditTask(task)}
                              className="text-sm font-medium text-slate-900 dark:text-slate-100 hover:text-indigo-600 dark:hover:text-indigo-400 break-words sm:truncate text-left block max-w-full transition-colors"
                            >
                              {task.title}
                            </button>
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
                                  <span className="text-indigo-600 dark:text-indigo-400 tabular-nums">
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
                          className="min-h-[38px] min-w-[38px] flex items-center justify-center text-slate-400 hover:text-indigo-600 dark:hover:text-indigo-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors shrink-0"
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
                  className="mt-3 min-h-[40px] sm:min-h-0 inline-flex items-center gap-1.5 px-3.5 py-2 sm:py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors"
                >
                  <Plus className="w-3.5 h-3.5" />
                  Create Task
                </button>
              </div>
            )}
          </section>

          {/* Recent Activities Feed */}
          <section className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 sm:px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <Activity className="w-4 h-4 text-indigo-500 dark:text-indigo-400 shrink-0" />
                <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                  Recent Activity
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('analytics')}
                className="text-xs font-medium text-indigo-600 dark:text-indigo-400 hover:underline whitespace-nowrap shrink-0"
              >
                Analytics
              </button>
            </div>

            {recentActivities.length > 0 ? (
              <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
                {recentActivities.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    onClick={act.onOpen}
                    className="w-full text-left px-4 sm:px-5 py-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition-colors block"
                  >
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-medium ${
                          act.completed
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {act.statusLabel}
                      </span>
                      <span className="font-mono-tabular text-[11px] text-slate-400 shrink-0">
                        {act.timestampMs
                          ? new Date(act.timestampMs).toLocaleTimeString([], {
                              hour: 'numeric',
                              minute: '2-digit',
                            })
                          : 'Just now'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {act.title}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {act.category}
                    </p>
                  </button>
                ))}
              </div>
            ) : (
              <div className="px-5 py-8 text-center">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Activity appears here automatically as you add or complete tasks and reminders.
                </p>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
