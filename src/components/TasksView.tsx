import { useMemo, useState } from 'react';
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
  const [statusTab, setStatusTab] = useState<'active' | 'completed' | 'all'>('active');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'All' | Category>('All');
  const [priorityFilter, setPriorityFilter] = useState<'All' | TaskPriority>('All');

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
    return tasks.filter((t) => {
      if (statusTab === 'active' && t.status === 'completed') return false;
      if (statusTab === 'completed' && t.status !== 'completed') return false;
      if (categoryFilter !== 'All' && t.category !== categoryFilter) return false;
      if (priorityFilter !== 'All' && t.priority !== priorityFilter) return false;
      if (q) {
        const hay = `${t.title} ${t.description} ${t.category}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [tasks, statusTab, categoryFilter, priorityFilter, searchQuery]);

  const activeCount = tasks.filter((t) => t.status !== 'completed').length;
  const completedCount = tasks.filter((t) => t.status === 'completed').length;

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 rounded-lg">
            {[
              { id: 'active' as const, label: `Active (${activeCount})` },
              { id: 'completed' as const, label: `Completed (${completedCount})` },
              { id: 'all' as const, label: `All (${tasks.length})` },
            ].map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusTab(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 tabular-nums ${
                  statusTab === tab.id
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-slate-100 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={onOpenNewTask}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            New Task
          </button>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2.5">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search tasks..."
              className="w-full pl-9 pr-3.5 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600"
            />
          </div>
          <select
            aria-label="Filter tasks by category"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value as 'All' | Category)}
            className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg"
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
            className="px-3 py-2 text-sm bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-200 dark:border-slate-800 rounded-lg"
          >
            <option value="All">All Priorities</option>
            <option value="high">High Priority</option>
            <option value="medium">Medium Priority</option>
            <option value="low">Low Priority</option>
          </select>
        </div>
      </div>

      {/* Task List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        {filteredTasks.length > 0 ? (
          <div className="divide-y divide-slate-200/80 dark:divide-slate-800/80">
            {filteredTasks.map((task) => {
              const linked = remindersByTask.get(task.taskId) || [];
              const isCompleted = task.status === 'completed';

              return (
                <div
                  key={task.taskId}
                  className="px-5 py-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <div className="flex items-start gap-3 min-w-0 flex-1">
                    <button
                      type="button"
                      disabled={isCompleted}
                      onClick={() => void onUpdateTaskStatus(task, 'completed')}
                      aria-label={
                        isCompleted ? `${task.title} completed` : `Complete "${task.title}"`
                      }
                      className={`mt-0.5 shrink-0 transition-colors ${
                        isCompleted
                          ? 'text-emerald-600 dark:text-emerald-400 cursor-default'
                          : 'text-slate-400 hover:text-emerald-600 dark:hover:text-emerald-400'
                      }`}
                    >
                      {isCompleted ? (
                        <CheckCircle2 className="w-4 h-4" />
                      ) : task.status === 'in_progress' ? (
                        <Clock className="w-4 h-4 text-blue-600 dark:text-blue-400" />
                      ) : (
                        <Circle className="w-4 h-4" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1">
                      <button
                        type="button"
                        onClick={() => onEditTask(task)}
                        className={`text-sm font-medium text-left hover:text-blue-600 dark:hover:text-blue-400 transition-colors ${
                          isCompleted
                            ? 'line-through text-slate-400 dark:text-slate-500'
                            : 'text-slate-900 dark:text-slate-100'
                        }`}
                      >
                        {task.title}
                      </button>

                      {task.description && (
                        <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
                          {task.description}
                        </p>
                      )}

                      <div className="mt-1.5 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                        <span className="font-mono-tabular text-slate-700 dark:text-slate-300">
                          Due {formatDisplayDate(task.dueDate, todayStr)}
                          {task.dueTime ? ` · ${formatDisplayTime(task.dueTime)}` : ''}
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
                        <span aria-hidden="true">·</span>
                        <span>
                          {task.status === 'in_progress'
                            ? 'In Progress'
                            : task.status === 'completed'
                            ? 'Completed'
                            : 'To Do'}
                        </span>
                      </div>

                      {linked.length > 0 && (
                        <div className="mt-2 flex flex-wrap items-center gap-3 text-xs">
                          {linked.map((rem) => (
                            <button
                              key={rem.reminderId}
                              type="button"
                              onClick={() => onEditReminder(rem)}
                              className="inline-flex items-center gap-1.5 text-blue-600 dark:text-blue-400 hover:underline"
                            >
                              <Bell className="w-3 h-3 shrink-0" />
                              <span className="font-mono-tabular">
                                {rem.date} {formatDisplayTime(rem.time)}
                              </span>
                              <span>({rem.status})</span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 pl-7 lg:pl-0 shrink-0">
                    {!isCompleted && task.status === 'todo' && (
                      <button
                        type="button"
                        onClick={() => void onUpdateTaskStatus(task, 'in_progress')}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-700 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-md transition-colors whitespace-nowrap shrink-0"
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
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 rounded-md transition-colors whitespace-nowrap shrink-0"
                    >
                      <BellPlus className="w-3.5 h-3.5" />
                      Add Reminder
                    </button>

                    {!isCompleted && (
                      <button
                        type="button"
                        onClick={() => onEditTask(task)}
                        className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-md transition-colors whitespace-nowrap shrink-0"
                      >
                        Edit
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => void onDeleteTask(task)}
                      aria-label={`Delete task "${task.title}"`}
                      className="p-1.5 text-slate-400 hover:text-red-600 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-md transition-colors shrink-0"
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
              No tasks found
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Create tasks here and link reminders directly to them so your schedule stays synchronized.
            </p>
            <button
              type="button"
              onClick={onOpenNewTask}
              className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors"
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
