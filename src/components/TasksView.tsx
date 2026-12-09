import { useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bell,
  BellPlus,
  CheckCircle2,
  Circle,
  Clock,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import {
  CATEGORIES,
  Category,
  ReminderFormInput,
  ReminderItem,
  TaskItem,
  TaskPriority,
  TaskStatus,
} from '../types';
import { formatDisplayDate, formatDisplayTime, getTodayInTimezone } from '../utils/datetime';
import { EditorialImage } from './EditorialImage';

interface TasksViewProps {
  tasks: TaskItem[];
  reminders: ReminderItem[];
  timezone: string;
  defaultReminderTime: string;
  onOpenNewTask: () => void;
  onEditTask: (task: TaskItem) => void;
  onUpdateTaskStatus: (task: TaskItem, status: TaskStatus) => Promise<void>;
  onDeleteTask: (task: TaskItem) => Promise<void>;
  onOpenNewReminder: (prefill: Partial<ReminderFormInput>) => void;
  onEditReminder: (reminder: ReminderItem) => void;
}

type StatusFilter = 'active' | 'todo' | 'in_progress' | 'completed' | 'all';
type SortOption = 'dueDate' | 'priority' | 'category';

const PRIORITY_RANK: Record<TaskPriority, number> = {
  high: 0,
  medium: 1,
  low: 2,
};

export function TasksView({
  tasks,
  reminders,
  timezone,
  defaultReminderTime,
  onOpenNewTask,
  onEditTask,
  onUpdateTaskStatus,
  onDeleteTask,
  onOpenNewReminder,
  onEditReminder,
}: TasksViewProps) {
  const [statusTab, setStatusTab] = useState<StatusFilter>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | Category>('All');
  const [priorityFilter, setPriorityFilter] = useState<'All' | TaskPriority>('All');
  const [sortBy, setSortBy] = useState<SortOption>('dueDate');
  const [completingId, setCompletingId] = useState<string | null>(null);

  const todayStr = getTodayInTimezone(timezone);

  const remindersByTask = useMemo(() => {
    const map = new Map<string, ReminderItem[]>();
    for (const rem of reminders) {
      if (!rem.taskId) continue;
      const arr = map.get(rem.taskId) || [];
      arr.push(rem);
      map.set(rem.taskId, arr);
    }
    return map;
  }, [reminders]);

  const filteredTasks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = tasks.filter((t) => {
      if (statusTab === 'active' && t.status === 'completed') return false;
      if (statusTab === 'todo' && t.status !== 'todo') return false;
      if (statusTab === 'in_progress' && t.status !== 'in_progress') return false;
      if (statusTab === 'completed' && t.status !== 'completed') return false;
      if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
      if (priorityFilter !== 'All' && t.priority !== priorityFilter) return false;
      if (q) {
        const hay = `${t.title} ${t.description} ${t.category} ${t.priority}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (sortBy === 'priority') {
        const diff = PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority];
        if (diff !== 0) return diff;
      } else if (sortBy === 'category') {
        const diff = a.category.localeCompare(b.category);
        if (diff !== 0) return diff;
      }
      return `${a.dueDate} ${a.dueTime || '23:59'}`.localeCompare(
        `${b.dueDate} ${b.dueTime || '23:59'}`
      );
    });
    return sorted;
  }, [tasks, statusTab, categoryFilter, priorityFilter, searchQuery, sortBy]);

  const activeCount = tasks.filter((t) => t.status !== 'completed').length;
  const todoCount = tasks.filter((t) => t.status === 'todo').length;
  const inProgressCount = tasks.filter((t) => t.status === 'in_progress').length;
  const completedCount = tasks.filter((t) => t.status === 'completed').length;
  const overdueCount = tasks.filter((t) => t.status !== 'completed' && t.dueDate < todayStr).length;

  const handleCompleteWithFeedback = async (task: TaskItem) => {
    if (task.status === 'completed') return;
    setCompletingId(task.taskId);
    try {
      await onUpdateTaskStatus(task, 'completed');
    } finally {
      window.setTimeout(() => setCompletingId(null), 260);
    }
  };

  return (
    <div className="space-y-6">
      {/* Editorial Section Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E4DED3] dark:border-[#303541]">
        <div>
          <p className="text-[11px] uppercase tracking-[0.16em] text-[#9B8054] dark:text-[#C6A66B] font-medium">
            Task Ledger
          </p>
          <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-medium text-[#252821] dark:text-[#F5F1E8] tracking-tight">
            My Tasks
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-[#77786F] dark:text-[#A7A9B1] tabular-nums font-body">
            {activeCount} open · {completedCount} completed
            {overdueCount > 0 ? ` · ${overdueCount} overdue` : ''}
          </p>
        </div>

        <motion.button
          whileTap={{ scale: 0.98 }}
          type="button"
          onClick={onOpenNewTask}
          className="w-full sm:w-auto min-h-[42px] inline-flex items-center justify-center gap-2 px-5 py-2.5 text-xs font-semibold btn-editorial-primary rounded-xl whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          New Task
        </motion.button>
      </div>

      {/* Filters & Search Toolbar */}
      <div className="editorial-surface rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="w-full lg:w-auto max-w-full min-w-0 flex items-center gap-1 p-1 bg-[#ECE8DF]/70 dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] rounded-xl overflow-x-auto">
            {[
              { id: 'active' as const, label: `Active (${activeCount})` },
              { id: 'todo' as const, label: `To Do (${todoCount})` },
              { id: 'in_progress' as const, label: `In Progress (${inProgressCount})` },
              { id: 'completed' as const, label: `Completed (${completedCount})` },
              { id: 'all' as const, label: `All (${tasks.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusTab(tab.id)}
                className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  statusTab === tab.id
                    ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] shadow-xs border border-[#E4DED3]/80 dark:border-[#303541]'
                    : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:flex md:items-center gap-2 w-full lg:w-auto">
            <select
              aria-label="Filter tasks by category"
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value as 'All' | Category)}
              className="w-full md:w-auto min-w-0 min-h-[40px] px-3 py-2 text-xs bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
            >
              <option value="All">All Categories</option>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter tasks by priority"
              value={priorityFilter}
              onChange={(e) => setPriorityFilter(e.target.value as 'All' | TaskPriority)}
              className="w-full md:w-auto min-w-0 min-h-[40px] px-3 py-2 text-xs bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
            >
              <option value="All">All Priorities</option>
              <option value="high">High Priority</option>
              <option value="medium">Medium Priority</option>
              <option value="low">Low Priority</option>
            </select>
            <select
              aria-label="Sort tasks"
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value as SortOption)}
              className="col-span-2 sm:col-span-1 w-full md:w-auto min-w-0 min-h-[40px] px-3 py-2 text-xs bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
            >
              <option value="dueDate">Sort: Due Date</option>
              <option value="priority">Sort: Priority</option>
              <option value="category">Sort: Category</option>
            </select>
          </div>
        </div>

        <div className="relative">
          <Search className="w-4 h-4 text-[#77786F] dark:text-[#A7A9B1] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search tasks by title, description, or category..."
            className="w-full min-h-[42px] pl-10 pr-4 py-2 text-sm bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] placeholder:text-[#77786F]/70 dark:placeholder:text-[#A7A9B1]/60 border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B] font-body"
          />
        </div>
      </div>

      {/* Hairline Editorial Task List */}
      <div className="editorial-surface rounded-2xl overflow-hidden">
        {filteredTasks.length > 0 ? (
          <div className="divide-y divide-[#E4DED3] dark:divide-[#303541]">
            <AnimatePresence initial={false}>
              {filteredTasks.map((task) => {
                const linked = remindersByTask.get(task.taskId) || [];
                const isCompleted = task.status === 'completed';
                const isJustCompleting = completingId === task.taskId;
                const isOverdue = !isCompleted && task.dueDate < todayStr;

                return (
                  <motion.div
                    key={task.taskId}
                    layout
                    initial={{ opacity: 0, y: 6 }}
                    animate={{
                      opacity: isJustCompleting ? 0.5 : 1,
                      y: 0,
                      scale: isJustCompleting ? 0.995 : 1,
                    }}
                    exit={{ opacity: 0, height: 0 }}
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="px-4 sm:px-6 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-[#F5F2EC]/65 dark:hover:bg-[#171B24]/60 transition-colors"
                  >
                    <div className="flex items-start gap-2.5 min-w-0 flex-1">
                      <motion.button
                        whileTap={{ scale: 0.85 }}
                        type="button"
                        disabled={isCompleted}
                        onClick={() => void handleCompleteWithFeedback(task)}
                        aria-label={
                          isCompleted ? `${task.title} completed` : `Complete "${task.title}"`
                        }
                        className={`min-h-[36px] min-w-[36px] -ml-2 -my-1.5 flex items-center justify-center shrink-0 transition-colors ${
                          isCompleted || isJustCompleting
                            ? 'text-[#829080] dark:text-[#C6A66B] cursor-default'
                            : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#9B8054] dark:hover:text-[#C6A66B]'
                        }`}
                      >
                        {isCompleted || isJustCompleting ? (
                          <CheckCircle2 className="w-[18px] h-[18px]" />
                        ) : task.status === 'in_progress' ? (
                          <Clock className="w-[18px] h-[18px] text-[#9B8054] dark:text-[#C6A66B]" />
                        ) : (
                          <Circle className="w-[18px] h-[18px]" />
                        )}
                      </motion.button>

                      <div className="min-w-0 flex-1 pt-0.5">
                        <button
                          type="button"
                          onClick={() => onEditTask(task)}
                          className={`text-sm font-medium text-left break-words hover:text-[#9B8054] dark:hover:text-[#C6A66B] transition-colors ${
                            isCompleted
                              ? 'line-through text-[#77786F] dark:text-[#A7A9B1]/65'
                              : 'text-[#252821] dark:text-[#F5F1E8]'
                          }`}
                        >
                          {task.title}
                        </button>

                        {task.description && (
                          <p className="mt-1 text-xs text-[#77786F] dark:text-[#A7A9B1] line-clamp-2 break-words font-body leading-relaxed">
                            {task.description}
                          </p>
                        )}

                        <div className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-[#77786F] dark:text-[#A7A9B1]">
                          <span
                            className={`tabular-nums ${
                              isOverdue
                                ? 'text-rose-700 dark:text-rose-400 font-medium'
                                : 'text-[#252821] dark:text-[#F5F1E8]/85'
                            }`}
                          >
                            {isOverdue ? 'Overdue · ' : 'Due '}
                            {formatDisplayDate(task.dueDate, todayStr)}
                            {task.dueTime ? ` · ${formatDisplayTime(task.dueTime)}` : ''}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{task.category}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              task.priority === 'high'
                                ? 'text-rose-700 dark:text-rose-400 font-medium'
                                : task.priority === 'medium'
                                ? 'text-[#9B8054] dark:text-[#C6A66B] font-medium'
                                : ''
                            }
                          >
                            {task.priority.charAt(0).toUpperCase() + task.priority.slice(1)} priority
                          </span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              task.status === 'completed'
                                ? 'text-[#829080] dark:text-[#7189A8] font-medium'
                                : task.status === 'in_progress'
                                ? 'text-[#9B8054] dark:text-[#C6A66B] font-medium'
                                : ''
                            }
                          >
                            {task.status === 'in_progress'
                              ? 'In Progress'
                              : task.status === 'completed'
                              ? 'Completed'
                              : 'To Do'}
                          </span>
                        </div>

                        {linked.length > 0 && (
                          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
                            {linked.map((rem) => (
                              <button
                                key={rem.reminderId}
                                type="button"
                                onClick={() => onEditReminder(rem)}
                                className="inline-flex items-center gap-1.5 text-[#9B8054] dark:text-[#C6A66B] hover:underline py-0.5"
                              >
                                <Bell className="w-3 h-3 shrink-0" />
                                <span className="tabular-nums">
                                  {rem.date} {formatDisplayTime(rem.time)}
                                </span>
                                <span className="text-[#77786F] dark:text-[#A7A9B1]">
                                  ({rem.status})
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 pl-7 lg:pl-0 shrink-0">
                      {!isCompleted && task.status === 'todo' && (
                        <button
                          type="button"
                          onClick={() => void onUpdateTaskStatus(task, 'in_progress')}
                          className="inline-flex items-center justify-center px-3 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium btn-editorial-secondary rounded-lg whitespace-nowrap shrink-0"
                        >
                          Start
                        </button>
                      )}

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
                        className="inline-flex items-center justify-center gap-1 px-3 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium text-[#9B8054] dark:text-[#C6A66B] hover:bg-[#ECE8DF]/75 dark:hover:bg-[#171B24] rounded-lg transition-colors whitespace-nowrap shrink-0"
                      >
                        <BellPlus className="w-3.5 h-3.5" />
                        Remind
                      </button>

                      {!isCompleted && (
                        <button
                          type="button"
                          onClick={() => onEditTask(task)}
                          className="inline-flex items-center justify-center px-3 py-1.5 min-h-[36px] sm:min-h-0 text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] hover:bg-[#ECE8DF]/75 dark:hover:bg-[#171B24] rounded-lg transition-colors whitespace-nowrap shrink-0"
                        >
                          Edit
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void onDeleteTask(task)}
                        aria-label={`Delete task "${task.title}"`}
                        className="min-h-[36px] min-w-[36px] sm:min-h-0 sm:min-w-0 p-2 sm:p-1.5 flex items-center justify-center text-[#77786F] dark:text-[#A7A9B1] hover:text-rose-700 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg transition-colors shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </motion.div>
                );
              })}
            </AnimatePresence>
          </div>
        ) : (
          <div className="px-6 py-14 flex flex-col items-center text-center">
            <div className="w-56 aspect-[16/9] rounded-xl overflow-hidden border border-[#E4DED3] dark:border-[#303541] mb-5">
              <EditorialImage imageKey="emptyDesk" className="w-full h-full" />
            </div>
            <h3 className="font-editorial text-xl font-medium text-[#252821] dark:text-[#F5F1E8]">
              A quiet desk
            </h3>
            <p className="mt-1.5 text-xs sm:text-sm text-[#77786F] dark:text-[#A7A9B1] max-w-sm font-body">
              No tasks match this view. Add one directly or ask Focus AI to organize your upcoming
              work.
            </p>
            <button
              type="button"
              onClick={onOpenNewTask}
              className="mt-5 min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold btn-editorial-primary rounded-xl"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Task
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
