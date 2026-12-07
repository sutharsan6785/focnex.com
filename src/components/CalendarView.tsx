import { useMemo, useState } from 'react';
import {
  addMonths,
  eachDayOfInterval,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
  subMonths,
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
  const [currentMonth, setCurrentMonth] = useState<Date>(() => parseISO(todayStr));
  const [selectedDate, setSelectedDate] = useState<string>(todayStr);
  const [showTasks, setShowTasks] = useState(true);
  const [showActiveReminders, setShowActiveReminders] = useState(true);
  const [showCompletedReminders, setShowCompletedReminders] = useState(true);

  const calendarDays = useMemo(() => {
    const start = startOfWeek(startOfMonth(currentMonth));
    const end = endOfWeek(endOfMonth(currentMonth));
    return eachDayOfInterval({ start, end });
  }, [currentMonth]);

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

  return (
    <div className="grid grid-cols-1 xl:grid-cols-4 gap-5 sm:gap-6 items-start">
      {/* Main Calendar Grid */}
      <div className="xl:col-span-3 min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {/* Calendar Header */}
        <div className="px-4 sm:px-5 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center justify-between sm:justify-start gap-3">
            <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
              {format(currentMonth, 'MMMM yyyy')}
            </h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                aria-label="Previous month"
                onClick={() => setCurrentMonth((m) => subMonths(m, 1))}
                className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-2 sm:p-1.5 flex items-center justify-center text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  setCurrentMonth(parseISO(todayStr));
                  setSelectedDate(todayStr);
                }}
                className="min-h-[38px] sm:min-h-0 px-2.5 py-1.5 sm:py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
              >
                Today
              </button>
              <button
                type="button"
                aria-label="Next month"
                onClick={() => setCurrentMonth((m) => addMonths(m, 1))}
                className="min-h-[38px] min-w-[38px] sm:min-h-0 sm:min-w-0 p-2 sm:p-1.5 flex items-center justify-center text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Accessible Legend & Visibility Toggles */}
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs">
            <button
              type="button"
              onClick={() => setShowTasks((v) => !v)}
              className={`min-h-[34px] sm:min-h-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                showTasks
                  ? 'border-blue-200 dark:border-blue-800 bg-blue-50/70 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-400'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              Tasks
            </button>
            <button
              type="button"
              onClick={() => setShowActiveReminders((v) => !v)}
              className={`min-h-[34px] sm:min-h-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                showActiveReminders
                  ? 'border-amber-200 dark:border-amber-800 bg-amber-50/70 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-400'
              }`}
            >
              <Bell className="w-3.5 h-3.5" />
              Reminders
            </button>
            <button
              type="button"
              onClick={() => setShowCompletedReminders((v) => !v)}
              className={`min-h-[34px] sm:min-h-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border transition-colors whitespace-nowrap shrink-0 ${
                showCompletedReminders
                  ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300'
                  : 'border-slate-200 dark:border-slate-800 text-slate-400'
              }`}
            >
              <CheckCircle2 className="w-3.5 h-3.5" />
              Completed
            </button>
          </div>
        </div>

        {/* Weekday Headers */}
        <div className="grid grid-cols-7 border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/40">
          {WEEKDAYS.map((day) => (
            <div
              key={day}
              className="py-2 px-1 sm:px-3 text-[11px] sm:text-xs font-medium text-slate-500 dark:text-slate-400 text-center"
            >
              <span className="sm:hidden">{day.slice(0, 2)}</span>
              <span className="hidden sm:inline">{day}</span>
            </div>
          ))}
        </div>

        {/* Day Cells */}
        <div className="grid grid-cols-7 divide-x divide-y divide-slate-200/80 dark:divide-slate-800/80">
          {calendarDays.map((day) => {
            const key = format(day, 'yyyy-MM-dd');
            const inMonth = isSameMonth(day, currentMonth);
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

            const visibleEntries = combinedEntries.slice(0, 3);
            const overflowCount = Math.max(0, combinedEntries.length - 3);

            return (
              <div
                key={key}
                onClick={() => setSelectedDate(key)}
                className={`min-w-0 min-h-[62px] sm:min-h-[104px] lg:min-h-[112px] p-1 sm:p-2 cursor-pointer transition-colors flex flex-col justify-between sm:justify-start ${
                  isSelected
                    ? 'bg-blue-50/60 dark:bg-blue-950/35'
                    : inMonth
                    ? 'bg-white dark:bg-slate-900 hover:bg-slate-50/70 dark:hover:bg-slate-800/30'
                    : 'bg-slate-50/50 dark:bg-slate-950/50 text-slate-400 dark:text-slate-600'
                }`}
              >
                <div className="flex items-center justify-center sm:justify-between mb-1 sm:mb-1.5">
                  <span
                    className={`inline-flex items-center justify-center w-6 h-6 text-xs font-mono-tabular rounded-md ${
                      isToday
                        ? 'bg-blue-600 text-white font-semibold'
                        : isSelected
                        ? 'text-blue-700 dark:text-blue-300 font-semibold'
                        : inMonth
                        ? 'text-slate-700 dark:text-slate-300'
                        : 'text-slate-400 dark:text-slate-600'
                    }`}
                  >
                    {format(day, 'd')}
                  </span>
                  {combinedEntries.length > 0 && (
                    <span className="hidden sm:inline text-[11px] font-mono-tabular text-slate-400">
                      {combinedEntries.length}
                    </span>
                  )}
                </div>

                {/* Compact accessible icon indicators on mobile screens (< 640px) */}
                <div className="sm:hidden flex flex-wrap items-center justify-center gap-1 pb-0.5 min-h-[16px]">
                  {activeRemCount > 0 && (
                    <span
                      className={`inline-flex items-center gap-0.5 text-[10px] font-mono-tabular font-medium ${
                        hasMissed
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                      aria-label={`${activeRemCount} reminders`}
                    >
                      <Bell className="w-2.5 h-2.5 shrink-0" />
                      {activeRemCount}
                    </span>
                  )}
                  {taskCount > 0 && (
                    <span
                      className="inline-flex items-center gap-0.5 text-[10px] font-mono-tabular font-medium text-blue-600 dark:text-blue-400"
                      aria-label={`${taskCount} tasks`}
                    >
                      <CheckSquare className="w-2.5 h-2.5 shrink-0" />
                      {taskCount}
                    </span>
                  )}
                  {completedRemCount > 0 && (
                    <span
                      className="inline-flex items-center gap-0.5 text-[10px] font-mono-tabular font-medium text-emerald-600 dark:text-emerald-400"
                      aria-label={`${completedRemCount} completed reminders`}
                    >
                      <CheckCircle2 className="w-2.5 h-2.5 shrink-0" />
                      {completedRemCount}
                    </span>
                  )}
                </div>

                {/* Rich desktop & tablet event list (>= 640px) */}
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
                              ? 'bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 hover:bg-red-100 dark:hover:bg-red-900/50'
                              : 'bg-amber-50 dark:bg-amber-950/50 text-amber-800 dark:text-amber-300 hover:bg-amber-100 dark:hover:bg-amber-900/50'
                          }`}
                        >
                          <Bell className="w-3 h-3 shrink-0" />
                          <span className="font-mono-tabular shrink-0">{entry.item.time}</span>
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
                          className="w-full flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-left truncate bg-emerald-50/80 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 transition-colors"
                        >
                          <CheckCircle2 className="w-3 h-3 shrink-0" />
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
                        className="w-full flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] text-left truncate bg-blue-50/80 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 hover:bg-blue-100 dark:hover:bg-blue-900/40 transition-colors"
                      >
                        <CheckSquare className="w-3 h-3 shrink-0" />
                        <span
                          className={`truncate ${
                            entry.item.status === 'completed' ? 'line-through opacity-75' : ''
                          }`}
                        >
                          {entry.item.title}
                        </span>
                      </button>
                    );
                  })}

                  {overflowCount > 0 && (
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 pl-1">
                      +{overflowCount} more
                    </p>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Selected Day Agenda Sidebar */}
      <aside className="min-w-0 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b border-slate-200 dark:border-slate-800">
          <p className="text-xs text-slate-500 dark:text-slate-400">Selected Day</p>
          <h3 className="mt-0.5 text-base font-semibold text-slate-900 dark:text-slate-100">
            {format(parseISO(selectedDate), 'EEEE, MMM d')}
          </h3>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => onOpenNewReminder({ date: selectedDate })}
              className="min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <BellPlus className="w-3.5 h-3.5" />
              Reminder
            </button>
            <button
              type="button"
              onClick={() => onOpenNewTaskForDate(selectedDate)}
              className="min-h-[42px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
            >
              <Plus className="w-3.5 h-3.5" />
              Task
            </button>
          </div>
        </div>

        <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80 xl:max-h-[600px] xl:overflow-y-auto">
          {selectedBucket.activeReminders.length === 0 &&
          selectedBucket.tasks.length === 0 &&
          selectedBucket.completedReminders.length === 0 ? (
            <div className="px-5 py-10 text-center">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Nothing scheduled on this date yet.
              </p>
            </div>
          ) : (
            <>
              {selectedBucket.activeReminders.map((rem) => (
                <button
                  key={rem.reminderId}
                  type="button"
                  onClick={() => onSelectReminder(rem)}
                  className="w-full text-left px-4 sm:px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors block"
                >
                  <div className="flex items-center gap-2 text-xs">
                    <Bell
                      className={`w-3.5 h-3.5 shrink-0 ${
                        rem.status === 'missed'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    />
                    <span className="font-medium text-amber-700 dark:text-amber-300">
                      Reminder
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="font-mono-tabular text-slate-600 dark:text-slate-300">
                      {formatDisplayTime(rem.time)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-slate-900 dark:text-slate-100 break-words">
                    {rem.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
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
                  className="w-full text-left px-4 sm:px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors block"
                >
                  <div className="flex items-center gap-2 text-xs">
                    <CheckSquare className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400 shrink-0" />
                    <span className="font-medium text-blue-700 dark:text-blue-300">Task</span>
                    {task.dueTime && (
                      <>
                        <span className="text-slate-400">·</span>
                        <span className="font-mono-tabular text-slate-600 dark:text-slate-300">
                          {formatDisplayTime(task.dueTime)}
                        </span>
                      </>
                    )}
                  </div>
                  <p
                    className={`mt-1 text-sm font-medium break-words ${
                      task.status === 'completed'
                        ? 'line-through text-slate-400 dark:text-slate-500'
                        : 'text-slate-900 dark:text-slate-100'
                    }`}
                  >
                    {task.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {task.category} · {task.priority} priority
                  </p>
                </button>
              ))}

              {selectedBucket.completedReminders.map((rem) => (
                <button
                  key={rem.reminderId}
                  type="button"
                  onClick={() => onSelectReminder(rem)}
                  className="w-full text-left px-4 sm:px-5 py-3.5 hover:bg-slate-50 dark:hover:bg-slate-800/40 transition-colors block"
                >
                  <div className="flex items-center gap-2 text-xs">
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span className="font-medium text-emerald-700 dark:text-emerald-300">
                      Completed Reminder
                    </span>
                    <span className="text-slate-400">·</span>
                    <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                      {formatDisplayTime(rem.time)}
                    </span>
                  </div>
                  <p className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400 line-through break-words">
                    {rem.title}
                  </p>
                </button>
              ))}
            </>
          )}
        </div>
      </aside>
    </div>
  );
}
