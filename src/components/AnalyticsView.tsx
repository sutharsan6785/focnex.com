import { useMemo, useState } from 'react';
import { addDays, format, parseISO, subDays, subMonths } from 'date-fns';
import { motion } from 'motion/react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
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

type DateRangeFilter = '7d' | '30d' | '90d' | 'all';
type ChartViewMode = 'weekly' | 'monthly';

export function AnalyticsView({ reminders, tasks, timezone }: AnalyticsViewProps) {
  const todayStr = getTodayInTimezone(timezone);
  const [dateRange, setDateRange] = useState<DateRangeFilter>('30d');
  const [chartMode, setChartMode] = useState<ChartViewMode>('weekly');

  const todayDate = useMemo(() => parseISO(todayStr), [todayStr]);

  // Filter tasks & reminders by selected date range window
  const { filteredTasks, filteredReminders } = useMemo(() => {
    if (dateRange === 'all') {
      return { filteredTasks: tasks, filteredReminders: reminders };
    }
    const span = dateRange === '7d' ? 7 : dateRange === '30d' ? 30 : 90;
    const minStr = format(subDays(todayDate, span), 'yyyy-MM-dd');
    const maxStr = format(addDays(todayDate, span), 'yyyy-MM-dd');
    return {
      filteredTasks: tasks.filter((t) => t.dueDate >= minStr && t.dueDate <= maxStr),
      filteredReminders: reminders.filter((r) => r.date >= minStr && r.date <= maxStr),
    };
  }, [tasks, reminders, dateRange, todayDate]);

  const metrics = useMemo(() => {
    const totalRem = filteredReminders.length;
    const completedRem = filteredReminders.filter((r) => r.status === 'completed').length;
    const missedRem = filteredReminders.filter((r) => r.status === 'missed').length;
    const snoozedRem = filteredReminders.filter((r) => r.status === 'snoozed').length;
    const scheduledRem = filteredReminders.filter((r) => r.status === 'scheduled').length;

    const totalTasks = filteredTasks.length;
    const completedTasks = filteredTasks.filter((t) => t.status === 'completed').length;
    const pendingTasks = totalTasks - completedTasks;

    const combinedTotal = totalTasks + totalRem;
    const combinedCompleted = completedTasks + completedRem;
    const productivityPct =
      combinedTotal > 0 ? Math.round((combinedCompleted / combinedTotal) * 100) : 0;

    const remRate = totalRem > 0 ? Math.round((completedRem / totalRem) * 100) : 0;
    const taskRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    return {
      totalRem,
      completedRem,
      missedRem,
      snoozedRem,
      scheduledRem,
      totalTasks,
      completedTasks,
      pendingTasks,
      productivityPct,
      remRate,
      taskRate,
    };
  }, [filteredReminders, filteredTasks]);

  // Weekly productivity series (7 days ending/centered around today)
  const weeklySeries = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, idx) => {
      const d = addDays(todayDate, idx - 3);
      return {
        dateKey: format(d, 'yyyy-MM-dd'),
        label: format(d, 'EEE d'),
        completed: 0,
        pending: 0,
        missed: 0,
      };
    });

    const map = new Map(days.map((d) => [d.dateKey, d]));
    for (const t of tasks) {
      const bucket = map.get(t.dueDate);
      if (!bucket) continue;
      if (t.status === 'completed') bucket.completed += 1;
      else bucket.pending += 1;
    }
    for (const r of reminders) {
      const bucket = map.get(r.date);
      if (!bucket) continue;
      if (r.status === 'completed') bucket.completed += 1;
      else if (r.status === 'missed') bucket.missed += 1;
      else bucket.pending += 1;
    }

    return days;
  }, [tasks, reminders, todayDate]);

  // Monthly productivity series (past 6 months including current month)
  const monthlySeries = useMemo(() => {
    const months = Array.from({ length: 6 }, (_, idx) => {
      const m = subMonths(todayDate, 5 - idx);
      return {
        monthKey: format(m, 'yyyy-MM'),
        label: format(m, 'MMM yy'),
        completed: 0,
        pending: 0,
        productivity: 0,
      };
    });

    const map = new Map(months.map((m) => [m.monthKey, m]));
    for (const t of tasks) {
      const bucket = map.get(t.dueDate.slice(0, 7));
      if (!bucket) continue;
      if (t.status === 'completed') bucket.completed += 1;
      else bucket.pending += 1;
    }
    for (const r of reminders) {
      const bucket = map.get(r.date.slice(0, 7));
      if (!bucket) continue;
      if (r.status === 'completed') bucket.completed += 1;
      else bucket.pending += 1;
    }

    for (const m of months) {
      const total = m.completed + m.pending;
      m.productivity = total > 0 ? Math.round((m.completed / total) * 100) : 0;
    }

    return months;
  }, [tasks, reminders, todayDate]);

  // Completed vs Pending tasks donut data
  const taskSplitData = useMemo(
    () => [
      { name: 'Completed', value: metrics.completedTasks, color: '#10b981' },
      { name: 'Pending', value: metrics.pendingTasks, color: '#6366f1' },
    ],
    [metrics.completedTasks, metrics.pendingTasks]
  );

  // Daily Activity Tracking (last 14 days heatmap grid)
  const dailyActivity = useMemo(() => {
    const days = Array.from({ length: 14 }, (_, idx) => {
      const d = subDays(todayDate, 13 - idx);
      const key = format(d, 'yyyy-MM-dd');
      return {
        dateKey: key,
        dayLabel: format(d, 'EEE'),
        numLabel: format(d, 'd'),
        completed: 0,
        total: 0,
      };
    });
    const map = new Map(days.map((d) => [d.dateKey, d]));
    for (const t of tasks) {
      const b = map.get(t.dueDate);
      if (!b) continue;
      b.total += 1;
      if (t.status === 'completed') b.completed += 1;
    }
    for (const r of reminders) {
      const b = map.get(r.date);
      if (!b) continue;
      b.total += 1;
      if (r.status === 'completed') b.completed += 1;
    }
    return days;
  }, [tasks, reminders, todayDate]);

  const categoryRows = useMemo(() => {
    return CATEGORIES.map((cat) => {
      const catRems = filteredReminders.filter((r) => r.category === cat);
      const catTasks = filteredTasks.filter((t) => t.category === cat);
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
  }, [filteredReminders, filteredTasks]);

  const rangeOptions: Array<{ id: DateRangeFilter; label: string }> = [
    { id: '7d', label: '7 Days' },
    { id: '30d', label: '30 Days' },
    { id: '90d', label: '90 Days' },
    { id: 'all', label: 'All Time' },
  ];

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Top Filter Toolbar */}
      <div className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 sm:p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Productivity &amp; Activity Analytics
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Live metrics calculated from your synced Firestore tasks and reminders ({timezone})
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg overflow-x-auto max-w-full">
          {rangeOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setDateRange(opt.id)}
              className={`min-h-[36px] sm:min-h-0 px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                dateRange === opt.id
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        {[
          {
            label: 'Overall Productivity',
            value: `${metrics.productivityPct}%`,
            sub: `${metrics.completedTasks + metrics.completedRem} of ${metrics.totalTasks + metrics.totalRem} done`,
            color: 'text-indigo-600 dark:text-indigo-400',
          },
          {
            label: 'Task Completion',
            value: `${metrics.taskRate}%`,
            sub: `${metrics.completedTasks} completed · ${metrics.pendingTasks} pending`,
            color: 'text-emerald-600 dark:text-emerald-400',
          },
          {
            label: 'Reminder Completion',
            value: `${metrics.remRate}%`,
            sub: `${metrics.completedRem} of ${metrics.totalRem} completed`,
            color: 'text-blue-600 dark:text-blue-400',
          },
          {
            label: 'Missed Reminders',
            value: String(metrics.missedRem),
            sub: `${metrics.snoozedRem} currently snoozed`,
            color:
              metrics.missedRem > 0
                ? 'text-red-600 dark:text-red-400'
                : 'text-slate-900 dark:text-white',
          },
        ].map((kpi, idx) => (
          <motion.div
            key={kpi.label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: idx * 0.04 }}
            className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-5 min-w-0"
          >
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">{kpi.label}</p>
            <p className={`mt-1.5 sm:mt-2 text-2xl font-bold font-mono-tabular ${kpi.color}`}>
              {kpi.value}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums truncate">
              {kpi.sub}
            </p>
          </motion.div>
        ))}
      </div>

      {/* Interactive Weekly / Monthly Productivity Chart + Completed vs Pending Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 sm:gap-6">
        <section className="lg:col-span-2 min-w-0 glass-surface border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4 sm:mb-5">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                {chartMode === 'weekly'
                  ? 'Weekly Productivity Overview'
                  : 'Monthly Productivity Trend (6 Months)'}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {chartMode === 'weekly'
                  ? `Completed, pending, and missed tasks & reminders centered on ${todayStr}`
                  : 'Monthly completed vs pending volume across your workspace'}
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 rounded-lg self-start sm:self-auto shrink-0">
              <button
                type="button"
                onClick={() => setChartMode('weekly')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  chartMode === 'weekly'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Weekly
              </button>
              <button
                type="button"
                onClick={() => setChartMode('monthly')}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  chartMode === 'monthly'
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-500 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                Monthly
              </button>
            </div>
          </div>

          <div className="h-60 sm:h-68 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === 'weekly' ? (
                <BarChart data={weeklySeries} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#64748b" strokeOpacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} interval={0} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderRadius: '0.75rem',
                      border: '1px solid #334155',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Bar dataKey="completed" name="Completed" fill="#10b981" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="pending" name="Pending / Active" fill="#6366f1" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="missed" name="Missed" fill="#ef4444" radius={[4, 4, 0, 0]} />
                </BarChart>
              ) : (
                <AreaChart data={monthlySeries} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="completedGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#10b981" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#10b981" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="pendingGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#6366f1" stopOpacity={0.35} />
                      <stop offset="95%" stopColor="#6366f1" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#64748b" strokeOpacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#94a3b8' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderRadius: '0.75rem',
                      border: '1px solid #334155',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="completed"
                    name="Completed"
                    stroke="#10b981"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#completedGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="pending"
                    name="Pending"
                    stroke="#6366f1"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#pendingGrad)"
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        </section>

        {/* Completed vs Pending Tasks Donut */}
        <section className="min-w-0 glass-surface border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6 flex flex-col justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Completed vs Pending Tasks
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Distribution within selected range
            </p>
          </div>

          {metrics.totalTasks > 0 ? (
            <div className="h-44 w-full my-2">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={taskSplitData}
                    dataKey="value"
                    nameKey="name"
                    cx="50%"
                    cy="50%"
                    innerRadius={48}
                    outerRadius={70}
                    paddingAngle={4}
                  >
                    {taskSplitData.map((entry) => (
                      <Cell key={entry.name} fill={entry.color} stroke="none" />
                    ))}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0f172a',
                      borderRadius: '0.75rem',
                      border: '1px solid #334155',
                      color: '#f8fafc',
                      fontSize: '12px',
                    }}
                  />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-slate-400">
              No tasks in this date range yet.
            </div>
          )}

          <div className="space-y-2.5 pt-3 border-t border-slate-200/80 dark:border-slate-800/80 text-xs">
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-300 font-medium">Completed Tasks</span>
              <span className="font-mono-tabular font-semibold text-emerald-600 dark:text-emerald-400">
                {metrics.completedTasks} ({metrics.taskRate}%)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-600 dark:text-slate-300 font-medium">Pending Tasks</span>
              <span className="font-mono-tabular font-semibold text-indigo-600 dark:text-indigo-400">
                {metrics.pendingTasks} ({metrics.totalTasks > 0 ? 100 - metrics.taskRate : 0}%)
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Daily Activity Tracking (14-Day Grid) */}
      <section className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl p-4 sm:p-6">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Daily Activity Tracking (Last 14 Days)
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              Completed items vs total scheduled workload per day
            </p>
          </div>
          <span className="text-xs font-mono-tabular text-slate-500 dark:text-slate-400">
            Ending {todayStr}
          </span>
        </div>

        <div className="grid grid-cols-7 sm:grid-cols-14 gap-2">
          {dailyActivity.map((day) => {
            const intensity =
              day.total === 0
                ? 'bg-slate-100 dark:bg-slate-800/70 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                : day.completed === day.total
                ? 'bg-emerald-500/20 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                : day.completed > 0
                ? 'bg-indigo-500/20 border-indigo-500/50 text-indigo-700 dark:text-indigo-300'
                : 'bg-blue-500/15 border-blue-500/40 text-blue-700 dark:text-blue-300';

            return (
              <div
                key={day.dateKey}
                title={`${day.dateKey}: ${day.completed} completed / ${day.total} total`}
                className={`rounded-lg border p-2 text-center transition-colors ${intensity}`}
              >
                <p className="text-[10px] font-medium opacity-80">{day.dayLabel.slice(0, 2)}</p>
                <p className="mt-0.5 text-xs font-bold font-mono-tabular">{day.numLabel}</p>
                <p className="mt-1 text-[10px] font-mono-tabular opacity-90">
                  {day.completed}/{day.total}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* Category Breakdown */}
      <section className="glass-surface border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 sm:px-6 py-4 border-b border-slate-200 dark:border-slate-800">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Category Breakdown
          </h3>
        </div>

        {/* Mobile Stacked List (< 640px, zero horizontal scrolling) */}
        <div className="sm:hidden divide-y divide-slate-200/80 dark:divide-slate-800/80">
          {categoryRows.map((row) => (
            <div key={row.category} className="px-4 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  {row.category}
                </p>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {row.reminders} reminders · {row.tasks} tasks
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-sm font-semibold font-mono-tabular text-slate-900 dark:text-slate-100">
                  {row.completionPct}%
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono-tabular">
                  {row.total} total
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop & Tablet Table (>= 640px) */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/40 text-xs font-medium text-slate-500 dark:text-slate-400">
                <th className="py-3 px-4 md:px-6">Category</th>
                <th className="py-3 px-4 md:px-6 text-right">Reminders</th>
                <th className="py-3 px-4 md:px-6 text-right">Tasks</th>
                <th className="py-3 px-4 md:px-6 text-right">Combined Total</th>
                <th className="py-3 px-4 md:px-6 text-right">Completion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800/80 text-sm">
              {categoryRows.map((row) => (
                <tr
                  key={row.category}
                  className="hover:bg-slate-50/70 dark:hover:bg-slate-800/30 transition-colors"
                >
                  <td className="py-3 px-4 md:px-6 font-medium text-slate-900 dark:text-slate-100">
                    {row.category}
                  </td>
                  <td className="py-3 px-4 md:px-6 text-right font-mono-tabular text-slate-600 dark:text-slate-300">
                    {row.reminders}
                  </td>
                  <td className="py-3 px-4 md:px-6 text-right font-mono-tabular text-slate-600 dark:text-slate-300">
                    {row.tasks}
                  </td>
                  <td className="py-3 px-4 md:px-6 text-right font-mono-tabular text-slate-900 dark:text-slate-100 font-medium">
                    {row.total}
                  </td>
                  <td className="py-3 px-4 md:px-6 text-right font-mono-tabular text-slate-600 dark:text-slate-300">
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
