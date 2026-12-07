import React, { useEffect, useState } from 'react';
import {
  AlarmClock,
  Bell,
  BellOff,
  CheckCircle2,
  Copy,
  Link2,
  Repeat,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORIES,
  Category,
  NOTIFICATION_TYPES,
  NotificationType,
  ReminderFormInput,
  ReminderItem,
  ReminderStatus,
  REPEAT_OPTIONS,
  RepeatType,
  TaskItem,
  VALIDATION_LIMITS,
} from '../types';
import { getTimezoneOptions, getTodayInTimezone } from '../utils/datetime';

interface ReminderModalProps {
  isOpen: boolean;
  onClose: () => void;
  editingReminder: ReminderItem | null;
  defaultDate?: string;
  defaultTime: string;
  defaultTimezone: string;
  defaultTaskId?: string;
  defaultCategory?: Category;
  defaultTitle?: string;
  tasks: TaskItem[];
  onSave: (input: ReminderFormInput, existingId?: string) => Promise<void>;
  onComplete: (reminder: ReminderItem) => Promise<void>;
  onSnooze: (reminder: ReminderItem, minutes: number) => Promise<void>;
  onDelete: (reminderId: string) => Promise<void>;
  onDuplicate: (reminder: ReminderItem) => void;
}

const SNOOZE_PRESETS = [5, 10, 15, 30, 60];

export function ReminderModal({
  isOpen,
  onClose,
  editingReminder,
  defaultDate,
  defaultTime,
  defaultTimezone,
  defaultTaskId,
  defaultCategory,
  defaultTitle,
  tasks,
  onSave,
  onComplete,
  onSnooze,
  onDelete,
  onDuplicate,
}: ReminderModalProps) {
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [date, setDate] = useState('');
  const [time, setTime] = useState('09:00');
  const [timezone, setTimezone] = useState(defaultTimezone);
  const [taskId, setTaskId] = useState('');
  const [category, setCategory] = useState<Category>('General');
  const [repeatType, setRepeatType] = useState<RepeatType>('Never');
  const [notificationType, setNotificationType] = useState<NotificationType>('Both');
  const [status, setStatus] = useState<ReminderStatus>('scheduled');
  const [notificationEnabled, setNotificationEnabled] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const isCompletedLocked = editingReminder?.status === 'completed';

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    if (editingReminder) {
      setTitle(editingReminder.title);
      setDescription(editingReminder.description);
      setDate(editingReminder.date);
      setTime(editingReminder.time);
      setTimezone(editingReminder.timezone || defaultTimezone);
      setTaskId(editingReminder.taskId || '');
      setCategory(editingReminder.category);
      setRepeatType(editingReminder.repeatType);
      setNotificationType(editingReminder.notificationType);
      setStatus(editingReminder.status);
      setNotificationEnabled(editingReminder.notificationEnabled);
    } else {
      setTitle(defaultTitle || '');
      setDescription('');
      setDate(defaultDate || getTodayInTimezone(defaultTimezone));
      setTime(defaultTime || '09:00');
      setTimezone(defaultTimezone);
      setTaskId(defaultTaskId || '');
      setCategory(defaultCategory || 'General');
      setRepeatType('Never');
      setNotificationType('Both');
      setStatus('scheduled');
      setNotificationEnabled(true);
    }
  }, [
    isOpen,
    editingReminder,
    defaultDate,
    defaultTime,
    defaultTimezone,
    defaultTaskId,
    defaultCategory,
    defaultTitle,
  ]);

  if (!isOpen) return null;

  const timezoneOptions = getTimezoneOptions(timezone);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isCompletedLocked) return;

    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setError('Please enter a reminder title.');
      return;
    }
    if (trimmedTitle.length > VALIDATION_LIMITS.titleMaxLength) {
      setError(`Title must be ${VALIDATION_LIMITS.titleMaxLength} characters or fewer.`);
      return;
    }
    if (!VALIDATION_LIMITS.datePattern.test(date)) {
      setError('Please choose a valid date.');
      return;
    }
    if (!VALIDATION_LIMITS.timePattern.test(time)) {
      setError('Please choose a valid time.');
      return;
    }

    setSubmitting(true);
    setError('');
    try {
      await onSave(
        {
          title: trimmedTitle,
          description: description.trim().slice(0, VALIDATION_LIMITS.descriptionMaxLength),
          date,
          time,
          timezone,
          taskId,
          category,
          repeatType,
          notificationType,
          status: editingReminder ? (status === 'missed' ? 'scheduled' : status) : status,
          notificationEnabled,
        },
        editingReminder?.reminderId
      );
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save reminder.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickComplete = async () => {
    if (!editingReminder || isCompletedLocked) return;
    setSubmitting(true);
    try {
      await onComplete(editingReminder);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete reminder.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickSnooze = async (minutes: number) => {
    if (!editingReminder || isCompletedLocked) return;
    setSubmitting(true);
    try {
      await onSnooze(editingReminder, minutes);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to snooze reminder.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleQuickDelete = async () => {
    if (!editingReminder) return;
    setSubmitting(true);
    try {
      await onDelete(editingReminder.reminderId);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete reminder.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/50 backdrop-blur-xs p-0 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reminder-modal-title"
    >
      <div className="w-full max-w-xl max-h-[92dvh] flex flex-col bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-2xl sm:rounded-xl shadow-xl overflow-hidden">
        <div className="flex items-center justify-between px-4 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
          <div className="min-w-0 pr-2">
            <h2
              id="reminder-modal-title"
              className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate"
            >
              {editingReminder
                ? isCompletedLocked
                  ? 'Completed Reminder Details'
                  : 'Edit Reminder'
                : 'New Reminder'}
            </h2>
            {isCompletedLocked && editingReminder.completedAt && (
              <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-0.5 tabular-nums">
                Completed on {new Date(editingReminder.completedAt).toLocaleString()}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="min-h-[40px] min-w-[40px] -mr-1.5 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="overflow-y-auto flex-1">
          {/* Active Reminder Quick Actions */}
          {editingReminder && !isCompletedLocked && (
            <div className="px-4 sm:px-6 py-3 bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
              <div className="flex items-center">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={handleQuickComplete}
                  className="w-full sm:w-auto min-h-[40px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-3 py-2 sm:py-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Mark Completed
                </button>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs text-slate-500 dark:text-slate-400 inline-flex items-center gap-1 mr-1">
                  <AlarmClock className="w-3.5 h-3.5" />
                  Snooze:
                </span>
                {SNOOZE_PRESETS.map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    disabled={submitting}
                    onClick={() => handleQuickSnooze(mins)}
                    className="min-h-[36px] sm:min-h-0 px-2.5 py-1 text-xs font-medium font-mono-tabular text-slate-700 dark:text-slate-300 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-400 rounded-md transition-colors whitespace-nowrap shrink-0"
                  >
                    {mins >= 60 ? `${mins / 60}h` : `${mins}m`}
                  </button>
                ))}
              </div>
            </div>
          )}

          <form onSubmit={handleSubmit} className="p-4 sm:p-6 space-y-4">
            {error && (
              <div className="p-3 text-sm text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg">
                {error}
              </div>
            )}

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="rem-title"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Reminder Title
                </label>
                <span className="text-xs text-slate-400 tabular-nums">
                  {title.length}/{VALIDATION_LIMITS.titleMaxLength}
                </span>
              </div>
              <input
                id="rem-title"
                type="text"
                required
                disabled={isCompletedLocked}
                maxLength={VALIDATION_LIMITS.titleMaxLength}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g., Submit algorithms assignment"
                className="w-full min-h-[44px] sm:min-h-0 px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label
                  htmlFor="rem-desc"
                  className="text-xs font-medium text-slate-700 dark:text-slate-300"
                >
                  Description
                </label>
                <span className="text-xs text-slate-400 tabular-nums">
                  {description.length}/{VALIDATION_LIMITS.descriptionMaxLength}
                </span>
              </div>
              <textarea
                id="rem-desc"
                rows={2}
                disabled={isCompletedLocked}
                maxLength={VALIDATION_LIMITS.descriptionMaxLength}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Add notes, links, or preparation details..."
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60 resize-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="min-w-0">
                <label
                  htmlFor="rem-date"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Date
                </label>
                <input
                  id="rem-date"
                  type="date"
                  required
                  disabled={isCompletedLocked}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm font-mono-tabular bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
                />
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="rem-time"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Time
                </label>
                <input
                  id="rem-time"
                  type="time"
                  required
                  disabled={isCompletedLocked}
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm font-mono-tabular bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
                />
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="rem-tz"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Timezone
                </label>
                <select
                  id="rem-tz"
                  disabled={isCompletedLocked}
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
                >
                  {timezoneOptions.map((tz) => (
                    <option key={tz} value={tz}>
                      {tz}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="min-w-0">
                <label
                  htmlFor="rem-category"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Category
                </label>
                <select
                  id="rem-category"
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
                <label
                  htmlFor="rem-repeat"
                  className="flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  <Repeat className="w-3.5 h-3.5 text-slate-400" />
                  Repeat
                </label>
                <select
                  id="rem-repeat"
                  disabled={isCompletedLocked}
                  value={repeatType}
                  onChange={(e) => setRepeatType(e.target.value as RepeatType)}
                  className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
                >
                  {REPEAT_OPTIONS.map((r) => (
                    <option key={r} value={r}>
                      {r}
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="rem-notif-type"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Notification Type
                </label>
                <select
                  id="rem-notif-type"
                  disabled={isCompletedLocked}
                  value={notificationType}
                  onChange={(e) => setNotificationType(e.target.value as NotificationType)}
                  className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
                >
                  {NOTIFICATION_TYPES.map((nt) => (
                    <option key={nt} value={nt}>
                      {nt}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="min-w-0">
                <label
                  htmlFor="rem-task"
                  className="flex items-center gap-1 text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  <Link2 className="w-3.5 h-3.5 text-slate-400" />
                  Related Task (Optional)
                </label>
                <select
                  id="rem-task"
                  disabled={isCompletedLocked}
                  value={taskId}
                  onChange={(e) => setTaskId(e.target.value)}
                  className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
                >
                  <option value="">No linked task</option>
                  {tasks.map((t) => (
                    <option key={t.taskId} value={t.taskId}>
                      {t.title} ({t.dueDate})
                    </option>
                  ))}
                </select>
              </div>

              <div className="min-w-0">
                <label
                  htmlFor="rem-status"
                  className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5"
                >
                  Reminder Status
                </label>
                <select
                  id="rem-status"
                  disabled={isCompletedLocked}
                  value={status}
                  onChange={(e) => setStatus(e.target.value as ReminderStatus)}
                  className="w-full min-w-0 min-h-[44px] sm:min-h-0 px-3 py-2 text-sm bg-white dark:bg-slate-950 text-slate-900 dark:text-slate-100 border border-slate-300 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/30 focus:border-blue-600 disabled:opacity-60"
                >
                  <option value="scheduled">Scheduled</option>
                  <option value="snoozed">Snoozed</option>
                  <option value="missed">Missed</option>
                  {(!editingReminder || isCompletedLocked) && (
                    <option value="completed">Completed</option>
                  )}
                </select>
              </div>
            </div>

            <div className="flex items-center justify-between gap-3 py-3 px-3.5 bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 rounded-lg">
              <div className="flex items-center gap-2.5 min-w-0">
                {notificationEnabled ? (
                  <Bell className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" />
                ) : (
                  <BellOff className="w-4 h-4 text-slate-400 shrink-0" />
                )}
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Trigger Alert Notification
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Deliver browser &amp; in-app reminder notification at the scheduled time.
                  </p>
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={notificationEnabled}
                disabled={isCompletedLocked}
                onClick={() => setNotificationEnabled((v) => !v)}
                className={`relative inline-flex h-6 w-11 shrink-0 rounded-full transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 disabled:opacity-50 ${
                  notificationEnabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-5 w-5 transform rounded-full bg-white shadow transition-transform mt-0.5 ${
                    notificationEnabled ? 'translate-x-5' : 'translate-x-0.5'
                  }`}
                />
              </button>
            </div>

            <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between pt-4 border-t border-slate-200 dark:border-slate-800 gap-2.5">
              <div>
                {editingReminder && (
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={handleQuickDelete}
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
                  className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-medium text-slate-700 dark:text-slate-300 bg-slate-100 sm:bg-transparent dark:bg-slate-800 sm:dark:bg-transparent hover:bg-slate-200 sm:hover:bg-slate-100 dark:hover:bg-slate-700 sm:dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  {isCompletedLocked ? 'Close' : 'Cancel'}
                </button>

                {isCompletedLocked && editingReminder ? (
                  <button
                    type="button"
                    onClick={() => {
                      onDuplicate(editingReminder);
                    }}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    <Copy className="w-4 h-4" />
                    Schedule Again
                  </button>
                ) : (
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full sm:w-auto min-h-[44px] sm:min-h-0 px-4 py-2 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors whitespace-nowrap shrink-0"
                  >
                    {submitting
                      ? 'Saving...'
                      : editingReminder
                      ? 'Save Changes'
                      : 'Create Reminder'}
                  </button>
                )}
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}
