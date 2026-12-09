import React, { useMemo, useState } from 'react';
import {
  addDays,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
} from 'date-fns';
import { motion } from 'motion/react';
import {
  AlarmClock,
  ArrowRight,
  Bell,
  Calendar as CalendarIcon,
  Check,
  CheckCircle2,
  Clock,
  MessageSquare,
  Plus,
  Repeat,
  Timer,
} from 'lucide-react';
import {
  CATEGORIES,
  Category,
  FocusSessionItem,
  NavSection,
  ReminderFormInput,
  ReminderItem,
  TaskFormInput,
  TaskItem,
  TaskPriority,
} from '../types';
import {
  formatCountdown,
  formatDisplayDate,
  formatDisplayTime,
  getEffectiveReminderEpochMs,
  getTodayInTimezone,
} from '../utils/datetime';
import { EditorialImage } from './EditorialImage';

interface DashboardViewProps {
  userName: string;
  dailyGoal?: number;
  reminders: ReminderItem[];
  tasks: TaskItem[];
  focusSessions?: FocusSessionItem[];
  timezone: string;
  defaultReminderTime: string;
  defaultSnoozeMinutes: number;
  nowMs: number;
  loading: boolean;
  onQuickCreateReminder: (input: ReminderFormInput) => Promise<void>;
  onQuickCreateTask?: (input: TaskFormInput) => Promise<void>;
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
  dailyGoal = 5,
  reminders,
  tasks,
  focusSessions = [],
  timezone,
  defaultReminderTime,
  defaultSnoozeMinutes,
  nowMs,
  loading,
  onQuickCreateReminder,
  onQuickCreateTask,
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
  const [captureTab, setCaptureTab] = useState<'task' | 'reminder'>('task');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickDate, setQuickDate] = useState(todayStr);
  const [quickTime, setQuickTime] = useState(defaultReminderTime || '09:00');
  const [quickCategory, setQuickCategory] = useState<Category>('Study');
  const [quickPriority, setQuickPriority] = useState<TaskPriority>('medium');
  const [quickSaving, setQuickSaving] = useState(false);
  const [seeding, setSeeding] = useState(false);

  const firstName = userName.trim().split(/\s+/)[0] || 'Guest';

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
      const parsed = Number(hourStr);
      if (!Number.isNaN(parsed)) hour = parsed % 24;

      dateLabel = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        weekday: 'long',
        month: 'long',
        day: 'numeric',
      }).format(nowDate);

      timeLabel = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hour: 'numeric',
        minute: '2-digit',
      }).format(nowDate);
    } catch {
      timeLabel = nowDate.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    }
    return {
      greeting: getGreetingForHour(hour),
      formattedDate: dateLabel,
      formattedClock: timeLabel,
    };
  }, [nowMs, timezone, todayStr]);

  // Real workspace computations (zero mock stats)
  const activeTasks = useMemo(() => tasks.filter((t) => t.status !== 'completed'), [tasks]);
  const completedTasks = useMemo(() => tasks.filter((t) => t.status === 'completed'), [tasks]);
  const overdueTasks = useMemo(
    () => activeTasks.filter((t) => t.dueDate < todayStr),
    [activeTasks, todayStr]
  );
  const todayTasks = useMemo(
    () => activeTasks.filter((t) => t.dueDate === todayStr),
    [activeTasks, todayStr]
  );
  const highPriorityTasks = useMemo(
    () => activeTasks.filter((t) => t.priority === 'high'),
    [activeTasks]
  );

  const activeReminders = useMemo(
    () =>
      reminders
        .filter((r) => r.status !== 'completed')
        .sort((a, b) => getEffectiveReminderEpochMs(a) - getEffectiveReminderEpochMs(b)),
    [reminders]
  );

  const overdueReminders = useMemo(
    () =>
      activeReminders.filter(
        (r) => r.status === 'missed' || getEffectiveReminderEpochMs(r) < nowMs - 60000
      ),
    [activeReminders, nowMs]
  );

  const completedReminders = useMemo(
    () => reminders.filter((r) => r.status === 'completed'),
    [reminders]
  );

  const completionPct = useMemo(() => {
    const total = tasks.length;
    if (total === 0) return 0;
    return Math.round((completedTasks.length / total) * 100);
  }, [tasks.length, completedTasks.length]);

  const goalProgressPct = Math.min(100, Math.round((completedTasks.length / Math.max(1, dailyGoal)) * 100));

  // Real Focus Mode summary
  const focusSummary = useMemo(() => {
    const focusOnly = focusSessions.filter((s) => s.mode === 'focus');
    const todayFocus = focusOnly.filter((s) => s.completedAt.slice(0, 10) === todayStr);
    const todayMinutes = todayFocus.reduce((sum, s) => sum + s.durationMinutes, 0);
    const totalMinutes = focusOnly.reduce((sum, s) => sum + s.durationMinutes, 0);
    return {
      todaySessions: todayFocus.length,
      todayMinutes,
      totalSessions: focusOnly.length,
      totalMinutes,
      latest: focusOnly[0] || null,
    };
  }, [focusSessions, todayStr]);

  // Mini Calendar Month Preview
  const miniCalendar = useMemo(() => {
    const anchor = parseISO(todayStr);
    const start = startOfWeek(startOfMonth(anchor), { weekStartsOn: 1 });
    const end = endOfWeek(endOfMonth(anchor), { weekStartsOn: 1 });
    const days = eachDayOfInterval({ start, end });
    const busyDates = new Set<string>();
    for (const t of activeTasks) busyDates.add(t.dueDate);
    for (const r of activeReminders) busyDates.add(r.date);
    return {
      monthLabel: format(anchor, 'MMMM yyyy'),
      days,
      anchor,
      busyDates,
    };
  }, [todayStr, activeTasks, activeReminders]);

  // Real AI workspace insight grounded strictly in actual items
  const workspaceInsight = useMemo(() => {
    if (overdueTasks.length > 0) {
      return `You have ${overdueTasks.length} overdue ${
        overdueTasks.length === 1 ? 'task' : 'tasks'
      }, beginning with "${overdueTasks[0].title}". Ask Focus AI to reschedule or sequence them into today's blocks.`;
    }
    if (highPriorityTasks.length > 0) {
      return `"${highPriorityTasks[0].title}" is your top priority right now. Consider running a 25-minute Focus Mode block on it before handling smaller items.`;
    }
    if (activeTasks.length > 0) {
      return `${activeTasks.length} active ${
        activeTasks.length === 1 ? 'task' : 'tasks'
      } and ${activeReminders.length} scheduled ${
        activeReminders.length === 1 ? 'reminder' : 'reminders'
      } are on track. Focus AI can time-block your day around them.`;
    }
    return 'Your workspace is clear. Capture your top priorities below or ask Focus AI to help structure today.';
  }, [overdueTasks, highPriorityTasks, activeTasks.length, activeReminders.length]);

  // Combined recent activity feed (real completed items + focus sessions)
  const recentActivity = useMemo(() => {
    const items: Array<{ id: string; title: string; meta: string; kind: 'task' | 'reminder' | 'focus' }> = [];
    for (const s of focusSessions.filter((x) => x.mode === 'focus').slice(0, 3)) {
      items.push({
        id: s.sessionId,
        title: s.taskTitle || `${s.durationMinutes} min focus session`,
        meta: `Focus · ${s.durationMinutes}m`,
        kind: 'focus',
      });
    }
    for (const t of completedTasks.slice(0, 4)) {
      items.push({
        id: t.taskId,
        title: t.title,
        meta: `Completed task · ${t.category}`,
        kind: 'task',
      });
    }
    for (const r of completedReminders.slice(0, 3)) {
      items.push({
        id: r.reminderId,
        title: r.title,
        meta: `Completed reminder · ${formatDisplayDate(r.date, todayStr)}`,
        kind: 'reminder',
      });
    }
    return items.slice(0, 6);
  }, [focusSessions, completedTasks, completedReminders, todayStr]);

  const handleQuickSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const title = quickTitle.trim();
    if (!title || quickSaving) return;
    setQuickSaving(true);
    try {
      if (captureTab === 'task' && onQuickCreateTask) {
        await onQuickCreateTask({
          title,
          description: '',
          dueDate: quickDate || todayStr,
          dueTime: '',
          category: quickCategory,
          priority: quickPriority,
          status: 'todo',
        });
      } else {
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
      }
      setQuickTitle('');
    } finally {
      setQuickSaving(false);
    }
  };

  const handleSeed = async () => {
    setSeeding(true);
    try {
      await onSeedSampleSchedule();
    } finally {
      setSeeding(false);
    }
  };

  const tomorrowStr = format(addDays(parseISO(todayStr), 1), 'yyyy-MM-dd');
  const upcomingTasks = useMemo(
    () =>
      [...activeTasks]
        .sort((a, b) => `${a.dueDate} ${a.dueTime || '23:59'}`.localeCompare(`${b.dueDate} ${b.dueTime || '23:59'}`))
        .slice(0, 6),
    [activeTasks]
  );

  if (loading) {
    return (
      <div className="space-y-8 animate-pulse">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-7 h-72 rounded-xl bg-[#ECE8DF] dark:bg-[#171B24]" />
          <div className="lg:col-span-5 h-72 rounded-xl bg-[#ECE8DF] dark:bg-[#171B24]" />
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
          <div className="lg:col-span-7 h-96 rounded-xl bg-[#ECE8DF] dark:bg-[#171B24]" />
          <div className="lg:col-span-5 h-96 rounded-xl bg-[#ECE8DF] dark:bg-[#171B24]" />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-9">
      {/* 1. Asymmetric Editorial Hero Split */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        {/* Hero Architectural Photography Panel (7 cols) */}
        <div className="lg:col-span-7 group relative min-h-[290px] sm:min-h-[330px] rounded-xl overflow-hidden border border-[#E4DED3] dark:border-[#303541] flex flex-col justify-between">
          <EditorialImage
            imageKey="dashboardHero"
            priority
            hoverZoom
            className="absolute inset-0 w-full h-full"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#10131A]/90 via-[#10131A]/40 to-[#10131A]/20"
          />

          {/* Top Editorial Date & Live Clock */}
          <div className="relative z-10 p-6 sm:p-7 flex flex-wrap items-center justify-between gap-2 text-xs text-[#F5F1E8]/85">
            <span>{formattedDate}</span>
            <span className="font-mono-tabular text-[#F5F1E8]">{formattedClock}</span>
          </div>

          {/* Bottom Welcome Typography & Direct Actions */}
          <div className="relative z-10 p-6 sm:p-7 space-y-5">
            <div className="space-y-2 max-w-xl">
              <h2 className="font-editorial text-3xl sm:text-4xl font-normal tracking-tight text-[#F5F1E8] leading-tight">
                {greeting}, {firstName}.
              </h2>
              <p className="text-sm text-[#F5F1E8]/80 leading-relaxed">
                {todayTasks.length > 0 || activeReminders.length > 0
                  ? `${todayTasks.length} ${todayTasks.length === 1 ? 'task' : 'tasks'} due today · ${activeReminders.length} upcoming ${activeReminders.length === 1 ? 'reminder' : 'reminders'} · ${completedTasks.length} of ${dailyGoal} daily goal completed.`
                  : 'Your day is open and unhurried. Add a priority or ask Focus AI to draft your schedule.'}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={onOpenNewTask}
                className="min-h-[40px] px-4 py-2 text-xs font-semibold bg-[#C6A66B] hover:bg-[#D5B982] text-[#10131A] rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Task
              </button>
              <button
                type="button"
                onClick={() => onNavigate('focus')}
                className="min-h-[40px] px-4 py-2 text-xs font-medium bg-[#10131A]/60 hover:bg-[#10131A]/80 text-[#F5F1E8] border border-[#F5F1E8]/20 backdrop-blur-xs rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Timer className="w-3.5 h-3.5 text-[#C6A66B]" />
                Focus Mode
              </button>
              <button
                type="button"
                onClick={() => onNavigate('assistant')}
                className="min-h-[40px] px-4 py-2 text-xs font-medium bg-[#10131A]/60 hover:bg-[#10131A]/80 text-[#F5F1E8] border border-[#F5F1E8]/20 backdrop-blur-xs rounded-lg inline-flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <MessageSquare className="w-3.5 h-3.5 text-[#C6A66B]" />
                Ask Focus AI
              </button>
            </div>
          </div>
        </div>

        {/* Right Editorial Productivity Summary Ledger (5 cols) */}
        <div className="lg:col-span-5 editorial-surface border rounded-xl p-6 sm:p-7 flex flex-col justify-between gap-6">
          <div className="space-y-4">
            <div className="flex items-baseline justify-between gap-3">
              <div>
                <p className="text-xs text-[#77786F] dark:text-[#A7A9B1]">Daily momentum</p>
                <h3 className="font-editorial text-2xl font-normal text-[#252821] dark:text-[#F5F1E8] mt-0.5">
                  Productivity Summary
                </h3>
              </div>
              <span className="font-editorial text-3xl text-[#9B8054] dark:text-[#C6A66B] tabular-nums">
                {completionPct}%
              </span>
            </div>

            {/* Smooth Progress Visualization */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs text-[#77786F] dark:text-[#A7A9B1] tabular-nums">
                <span>Task completion rate</span>
                <span>
                  {completedTasks.length} / {tasks.length} tasks
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#ECE8DF] dark:bg-[#171B24] overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${completionPct}%` }}
                  transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full rounded-full bg-[#9B8054] dark:bg-[#C6A66B]"
                />
              </div>

              <div className="flex items-center justify-between text-xs text-[#77786F] dark:text-[#A7A9B1] pt-1 tabular-nums">
                <span>Daily goal target</span>
                <span>
                  {completedTasks.length} / {dailyGoal} ({goalProgressPct}%)
                </span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-[#ECE8DF] dark:bg-[#171B24] overflow-hidden">
                <motion.div
                  initial={{ width: 0 }}
                  animate={{ width: `${goalProgressPct}%` }}
                  transition={{ duration: 0.6, delay: 0.08, ease: [0.16, 1, 0.3, 1] }}
                  className="h-full rounded-full bg-[#829080] dark:bg-[#7189A8]"
                />
              </div>
            </div>
          </div>

          {/* Hairline-separated 2x2 Key Metrics (No nested cards!) */}
          <div className="grid grid-cols-2 border-t border-[#E4DED3] dark:border-[#303541] pt-5 gap-x-6 gap-y-4">
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="text-left group"
            >
              <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] group-hover:text-[#9B8054] dark:group-hover:text-[#C6A66B] transition-colors">
                Pending Tasks
              </p>
              <p className="mt-1 text-2xl font-semibold text-[#252821] dark:text-[#F5F1E8] tabular-nums">
                {activeTasks.length}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('reminders')}
              className="text-left group"
            >
              <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] group-hover:text-[#9B8054] dark:group-hover:text-[#C6A66B] transition-colors">
                Active Reminders
              </p>
              <p className="mt-1 text-2xl font-semibold text-[#252821] dark:text-[#F5F1E8] tabular-nums">
                {activeReminders.length}
                {overdueReminders.length > 0 && (
                  <span className="ml-2 text-xs font-medium text-[#B94A48] dark:text-[#E07A73]">
                    {overdueReminders.length} overdue
                  </span>
                )}
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('focus')}
              className="text-left group"
            >
              <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] group-hover:text-[#9B8054] dark:group-hover:text-[#C6A66B] transition-colors">
                Focus Today
              </p>
              <p className="mt-1 text-2xl font-semibold text-[#252821] dark:text-[#F5F1E8] tabular-nums">
                {focusSummary.todayMinutes}
                <span className="text-xs font-normal text-[#77786F] dark:text-[#A7A9B1] ml-1">
                  min
                </span>
              </p>
            </button>

            <button
              type="button"
              onClick={() => onNavigate('analytics')}
              className="text-left group"
            >
              <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] group-hover:text-[#9B8054] dark:group-hover:text-[#C6A66B] transition-colors">
                Completed Total
              </p>
              <p className="mt-1 text-2xl font-semibold text-[#252821] dark:text-[#F5F1E8] tabular-nums">
                {completedTasks.length + completedReminders.length}
              </p>
            </button>
          </div>
        </div>
      </section>

      {/* 2. Quick Capture Strip (Task or Reminder) */}
      <section className="editorial-subtle border rounded-xl p-4 sm:p-5">
        <form onSubmit={handleQuickSubmit} className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1 p-0.5 bg-[#E4DED3]/70 dark:bg-[#10131A] border border-[#E4DED3] dark:border-[#303541] rounded-lg">
              <button
                type="button"
                onClick={() => setCaptureTab('task')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  captureTab === 'task'
                    ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8]'
                    : 'text-[#77786F] dark:text-[#A7A9B1]'
                }`}
              >
                Quick Task
              </button>
              <button
                type="button"
                onClick={() => setCaptureTab('reminder')}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  captureTab === 'reminder'
                    ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8]'
                    : 'text-[#77786F] dark:text-[#A7A9B1]'
                }`}
              >
                Quick Reminder
              </button>
            </div>

            {tasks.length === 0 && reminders.length === 0 && (
              <button
                type="button"
                disabled={seeding}
                onClick={() => void handleSeed()}
                className="text-xs font-medium text-[#9B8054] dark:text-[#C6A66B] hover:underline whitespace-nowrap"
              >
                {seeding ? 'Populating...' : 'Load sample schedule'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-12 gap-2.5">
            <input
              type="text"
              value={quickTitle}
              onChange={(e) => setQuickTitle(e.target.value)}
              placeholder={
                captureTab === 'task'
                  ? 'Capture a new task — e.g. Review Q3 architecture notes'
                  : 'Schedule a reminder — e.g. Evening planning review'
              }
              maxLength={140}
              className="md:col-span-5 min-h-[42px] px-3.5 py-2 text-sm bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] placeholder:text-[#77786F]/70 dark:placeholder:text-[#A7A9B1]/60 border border-[#E4DED3] dark:border-[#303541] rounded-lg focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
            />

            <input
              type="date"
              value={quickDate}
              onChange={(e) => setQuickDate(e.target.value)}
              aria-label="Date"
              className="md:col-span-2 min-h-[42px] px-3 py-2 text-xs bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg"
            />

            {captureTab === 'reminder' ? (
              <input
                type="time"
                value={quickTime}
                onChange={(e) => setQuickTime(e.target.value)}
                aria-label="Time"
                className="md:col-span-2 min-h-[42px] px-3 py-2 text-xs bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg"
              />
            ) : (
              <select
                value={quickPriority}
                onChange={(e) => setQuickPriority(e.target.value as TaskPriority)}
                aria-label="Priority"
                className="md:col-span-2 min-h-[42px] px-3 py-2 text-xs bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg"
              >
                <option value="high">High Priority</option>
                <option value="medium">Medium Priority</option>
                <option value="low">Low Priority</option>
              </select>
            )}

            <select
              value={quickCategory}
              onChange={(e) => setQuickCategory(e.target.value as Category)}
              aria-label="Category"
              className="md:col-span-2 min-h-[42px] px-3 py-2 text-xs bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg"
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
              className="md:col-span-1 min-h-[42px] px-3 py-2 text-xs font-semibold btn-editorial-primary rounded-lg disabled:opacity-50 whitespace-nowrap"
            >
              {quickSaving ? '...' : 'Add'}
            </button>
          </div>
        </form>
      </section>

      {/* 3. Asymmetric Editorial Body (7 cols Schedule & Activity / 5 cols Calendar, Focus & Insights) */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left 7 Columns: Tasks, Upcoming Reminders, Recent Activity */}
        <div className="lg:col-span-7 space-y-9">
          {/* Priority Tasks Section — Open Hairline List (Not repeated cards) */}
          <div className="space-y-4">
            <div className="flex items-end justify-between gap-4 pb-3 border-b border-[#E4DED3] dark:border-[#303541]">
              <div>
                <h3 className="font-editorial text-2xl font-normal text-[#252821] dark:text-[#F5F1E8]">
                  Upcoming Tasks
                </h3>
                <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] mt-0.5">
                  Sorted by deadline · {activeTasks.length} remaining
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#9B8054] dark:text-[#C6A66B] hover:underline whitespace-nowrap"
              >
                All Tasks
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {upcomingTasks.length === 0 ? (
              <div className="rounded-xl overflow-hidden border border-[#E4DED3] dark:border-[#303541] editorial-surface">
                <div className="h-44 w-full">
                  <EditorialImage imageKey="emptyDesk" className="w-full h-full" />
                </div>
                <div className="p-6 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <h4 className="font-editorial text-lg text-[#252821] dark:text-[#F5F1E8]">
                      A clear desk awaits
                    </h4>
                    <p className="text-xs text-[#77786F] dark:text-[#A7A9B1]">
                      No pending tasks right now. Create your next milestone or load a sample schedule.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenNewTask}
                    className="min-h-[40px] px-4 py-2 text-xs font-semibold btn-editorial-primary rounded-lg whitespace-nowrap shrink-0"
                  >
                    Create Task
                  </button>
                </div>
              </div>
            ) : (
              <div className="divide-y divide-[#E4DED3] dark:divide-[#303541]">
                {upcomingTasks.map((task) => {
                  const isOverdue = task.dueDate < todayStr;
                  const isToday = task.dueDate === todayStr;
                  const isTomorrow = task.dueDate === tomorrowStr;
                  return (
                    <div
                      key={task.taskId}
                      className="py-3.5 flex items-start justify-between gap-3 group"
                    >
                      <div className="flex items-start gap-3.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => void onCompleteTask(task)}
                          aria-label={`Complete "${task.title}"`}
                          className="mt-0.5 w-5 h-5 rounded-full border border-[#D4CEC2] dark:border-[#303541] hover:border-[#9B8054] dark:hover:border-[#C6A66B] flex items-center justify-center text-transparent hover:text-[#9B8054] dark:hover:text-[#C6A66B] transition-colors shrink-0"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditTask(task)}
                          className="text-left min-w-0"
                        >
                          <p className="text-sm font-medium text-[#252821] dark:text-[#F5F1E8] group-hover:text-[#9B8054] dark:group-hover:text-[#C6A66B] transition-colors truncate">
                            {task.title}
                          </p>
                          <p className="mt-1 text-xs text-[#77786F] dark:text-[#A7A9B1] flex flex-wrap items-center gap-1.5 tabular-nums">
                            <span>{task.category}</span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                task.priority === 'high'
                                  ? 'text-[#B94A48] dark:text-[#E07A73] font-medium'
                                  : task.priority === 'medium'
                                  ? 'text-[#9B8054] dark:text-[#C6A66B]'
                                  : ''
                              }
                            >
                              {task.priority.charAt(0).toUpperCase() + task.priority.slice(1)} priority
                            </span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                isOverdue
                                  ? 'text-[#B94A48] dark:text-[#E07A73] font-medium'
                                  : isToday
                                  ? 'text-[#252821] dark:text-[#F5F1E8] font-medium'
                                  : ''
                              }
                            >
                              {isOverdue
                                ? `Overdue (${formatDisplayDate(task.dueDate, todayStr)})`
                                : isToday
                                ? 'Due today'
                                : isTomorrow
                                ? 'Tomorrow'
                                : formatDisplayDate(task.dueDate, todayStr)}
                              {task.dueTime ? ` at ${formatDisplayTime(task.dueTime)}` : ''}
                            </span>
                          </p>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Upcoming Schedule (Reminders) */}
          <div className="space-y-4">
            <div className="flex items-end justify-between gap-4 pb-3 border-b border-[#E4DED3] dark:border-[#303541]">
              <div>
                <h3 className="font-editorial text-2xl font-normal text-[#252821] dark:text-[#F5F1E8]">
                  Scheduled Reminders
                </h3>
                <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] mt-0.5">
                  Timed notifications in {timezone}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reminders')}
                className="inline-flex items-center gap-1 text-xs font-medium text-[#9B8054] dark:text-[#C6A66B] hover:underline whitespace-nowrap"
              >
                Manage
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {activeReminders.length === 0 ? (
              <div className="py-6 flex items-center justify-between gap-4 text-xs text-[#77786F] dark:text-[#A7A9B1]">
                <span>No active reminders scheduled.</span>
                <button
                  type="button"
                  onClick={() => onOpenNewReminder()}
                  className="font-medium text-[#9B8054] dark:text-[#C6A66B] hover:underline whitespace-nowrap"
                >
                  Schedule a reminder
                </button>
              </div>
            ) : (
              <div className="divide-y divide-[#E4DED3] dark:divide-[#303541]">
                {activeReminders.slice(0, 5).map((rem) => {
                  const targetMs = getEffectiveReminderEpochMs(rem);
                  const isOverdue = rem.status === 'missed' || targetMs < nowMs - 60000;
                  return (
                    <div
                      key={rem.reminderId}
                      className="py-3.5 flex flex-wrap items-center justify-between gap-3"
                    >
                      <button
                        type="button"
                        onClick={() => onEditReminder(rem)}
                        className="flex items-start gap-3 text-left min-w-0 flex-1 group"
                      >
                        <Bell
                          className={`w-4 h-4 mt-0.5 shrink-0 ${
                            isOverdue
                              ? 'text-[#B94A48] dark:text-[#E07A73]'
                              : 'text-[#9B8054] dark:text-[#C6A66B]'
                          }`}
                        />
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#252821] dark:text-[#F5F1E8] group-hover:text-[#9B8054] dark:group-hover:text-[#C6A66B] transition-colors truncate">
                            {rem.title}
                          </p>
                          <p className="mt-0.5 text-xs text-[#77786F] dark:text-[#A7A9B1] flex flex-wrap items-center gap-1.5 tabular-nums">
                            <span>
                              {formatDisplayDate(rem.date, todayStr)} · {formatDisplayTime(rem.time)}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span
                              className={
                                isOverdue ? 'text-[#B94A48] dark:text-[#E07A73] font-medium' : ''
                              }
                            >
                              {formatCountdown(targetMs, nowMs)}
                            </span>
                            {rem.repeatType !== 'Never' && (
                              <>
                                <span aria-hidden="true">·</span>
                                <span className="inline-flex items-center gap-1">
                                  <Repeat className="w-3 h-3" />
                                  {rem.repeatType}
                                </span>
                              </>
                            )}
                          </p>
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => void onSnoozeReminder(rem, defaultSnoozeMinutes)}
                          className="min-h-[34px] px-2.5 py-1 text-xs font-medium btn-editorial-secondary rounded-md inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <AlarmClock className="w-3 h-3" />
                          Snooze
                        </button>
                        <button
                          type="button"
                          onClick={() => void onCompleteReminder(rem)}
                          className="min-h-[34px] px-2.5 py-1 text-xs font-medium text-[#252821] dark:text-[#F5F1E8] hover:text-[#9B8054] dark:hover:text-[#C6A66B] rounded-md transition-colors whitespace-nowrap"
                        >
                          Done
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Recent Activity Feed */}
          {recentActivity.length > 0 && (
            <div className="space-y-4">
              <div className="pb-3 border-b border-[#E4DED3] dark:border-[#303541]">
                <h3 className="font-editorial text-xl font-normal text-[#252821] dark:text-[#F5F1E8]">
                  Recent Activity
                </h3>
              </div>
              <div className="space-y-2.5">
                {recentActivity.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-3 text-xs py-1"
                  >
                    <span className="flex items-center gap-2.5 text-[#252821] dark:text-[#F5F1E8] min-w-0">
                      {item.kind === 'focus' ? (
                        <Clock className="w-3.5 h-3.5 text-[#7189A8] shrink-0" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5 text-[#829080] shrink-0" />
                      )}
                      <span className="truncate">{item.title}</span>
                    </span>
                    <span className="text-[#77786F] dark:text-[#A7A9B1] whitespace-nowrap shrink-0">
                      {item.meta}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Right 5 Columns: Mini Calendar, Focus Sanctuary Summary, Personal AI Insight */}
        <aside className="lg:col-span-5 space-y-7">
          {/* Interactive Calendar Preview */}
          <div className="editorial-surface border rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CalendarIcon className="w-4 h-4 text-[#9B8054] dark:text-[#C6A66B]" />
                <h3 className="text-sm font-semibold text-[#252821] dark:text-[#F5F1E8]">
                  {miniCalendar.monthLabel}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('calendar')}
                className="text-xs font-medium text-[#9B8054] dark:text-[#C6A66B] hover:underline whitespace-nowrap"
              >
                Open Calendar
              </button>
            </div>

            <div className="grid grid-cols-7 gap-1 text-center text-[11px] text-[#77786F] dark:text-[#A7A9B1]">
              {['M', 'T', 'W', 'T', 'F', 'S', 'S'].map((d, idx) => (
                <span key={idx} className="py-1 font-medium">
                  {d}
                </span>
              ))}
              {miniCalendar.days.map((day) => {
                const iso = format(day, 'yyyy-MM-dd');
                const inMonth = isSameMonth(day, miniCalendar.anchor);
                const isToday = iso === todayStr;
                const hasItems = miniCalendar.busyDates.has(iso);
                return (
                  <button
                    key={iso}
                    type="button"
                    onClick={() => onNavigate('calendar')}
                    className={`relative h-8 w-full rounded-md text-xs tabular-nums flex flex-col items-center justify-center transition-colors ${
                      isToday
                        ? 'bg-[#252821] text-[#FFFEFA] dark:bg-[#C6A66B] dark:text-[#10131A] font-semibold'
                        : inMonth
                        ? 'text-[#252821] dark:text-[#F5F1E8] hover:bg-[#ECE8DF] dark:hover:bg-[#171B24]'
                        : 'text-[#77786F]/40 dark:text-[#A7A9B1]/35'
                    }`}
                  >
                    <span>{format(day, 'd')}</span>
                    {hasItems && !isToday && (
                      <span
                        aria-hidden="true"
                        className="w-1 h-1 rounded-full bg-[#9B8054] dark:bg-[#C6A66B] mt-0.5"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Focus Session Summary */}
          <div className="editorial-subtle border rounded-xl p-5 sm:p-6 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-xs text-[#77786F] dark:text-[#A7A9B1]">Deep work</p>
                <h3 className="font-editorial text-xl font-normal text-[#252821] dark:text-[#F5F1E8] mt-0.5">
                  Focus Summary
                </h3>
              </div>
              <Timer className="w-4 h-4 text-[#9B8054] dark:text-[#C6A66B] shrink-0 mt-1" />
            </div>

            <div className="grid grid-cols-2 gap-4 py-3 border-y border-[#E4DED3] dark:border-[#303541] tabular-nums">
              <div>
                <p className="text-xs text-[#77786F] dark:text-[#A7A9B1]">Today</p>
                <p className="mt-0.5 text-xl font-semibold text-[#252821] dark:text-[#F5F1E8]">
                  {focusSummary.todayMinutes} min
                </p>
                <p className="text-[11px] text-[#77786F] dark:text-[#A7A9B1]">
                  {focusSummary.todaySessions} {focusSummary.todaySessions === 1 ? 'session' : 'sessions'}
                </p>
              </div>
              <div>
                <p className="text-xs text-[#77786F] dark:text-[#A7A9B1]">All time</p>
                <p className="mt-0.5 text-xl font-semibold text-[#252821] dark:text-[#F5F1E8]">
                  {focusSummary.totalMinutes} min
                </p>
                <p className="text-[11px] text-[#77786F] dark:text-[#A7A9B1]">
                  {focusSummary.totalSessions} total blocks
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onNavigate('focus')}
              className="w-full min-h-[40px] px-4 py-2 text-xs font-semibold btn-editorial-secondary rounded-lg inline-flex items-center justify-center gap-2"
            >
              <span>Enter Focus Mode</span>
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Personal AI Insight + Sunlit Architectural Inspiration Vignette */}
          <div className="group editorial-surface border rounded-xl overflow-hidden">
            <div className="h-44 w-full">
              <EditorialImage
                imageKey="workspaceDetail"
                hoverZoom
                className="w-full h-full"
              />
            </div>
            <div className="p-5 sm:p-6 space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#9B8054] dark:text-[#C6A66B]">
                  Focus AI Insight
                </span>
                <span className="text-xs text-[#77786F] dark:text-[#A7A9B1]">Live workspace</span>
              </div>
              <p className="text-sm text-[#252821] dark:text-[#F5F1E8] leading-relaxed">
                {workspaceInsight}
              </p>
              <button
                type="button"
                onClick={() => onNavigate('assistant')}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#9B8054] dark:text-[#C6A66B] hover:underline"
              >
                Open Focus AI
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        </aside>
      </section>
    </div>
  );
}
