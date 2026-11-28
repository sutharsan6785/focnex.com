import { useMemo } from 'react';
import { addDays, format, parseISO } from 'date-fns';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { CATEGORIES, ReminderItem, TaskItem } from '../types';
import { getTodayInTimezone } from '../utils/datetime';

interface AnalyticsViewProps {
  reminders: ReminderItem[];
  tasks: TaskItem[];
  timezone: string;
}

export function AnalyticsView({ reminders, tasks, timezone }: AnalyticsViewProps) {
  const todayStr = getTodayInTimezone(timezone);

  const metrics = useMemo(() => {
    const totalRem = reminders.length;
    const completedRem = reminders.filter((r) => r.status === 'completed').length;
    const missedRem = reminders.filter((r) => r.status === 'missed').length;
    const snoozedRem = reminders.filter((r) => r.status === 'snoozed').length;
    const scheduledRem = reminders.filter((r) => r.status === 'scheduled').length;
    const recurringRem = reminders.filter(
      (r) => r.repeatType !== 'Never' && r.status !== 'completed'
    ).length;

    const totalTasks = tasks.length;
    const completedTasks = tasks.filter((t) => t.status === 'completed').length;

    const remRate = totalRem > 0 ? Math.round((completedRem / totalRem) * 100) : 0;
    const taskRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    return {
      totalRem,
      completedRem,
      missedRem,
      snoozedRem,
      scheduledRem,
      recurringRem,
      totalTasks,
      completedTasks,
      remRate,
      taskRate,
    };
  }, [reminders, tasks]);

  const weeklySeries = useMemo(() => {
    const todayDate = parseISO(todayStr);
    const days = Array.from({ length: 7 }, (_, idx) => {
      const d = addDays(todayDate, idx - 3);
      return {
        dateKey: format(d, 'yyyy-MM-dd'),
        label: format(d, 'EEE d'),
        completed: 0,
        active: 0,
        missed: 0,
      };
    });

    const map = new Map(days.map((d) => [d.dateKey, d]));
    for (const r of reminders) {
      const bucket = map.get(r.date);
      if (!bucket) continue;
      if (r.status === 'completed') bucket.completed += 1;
      else if (r.status === 'missed') bucket.missed += 1;
      else bucket.active += 1;
    }

    return days;
  }, [reminders, todayStr]);

  const categoryRows = useMemo(() => {
    return CATEGORIES.map((cat) => {
      const catRems = reminders.filter((r) => r.category === cat);
      const catTasks = tasks.filter((t) => t.category === cat);
      const catCompleted =
        catRems.filter((r) => r.status === 'completed').length +
        catTasks.filter((t) => t.status === 'completed').length;
      const total = catRems.length + catTasks.length;
      return {
        category: cat,
        reminders: catRems.length,
        tasks: catTasks.length,
        total,
        completionPct: total > 0 ? Math.round((catCompleted / total) * 100) : 0,
      };
    });
  }, [reminders, tasks]);

  return (
    <div className="space-y-6">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Reminder Completion
          </p>
          <p className="mt-2 text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
            {metrics.remRate}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {metrics.completedRem} of {metrics.totalRem} reminders completed
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Task Completion
          </p>
          <p className="mt-2 text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
            {metrics.taskRate}%
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {metrics.completedTasks} of {metrics.totalTasks} tasks completed
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Active Recurring Schedules
          </p>
          <p className="mt-2 text-2xl font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
            {metrics.recurringRem}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Daily, weekly, and monthly rules
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Missed Reminders
          </p>
          <p
            className={`mt-2 text-2xl font-semibold font-mono-tabular ${
              metrics.missedRem > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {metrics.missedRem}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {metrics.snoozedRem} currently snoozed
          </p>
        </div>
      </div>

      {/* Charts Row */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <div className="mb-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              7-Day Reminder Schedule Window
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Completed, active, and missed reminders centered around today ({todayStr})
            </p>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={weeklySeries} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#94a3b8" strokeOpacity={0.2} />
                <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: '0.5rem',
                    border: '1px solid #cbd5e1',
                    fontSize: '12px',
                  }}
                />
                <Bar dataKey="completed" name="Completed" fill="#16a34a" radius={[4, 4, 0, 0]} />
                <Bar dataKey="active" name="Scheduled / Snoozed" fill="#2563eb" radius={[4, 4, 0, 0]} />
                <Bar dataKey="missed" name="Missed" fill="#dc2626" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Status Distribution */}
        <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-6">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Reminder Status Breakdown
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 mb-5">
            Live Firestore count across all states
          </p>
          <div className="space-y-4">
            {[
              { label: 'Scheduled', count: metrics.scheduledRem, color: 'bg-blue-600' },
              { label: 'Completed', count: metrics.completedRem, color: 'bg-emerald-600' },
              { label: 'Snoozed', count: metrics.snoozedRem, color: 'bg-amber-500' },
              { label: 'Missed', count: metrics.missedRem, color: 'bg-red-600' },
            ].map((row) => {
              const pct =
                metrics.totalRem > 0 ? Math.round((row.count / metrics.totalRem) * 100) : 0;
              return (
                <div key={row.label}>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      {row.label}
                    </span>
                    <span className="font-mono-tabular text-slate-500 dark:text-slate-400">
                      {row.count} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                    <div
                      className={`h-full ${row.color} rounded-full transition-all`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Category Table */}
      <section className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Category Breakdown
          </h2>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-6">Category</th>
                <th className="py-3 px-6 text-right">Reminders</th>
                <th className="py-3 px-6 text-right">Tasks</th>
                <th className="py-3 px-6 text-right">Combined Total</th>
                <th className="py-3 px-6 text-right">Completion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80 text-sm">
              {categoryRows.map((row) => (
                <tr
                  key={row.category}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <td className="py-3 px-6 font-medium text-slate-900 dark:text-slate-100">
                    {row.category}
                  </td>
                  <td className="py-3 px-6 text-right font-mono-tabular text-slate-600 dark:text-slate-300">
                    {row.reminders}
                  </td>
                  <td className="py-3 px-6 text-right font-mono-tabular text-slate-600 dark:text-slate-300">
                    {row.tasks}
                  </td>
                  <td className="py-3 px-6 text-right font-mono-tabular text-slate-900 dark:text-slate-100 font-medium">
                    {row.total}
                  </td>
                  <td className="py-3 px-6 text-right font-mono-tabular text-slate-600 dark:text-slate-300">
                    {row.completionPct}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
