import { useMemo, useState } from 'react';
import {
  addMonths,
  addWeeks,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
  subWeeks,
} from 'date-fns';
import {
  Bell,
  BellPlus,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Plus,
} from 'lucide-react';
import { ReminderFormInput, ReminderItem, TaskItem } from '../types';
import { formatDisplayTime, getTodayInTimezone } from '../utils/datetime';

interface CalendarViewProps {
  reminders: ReminderItem[];
  tasks: TaskItem[];
  timezone: string;
  onSelectReminder: (reminder: ReminderItem) => void;
  onSelectTask: (task: TaskItem) => void;
  onOpenNewReminder: (prefill: Partial<ReminderFormInput>) => void;
  onOpenNewTaskForDate: (date: string) => void;
}

type CalendarMode = 'month' | 'week';

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function CalendarView({
  reminders,
  tasks,
  timezone,
  onSelectReminder,
  onSelectTask,
  onOpenNewReminder,
  onOpenNewTaskForDate,
}: CalendarViewProps) {
  const todayStr = getTodayInTimezone(timezone);
  const [viewMode, setViewMode] = useState<CalendarMode>('month');
  const [anchorDate, setAnchorDate] = useState<Date>(() => parseISO(todayStr));
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [showTasks, setShowTasks] = useState(true);
  const [showActiveReminders, setShowActiveReminders] = useState(true);
  const [showCompletedReminders, setShowCompletedReminders] = useState(true);

  const visibleDays = useMemo(() => {
    if (viewMode === 'week') {
      const start = startOfWeek(anchorDate);
      const end = endOfWeek(anchorDate);
      return eachDayOfInterval({ start, end });
    }
    const start = startOfWeek(startOfMonth(anchorDate));
    const end = endOfWeek(endOfMonth(anchorDate));
    return eachDayOfInterval({ start, end });
  }, [anchorDate, viewMode]);

  const headerTitle = useMemo(() => {
    if (viewMode === 'month') {
      return format(anchorDate, 'MMMM yyyy');
    }
    const start = startOfWeek(anchorDate);
    const end = endOfWeek(anchorDate);
    if (isSameMonth(start, end)) {
      return `${format(start, 'MMM d')} – ${format(end, 'd, yyyy')}`;
    }
    return `${format(start, 'MMM d')} – ${format(end, 'MMM d, yyyy')}`;
  }, [anchorDate, viewMode]);

  const itemsByDate = useMemo(() => {
    const map = new Map<
      string,
      {
        tasks: TaskItem[];
        activeReminders: ReminderItem[];
        completedReminders: ReminderItem[];
      }
    >();

    const ensure = (dateKey: string) => {
      let bucket = map.get(dateKey);
      if (!bucket) {
        bucket = { tasks: [], activeReminders: [], completedReminders: [] };
        map.set(dateKey, bucket);
      }
      return bucket;
    };

    if (showTasks) {
      for (const task of tasks) {
        ensure(task.dueDate).tasks.push(task);
      }
    }

    for (const rem of reminders) {
      if (rem.status === 'completed') {
        if (showCompletedReminders) {
          ensure(rem.date).completedReminders.push(rem);
        }
      } else if (showActiveReminders) {
        ensure(rem.date).activeReminders.push(rem);
      }
    }

    for (const bucket of map.values()) {
      bucket.activeReminders.sort((a, b) => a.time.localeCompare(b.time));
      bucket.completedReminders.sort((a, b) => a.time.localeCompare(b.time));
      bucket.tasks.sort((a, b) => (a.dueTime || '23:59').localeCompare(b.dueTime || '23:59'));
    }

    return map;
  }, [tasks, reminders, showTasks, showActiveReminders, showCompletedReminders]);

  const selectedBucket = itemsByDate.get(selectedDate) || {
    tasks: [],
    activeReminders: [],
    completedReminders: [],
  };

  const handleStep = (direction: -1 | 1) => {
    setAnchorDate((curr) =>
      viewMode === 'month'
        ? direction === -1
          ? subMonths(curr, 1)
          : addMonths(curr, 1)
        : direction === -1
        ? subWeeks(curr, 1)
        : addWeeks(curr, 1)
    );
  };

  return (
    <div className="space-y-6">
      {/* Editorial Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E4DED3] dark:border-[#303541]">
        <div>
          <p className="text-[11px] uppercase tracking-[0.16em] text-[#9B8054] dark:text-[#C6A66B] font-medium">
            Schedule & Agenda
          </p>
          <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-medium text-[#252821] dark:text-[#F5F1E8] tracking-tight">
            {headerTitle}
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Month / Week View Switcher */}
          <div className="inline-flex items-center p-1 bg-[#ECE8DF] dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] rounded-xl">
            <button
              type="button"
              onClick={() => setViewMode('month')}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                viewMode === 'month'
                  ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] shadow-xs'
                  : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
              }`}
            >
              Month
            </button>
            <button
              type="button"
              onClick={() => {
                setViewMode('week');
                setAnchorDate(parseISO(selectedDate));
              }}
              className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                viewMode === 'week'
                  ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] shadow-xs'
                  : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
              }`}
            >
              Week
            </button>
          </div>

          <div className="inline-flex items-center gap-1 bg-[#FFFEFA] dark:bg-[#1D2330] border border-[#E4DED3] dark:border-[#303541] rounded-xl p-1">
            <button
              type="button"
              aria-label={viewMode === 'month' ? 'Previous month' : 'Previous week'}
              onClick={() => handleStep(-1)}
              className="p-1.5 text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] hover:bg-[#ECE8DF] dark:hover:bg-[#171B24] rounded-lg transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                setAnchorDate(parseISO(todayStr));
                setSelectedDate(todayStr);
              }}
              className="px-2.5 py-1 text-xs font-medium text-[#252821] dark:text-[#F5F1E8] hover:bg-[#ECE8DF] dark:hover:bg-[#171B24] rounded-lg transition-colors whitespace-nowrap"
            >
              Today
            </button>
            <button
              type="button"
              aria-label={viewMode === 'month' ? 'Next month' : 'Next week'}
              onClick={() => handleStep(1)}
              className="p-1.5 text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] hover:bg-[#ECE8DF] dark:hover:bg-[#171B24] rounded-lg transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        {/* Main Calendar Surface */}
        <div className="xl:col-span-8 min-w-0 editorial-surface rounded-2xl overflow-hidden">
          {/* Layer Toggles Strip */}
          <div className="px-4 sm:px-5 py-3 border-b border-[#E4DED3] dark:border-[#303541] flex flex-wrap items-center justify-between gap-2 bg-[#ECE8DF]/40 dark:bg-[#171B24]/60">
            <span className="text-xs text-[#77786F] dark:text-[#A7A9B1]">
              Visible layers
            </span>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <button
                type="button"
                onClick={() => setShowTasks((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap ${
                  showTasks
                    ? 'border-[#829080]/50 dark:border-[#7189A8]/50 bg-[#829080]/12 dark:bg-[#7189A8]/15 text-[#252821] dark:text-[#F5F1E8]'
                    : 'border-[#E4DED3] dark:border-[#303541] text-[#77786F]/60 dark:text-[#A7A9B1]/50'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5 text-[#829080] dark:text-[#7189A8]" />
                Tasks
              </button>
              <button
                type="button"
                onClick={() => setShowActiveReminders((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap ${
                  showActiveReminders
                    ? 'border-[#9B8054]/50 dark:border-[#C6A66B]/50 bg-[#9B8054]/12 dark:bg-[#C6A66B]/15 text-[#252821] dark:text-[#F5F1E8]'
                    : 'border-[#E4DED3] dark:border-[#303541] text-[#77786F]/60 dark:text-[#A7A9B1]/50'
                }`}
              >
                <Bell className="w-3.5 h-3.5 text-[#9B8054] dark:text-[#C6A66B]" />
                Reminders
              </button>
              <button
                type="button"
                onClick={() => setShowCompletedReminders((v) => !v)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap ${
                  showCompletedReminders
                    ? 'border-[#E4DED3] dark:border-[#303541] bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8]'
                    : 'border-[#E4DED3] dark:border-[#303541] text-[#77786F]/60 dark:text-[#A7A9B1]/50'
                }`}
              >
                <CheckCircle2 className="w-3.5 h-3.5 text-[#77786F] dark:text-[#A7A9B1]" />
                Completed
              </button>
            </div>
          </div>

          {/* Weekday Headers */}
          <div className="grid grid-cols-7 border-b border-[#E4DED3] dark:border-[#303541] bg-[#F5F2EC]/60 dark:bg-[#171B24]/45">
            {WEEKDAYS.map((day) => (
              <div
                key={day}
                className="py-2.5 px-1 sm:px-3 text-[11px] uppercase tracking-[0.12em] font-medium text-[#77786F] dark:text-[#A7A9B1] text-center"
              >
                <span className="sm:hidden">{day.slice(0, 2)}</span>
                <span className="hidden sm:inline">{day}</span>
              </div>
            ))}
          </div>

          {/* Day Cells (Month or Week) */}
          <div className="grid grid-cols-7 divide-x divide-y divide-[#E4DED3] dark:divide-[#303541]">
            {visibleDays.map((day) => {
              const key = format(day, 'yyyy-MM-dd');
              const inMonth = viewMode === 'week' || isSameMonth(day, anchorDate);
              const isToday = key === todayStr;
              const isSelected = key === selectedDate;
              const bucket = itemsByDate.get(key);

              const activeRemCount = bucket?.activeReminders.length || 0;
              const taskCount = bucket?.tasks.length || 0;
              const completedRemCount = bucket?.completedReminders.length || 0;
              const hasMissed = Boolean(bucket?.activeReminders.some((r) => r.status === 'missed'));

              const combinedEntries: Array<
                | { kind: 'reminder'; item: ReminderItem }
                | { kind: 'completed_reminder'; item: ReminderItem }
                | { kind: 'task'; item: TaskItem }
              > = [];

              if (bucket) {
                for (const r of bucket.activeReminders) {
                  combinedEntries.push({ kind: 'reminder', item: r });
                }
                for (const t of bucket.tasks) {
                  combinedEntries.push({ kind: 'task', item: t });
                }
                for (const cr of bucket.completedReminders) {
                  combinedEntries.push({ kind: 'completed_reminder', item: cr });
                }
              }

              const maxEntries = viewMode === 'week' ? 8 : 3;
              const visibleEntries = combinedEntries.slice(0, maxEntries);
              const overflowCount = Math.max(0, combinedEntries.length - maxEntries);

              return (
                <div
                  key={key}
                  onClick={() => setSelectedDate(key)}
                  className={`min-w-0 p-1.5 sm:p-2.5 cursor-pointer transition-colors flex flex-col justify-between sm:justify-start ${
                    viewMode === 'week'
                      ? 'min-h-[140px] sm:min-h-[280px]'
                      : 'min-h-[64px] sm:min-h-[108px] lg:min-h-[118px]'
                  } ${
                    isSelected
                      ? 'bg-[#9B8054]/10 dark:bg-[#C6A66B]/10'
                      : inMonth
                      ? 'bg-[#FFFEFA] dark:bg-[#1D2330] hover:bg-[#F5F2EC]/75 dark:hover:bg-[#171B24]/70'
                      : 'bg-[#ECE8DF]/45 dark:bg-[#10131A]/55 text-[#77786F]/60 dark:text-[#A7A9B1]/45'
                  }`}
                >
                  <div className="flex items-center justify-center sm:justify-between mb-1.5">
                    <span
                      className={`inline-flex items-center justify-center w-6 h-6 text-xs tabular-nums rounded-md ${
                        isToday
                          ? 'bg-[#9B8054] dark:bg-[#C6A66B] text-[#FFFEFA] dark:text-[#10131A] font-semibold'
                          : isSelected
                          ? 'text-[#9B8054] dark:text-[#C6A66B] font-semibold'
                          : inMonth
                          ? 'text-[#252821] dark:text-[#F5F1E8]'
                          : 'text-[#77786F]/60 dark:text-[#A7A9B1]/45'
                      }`}
                    >
                      {format(day, 'd')}
                    </span>
                    {combinedEntries.length > 0 && (
                      <span className="hidden sm:inline text-[11px] tabular-nums text-[#77786F] dark:text-[#A7A9B1]">
                        {combinedEntries.length}
                      </span>
                    )}
                  </div>

                  {/* Mobile compact counts */}
                  <div className="sm:hidden flex flex-wrap items-center justify-center gap-1 pb-0.5 min-h-[16px]">
                    {activeRemCount > 0 && (
                      <span
                        className={`inline-flex items-center gap-0.5 text-[10px] tabular-nums font-medium ${
                          hasMissed
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-[#9B8054] dark:text-[#C6A66B]'
                        }`}
                      >
                        <Bell className="w-2.5 h-2.5 shrink-0" />
                        {activeRemCount}
                      </span>
                    )}
                    {taskCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] tabular-nums font-medium text-[#829080] dark:text-[#7189A8]">
                        <CheckSquare className="w-2.5 h-2.5 shrink-0" />
                        {taskCount}
                      </span>
                    )}
                    {completedRemCount > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-[10px] tabular-nums text-[#77786F] dark:text-[#A7A9B1]">
                        <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                        {completedRemCount}
                      </span>
                    )}
                  </div>

                  {/* Desktop event rows */}
                  <div className="hidden sm:block space-y-1 min-w-0">
                    {visibleEntries.map((entry) => {
                      if (entry.kind === 'reminder') {
                        const isMissed = entry.item.status === 'missed';
                        return (
                          <button
                            key={`rem-${entry.item.reminderId}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDate(key);
                              onSelectReminder(entry.item);
                            }}
                            className={`w-full flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-left truncate transition-colors ${
                              isMissed
                                ? 'bg-rose-500/12 text-rose-700 dark:text-rose-300 hover:bg-rose-500/20'
                                : 'bg-[#9B8054]/14 dark:bg-[#C6A66B]/16 text-[#252821] dark:text-[#F5F1E8] hover:bg-[#9B8054]/22 dark:hover:bg-[#C6A66B]/25'
                            }`}
                          >
                            <Bell className="w-2.5 h-2.5 shrink-0 text-[#9B8054] dark:text-[#C6A66B]" />
                            <span className="tabular-nums shrink-0 opacity-80">
                              {entry.item.time}
                            </span>
                            <span className="truncate">{entry.item.title}</span>
                          </button>
                        );
                      }

                      if (entry.kind === 'completed_reminder') {
                        return (
                          <button
                            key={`crem-${entry.item.reminderId}`}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setSelectedDate(key);
                              onSelectReminder(entry.item);
                            }}
                            className="w-full flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-left truncate bg-[#ECE8DF]/80 dark:bg-[#171B24] text-[#77786F] dark:text-[#A7A9B1] hover:opacity-90 transition-colors"
                          >
                            <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                            <span className="truncate line-through">{entry.item.title}</span>
                          </button>
                        );
                      }

                      return (
                        <button
                          key={`task-${entry.item.taskId}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setSelectedDate(key);
                            onSelectTask(entry.item);
                          }}
                          className="w-full flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-left truncate bg-[#829080]/15 dark:bg-[#7189A8]/18 text-[#252821] dark:text-[#F5F1E8] hover:bg-[#829080]/25 dark:hover:bg-[#7189A8]/28 transition-colors"
                        >
                          <CheckSquare className="w-2.5 h-2.5 shrink-0 text-[#829080] dark:text-[#7189A8]" />
                          <span
                            className={`truncate ${
                              entry.item.status === 'completed' ? 'line-through opacity-60' : ''
                            }`}
                          >
                            {entry.item.title}
                          </span>
                        </button>
                      );
                    })}

                    {overflowCount > 0 && (
                      <p className="text-[11px] font-medium text-[#77786F] dark:text-[#A7A9B1] pl-1">
                        +{overflowCount} more
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>

        {/* Selected Day Editorial Agenda Panel */}
        <aside className="xl:col-span-4 min-w-0 editorial-surface rounded-2xl overflow-hidden">
          <div className="px-5 py-5 border-b border-[#E4DED3] dark:border-[#303541]">
            <p className="text-[11px] uppercase tracking-[0.14em] text-[#9B8054] dark:text-[#C6A66B] font-medium">
              Daily Agenda
            </p>
            <h3 className="mt-1 font-editorial text-xl font-medium text-[#252821] dark:text-[#F5F1E8]">
              {format(parseISO(selectedDate), 'EEEE, MMM d')}
            </h3>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => onOpenNewTaskForDate(selectedDate)}
                className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold btn-editorial-primary rounded-xl whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Task
              </button>
              <button
                type="button"
                onClick={() => onOpenNewReminder({ date: selectedDate })}
                className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium btn-editorial-secondary rounded-xl whitespace-nowrap"
              >
                <BellPlus className="w-3.5 h-3.5" />
                Reminder
              </button>
            </div>
          </div>

          <div className="divide-y divide-[#E4DED3] dark:divide-[#303541] xl:max-h-[580px] xl:overflow-y-auto">
            {selectedBucket.activeReminders.length === 0 &&
            selectedBucket.tasks.length === 0 &&
            selectedBucket.completedReminders.length === 0 ? (
              <div className="px-5 py-12 text-center">
                <p className="font-editorial text-base text-[#252821] dark:text-[#F5F1E8]">
                  Open schedule
                </p>
                <p className="mt-1 text-xs text-[#77786F] dark:text-[#A7A9B1] font-body">
                  Nothing is scheduled for this date yet.
                </p>
              </div>
            ) : (
              <>
                {selectedBucket.activeReminders.map((rem) => (
                  <button
                    key={rem.reminderId}
                    type="button"
                    onClick={() => onSelectReminder(rem)}
                    className="w-full text-left px-5 py-4 hover:bg-[#F5F2EC]/70 dark:hover:bg-[#171B24]/60 transition-colors block"
                  >
                    <div className="flex items-center gap-2 text-xs">
                      <Bell
                        className={`w-3.5 h-3.5 shrink-0 ${
                          rem.status === 'missed'
                            ? 'text-rose-700 dark:text-rose-400'
                            : 'text-[#9B8054] dark:text-[#C6A66B]'
                        }`}
                      />
                      <span className="font-medium text-[#9B8054] dark:text-[#C6A66B]">
                        Reminder
                      </span>
                      <span className="text-[#77786F] dark:text-[#A7A9B1]">·</span>
                      <span className="tabular-nums text-[#252821] dark:text-[#F5F1E8]">
                        {formatDisplayTime(rem.time)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-[#252821] dark:text-[#F5F1E8] break-words">
                      {rem.title}
                    </p>
                    <p className="mt-0.5 text-xs text-[#77786F] dark:text-[#A7A9B1]">
                      {rem.category}
                      {rem.repeatType !== 'Never' ? ` · ${rem.repeatType}` : ''}
                    </p>
                  </button>
                ))}

                {selectedBucket.tasks.map((task) => (
                  <button
                    key={task.taskId}
                    type="button"
                    onClick={() => onSelectTask(task)}
                    className="w-full text-left px-5 py-4 hover:bg-[#F5F2EC]/70 dark:hover:bg-[#171B24]/60 transition-colors block"
                  >
                    <div className="flex items-center gap-2 text-xs">
                      <CheckSquare className="w-3.5 h-3.5 text-[#829080] dark:text-[#7189A8] shrink-0" />
                      <span className="font-medium text-[#829080] dark:text-[#7189A8]">Task</span>
                      {task.dueTime && (
                        <>
                          <span className="text-[#77786F] dark:text-[#A7A9B1]">·</span>
                          <span className="tabular-nums text-[#252821] dark:text-[#F5F1E8]">
                            {formatDisplayTime(task.dueTime)}
                          </span>
                        </>
                      )}
                    </div>
                    <p
                      className={`mt-1 text-sm font-medium break-words ${
                        task.status === 'completed'
                          ? 'line-through text-[#77786F] dark:text-[#A7A9B1]'
                          : 'text-[#252821] dark:text-[#F5F1E8]'
                      }`}
                    >
                      {task.title}
                    </p>
                    <p className="mt-0.5 text-xs text-[#77786F] dark:text-[#A7A9B1]">
                      {task.category} · {task.priority} priority
                    </p>
                  </button>
                ))}

                {selectedBucket.completedReminders.map((rem) => (
                  <button
                    key={rem.reminderId}
                    type="button"
                    onClick={() => onSelectReminder(rem)}
                    className="w-full text-left px-5 py-4 hover:bg-[#F5F2EC]/70 dark:hover:bg-[#171B24]/60 transition-colors block"
                  >
                    <div className="flex items-center gap-2 text-xs text-[#77786F] dark:text-[#A7A9B1]">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                      <span>Completed Reminder</span>
                      <span>·</span>
                      <span className="tabular-nums">{formatDisplayTime(rem.time)}</span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-[#77786F] dark:text-[#A7A9B1] line-through break-words">
                      {rem.title}
                    </p>
                  </button>
                ))}
              </>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
