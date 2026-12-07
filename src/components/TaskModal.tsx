import React, { useEffect, useState } from 'react';
import { BellPlus, Trash2, X } from 'lucide-react';
import {
  CATEGORIES,
  Category,
  TaskFormInput,
  TaskItem,
  TaskPriority,
  TaskStatus,
  VALIDATION_LIMITS,
} from '../types';
import { getTodayInTimezone } from '../utils/datetime';

interface TaskModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingTask: TaskItem | null;
  defaultDate?: string;
  timezone: string;
  onSave: (input: TaskFormInput, existingId?: string) => Promise<string | void>;
  onDelete: (task: TaskItem) => Promise<void>;
  onCreateReminderForTask: (task: {
    taskId: string;
    title: string;
    dueDate: string;
    dueTime: string;
    category: Category;
  }) => void;
}

export function TaskModal({
  isOpen,
  onClose,
  editingTask,
  defaultDate,
  timezone,
  onSave,
  onDelete,
  onCreateReminderForTask,
}: TaskModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [dueTime, setDueTime] = useState('');
  const [category, setCategory] = useState<Category>('Work');
  const [priority, setPriority] = useState<TaskPriority>('medium');
  const [status, setStatus] = useState<TaskStatus>('todo');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const isCompletedLocked = editingTask?.status === 'completed';

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (editingTask) {
      setTitle(editingTask.title);
      setDescription(editingTask.description);
      setDueDate(editingTask.dueDate);
      setDueTime(editingTask.dueTime || '');
      setCategory(editingTask.category);
      setPriority(editingTask.priority);
      setStatus(editingTask.status);
    } else {
      setTitle('');
      setDescription('');
      setDueDate(defaultDate || getTodayInTimezone(timezone));
      setDueTime('');
      setCategory('Work');
      setPriority('medium');
      setStatus('todo');
    }
  }, [isOpen, editingTask, defaultDate, timezone]);

  if (!isOpen) return null;

  const submitTask = async (openReminderAfter: boolean) => {
    if (isCompletedLocked) return;
    const trimmed = title.trim();
    if (!trimmed) {
      setError('Please enter a task title.');
      return;
    }
    if (!VALIDATION_LIMITS.datePattern.test(dueDate)) {
      setError('Please select a valid due date.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      const savedId = await onSave(
        {
          title: trimmed.slice(0, VALIDATION_LIMITS.titleMaxLength),
          description: description.trim().slice(0, VALIDATION_LIMITS.descriptionMaxLength),
          dueDate,
          dueTime,
          category,
          priority,
          status,
        },
        editingTask?.taskId
      );
      onClose();
      const targetId = editingTask?.taskId || savedId;
      if (openReminderAfter && targetId) {
        onCreateReminderForTask({
          taskId: targetId,
          title: trimmed,
          dueDate,
          dueTime,
          category,
        });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save task.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="task-modal-title"
    >
      <div className="w-full max-w-lg max-h-[92dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <h2 id="task-modal-title" className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
            {editingTask
              ? isCompletedLocked
                ? 'Completed Task Details'
                : 'Edit Task'
              : 'New Task'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void submitTask(false);
          }}
          className="overflow-y-auto flex-1 p-4 sm:p-6 space-y-4"
        >
          {error && (
            <div className="p-3 text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg">
              {error}
            </div>
          )}

          <div>
            <label htmlFor="task-title" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Task Title
            </label>
            <input
              id="task-title"
              type="text"
              required
              disabled={isCompletedLocked}
              maxLength={VALIDATION_LIMITS.titleMaxLength}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Draft research paper outline"
              className="w-full min-h-[44px] sm:min-h-0 px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
            />
          </div>

          <div>
            <label htmlFor="task-desc" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Description
            </label>
            <textarea
              id="task-desc"
              rows={2}
              disabled={isCompletedLocked}
              maxLength={VALIDATION_LIMITS.descriptionMaxLength}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Key deliverables or checklist notes..."
              className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60 resize-none"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="min-w-0">
              <label htmlFor="task-date" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Due Date
              </label>
              <input
                id="task-date"
                type="date"
                required
                disabled={isCompletedLocked}
                value={dueDate}
                onChange={(e) => setDueDate(e.target.value)}
                className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm font-mono-tabular bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
              />
            </div>
            <div className="min-w-0">
              <label htmlFor="task-time" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Due Time (Optional)
              </label>
              <input
                id="task-time"
                type="time"
                disabled={isCompletedLocked}
                value={dueTime}
                onChange={(e) => setDueTime(e.target.value)}
                className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm font-mono-tabular bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="min-w-0">
              <label htmlFor="task-category" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Category
              </label>
              <select
                id="task-category"
                disabled={isCompletedLocked}
                value={category}
                onChange={(e) => setCategory(e.target.value as Category)}
                className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="min-w-0">
              <label htmlFor="task-priority" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Priority
              </label>
              <select
                id="task-priority"
                disabled={isCompletedLocked}
                value={priority}
                onChange={(e) => setPriority(e.target.value as TaskPriority)}
                className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
              >
                <option value="low">Low</option>
                <option value="medium">Medium</option>
                <option value="high">High</option>
              </select>
            </div>
            <div className="min-w-0">
              <label htmlFor="task-status" className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
                Status
              </label>
              <select
                id="task-status"
                disabled={isCompletedLocked}
                value={status}
                onChange={(e) => setStatus(e.target.value as TaskStatus)}
                className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
              >
                <option value="todo">To Do</option>
                <option value="in_progress">In Progress</option>
                <option value="completed">Completed</option>
              </select>
            </div>
          </div>

          <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between pt-4 border-t border-slate-200 dark:border-slate-800 gap-2.5">
            <div>
              {editingTask && (
                <button
                  type="button"
                  disabled={submitting}
                  onClick={async () => {
                    setSubmitting(true);
                    try {
                      await onDelete(editingTask);
                      onClose();
                    } finally {
                      setSubmitting(false);
                    }
                  }}
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              )}
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 bg-slate-100 sm:bg-transparent dark:bg-slate-800 sm:dark:bg-transparent hover:bg-slate-200 sm:hover:bg-slate-100 dark:hover:bg-slate-700 sm:dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
              >
                {isCompletedLocked ? 'Close' : 'Cancel'}
              </button>
              {!isCompletedLocked && (
                <>
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => void submitTask(true)}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-sm font-medium text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <BellPlus className="w-4 h-4" />
                    Save &amp; Remind
                  </button>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {submitting ? 'Saving...' : editingTask ? 'Save Task' : 'Create Task'}
                  </button>
                </>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
