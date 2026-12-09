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
import { CATEGORIES, FocusSessionItem, ReminderItem, TaskItem } from '../types';
import { getTodayInTimezone } from '../utils/datetime';

interface AnalyticsViewProps {
  reminders: ReminderItem[];
  tasks: TaskItem[];
  focusSessions?: FocusSessionItem[];
  dailyGoal?: number;
  timezone: string;
}

type DateRangeFilter = '7d' | '30d' | '90d' | 'all';
type ChartViewMode = 'weekly' | 'monthly';

const TOOLTIP_STYLE = {
  backgroundColor: '#171B24',
  borderRadius: '0.75rem',
  border: '1px solid #303541',
  color: '#F5F1E8',
  fontSize: '12px',
};

export function AnalyticsView({
  reminders,
  tasks,
  focusSessions = [],
  dailyGoal = 5,
  timezone,
}: AnalyticsViewProps) {
  const todayStr = getTodayInTimezone(timezone);
  const [dateRange, setDateRange] = useState<DateRangeFilter>('30d');
  const [chartMode, setChartMode] = useState<ChartViewMode>('weekly');

  const todayDate = useMemo(() => parseISO(todayStr), [todayStr]);

  const { filteredTasks, filteredReminders, filteredFocus } = useMemo(() => {
    const focusOnly = focusSessions.filter((s) => s.mode === 'focus');
    if (dateRange === 'all') {
      return {
        filteredTasks: tasks,
        filteredReminders: reminders,
        filteredFocus: focusOnly,
      };
    }
    const span = dateRange === '7d' ? 7 : dateRange === '30d' ? 30 : 90;
    const minStr = format(subDays(todayDate, span), 'yyyy-MM-dd');
    const maxStr = format(addDays(todayDate, span), 'yyyy-MM-dd');
    return {
      filteredTasks: tasks.filter((t) => t.dueDate >= minStr && t.dueDate <= maxStr),
      filteredReminders: reminders.filter((r) => r.date >= minStr && r.date <= maxStr),
      filteredFocus: focusOnly.filter((s) => {
        const day = s.completedAt.slice(0, 10);
        return day >= minStr && day <= maxStr;
      }),
    };
  }, [tasks, reminders, focusSessions, dateRange, todayDate]);

  const metrics = useMemo(() => {
    const totalRem = filteredReminders.length;
    const completedRem = filteredReminders.filter((r) => r.status === 'completed').length;
    const missedRem = filteredReminders.filter((r) => r.status === 'missed').length;
    const snoozedRem = filteredReminders.filter((r) => r.status === 'snoozed').length;

    const totalTasks = filteredTasks.length;
    const completedTasks = filteredTasks.filter((t) => t.status === 'completed').length;
    const pendingTasks = totalTasks - completedTasks;

    const combinedTotal = totalTasks + totalRem;
    const combinedCompleted = completedTasks + completedRem;
    const productivityPct =
      combinedTotal > 0 ? Math.round((combinedCompleted / combinedTotal) * 100) : 0;

    const remRate = totalRem > 0 ? Math.round((completedRem / totalRem) * 100) : 0;
    const taskRate = totalTasks > 0 ? Math.round((completedTasks / totalTasks) * 100) : 0;

    const totalFocusMinutes = filteredFocus.reduce((acc, s) => acc + s.durationMinutes, 0);
    const focusSessionCount = filteredFocus.length;
    const avgFocusMinutes =
      focusSessionCount > 0 ? Math.round(totalFocusMinutes / focusSessionCount) : 0;

    const todayCompletedTasks = tasks.filter(
      (t) => t.dueDate === todayStr && t.status === 'completed'
    ).length;

    return {
      totalRem,
      completedRem,
      missedRem,
      snoozedRem,
      totalTasks,
      completedTasks,
      pendingTasks,
      productivityPct,
      remRate,
      taskRate,
      totalFocusMinutes,
      focusSessionCount,
      avgFocusMinutes,
      todayCompletedTasks,
    };
  }, [filteredReminders, filteredTasks, filteredFocus, tasks, todayStr]);

  // Weekly productivity series (7 days centered on today)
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

  // Monthly productivity series (past 6 months)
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

  // Focus Time Analysis series (last 7 days)
  const focusSeries = useMemo(() => {
    const days = Array.from({ length: 7 }, (_, idx) => {
      const d = subDays(todayDate, 6 - idx);
      return {
        dateKey: format(d, 'yyyy-MM-dd'),
        label: format(d, 'EEE'),
        minutes: 0,
        sessions: 0,
      };
    });
    const map = new Map(days.map((d) => [d.dateKey, d]));
    for (const s of focusSessions) {
      if (s.mode !== 'focus') continue;
      const bucket = map.get(s.completedAt.slice(0, 10));
      if (!bucket) continue;
      bucket.minutes += s.durationMinutes;
      bucket.sessions += 1;
    }
    return days;
  }, [focusSessions, todayDate]);

  const taskSplitData = useMemo(
    () => [
      { name: 'Completed', value: metrics.completedTasks, color: '#C6A66B' },
      { name: 'Pending', value: metrics.pendingTasks, color: '#7189A8' },
    ],
    [metrics.completedTasks, metrics.pendingTasks]
  );

  // 14-day activity grid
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

  const formatDuration = (mins: number) => {
    if (mins < 60) return `${mins}m`;
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m > 0 ? `${h}h ${m}m` : `${h}h`;
  };

  return (
    <div className="space-y-6">
      {/* Editorial Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4 pb-5 border-b border-[#E4DED3] dark:border-[#303541]">
        <div>
          <p className="text-[11px] uppercase tracking-[0.16em] text-[#9B8054] dark:text-[#C6A66B] font-medium">
            Performance Ledger
          </p>
          <h2 className="mt-1 font-editorial text-2xl sm:text-3xl font-medium text-[#252821] dark:text-[#F5F1E8] tracking-tight">
            Analytics &amp; Focus Insights
          </h2>
          <p className="mt-1 text-xs sm:text-sm text-[#77786F] dark:text-[#A7A9B1] font-body">
            Live metrics calculated from your tasks, reminders, and deep-focus sessions ({timezone})
          </p>
        </div>

        <div className="flex items-center gap-1 p-1 bg-[#ECE8DF] dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] rounded-xl overflow-x-auto max-w-full">
          {rangeOptions.map((opt) => (
            <button
              key={opt.id}
              type="button"
              onClick={() => setDateRange(opt.id)}
              className={`min-h-[34px] px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 ${
                dateRange === opt.id
                  ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] shadow-xs border border-[#E4DED3]/80 dark:border-[#303541]'
                  : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* KPI Editorial Ledger */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          {
            label: 'Overall Productivity',
            value: `${metrics.productivityPct}%`,
            sub: `${metrics.completedTasks + metrics.completedRem} of ${metrics.totalTasks + metrics.totalRem} done`,
            accent: true,
          },
          {
            label: 'Task Completion',
            value: `${metrics.taskRate}%`,
            sub: `${metrics.completedTasks} done · ${metrics.pendingTasks} open · goal ${metrics.todayCompletedTasks}/${dailyGoal}`,
            accent: false,
          },
          {
            label: 'Deep Focus Time',
            value: formatDuration(metrics.totalFocusMinutes),
            sub:
              metrics.focusSessionCount > 0
                ? `${metrics.focusSessionCount} sessions · avg ${metrics.avgFocusMinutes}m`
                : 'Log blocks in Focus Mode',
            accent: false,
          },
          {
            label: 'Reminder Follow-Through',
            value: `${metrics.remRate}%`,
            sub: `${metrics.completedRem} of ${metrics.totalRem} · ${metrics.missedRem} overdue`,
            accent: false,
          },
        ].map((kpi, idx) => (
          <motion.div
            key={kpi.label}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.2, delay: idx * 0.04 }}
            className="editorial-surface rounded-2xl p-5 min-w-0"
          >
            <p className="text-[11px] uppercase tracking-[0.12em] font-medium text-[#77786F] dark:text-[#A7A9B1]">
              {kpi.label}
            </p>
            <p
              className={`mt-2 font-editorial text-3xl font-medium tabular-nums ${
                kpi.accent
                  ? 'text-[#9B8054] dark:text-[#C6A66B]'
                  : 'text-[#252821] dark:text-[#F5F1E8]'
              }`}
            >
              {kpi.value}
            </p>
            <p className="mt-1.5 text-xs text-[#77786F] dark:text-[#A7A9B1] tabular-nums truncate font-body">
              {kpi.sub}
            </p>
          </motion.div>
        ))}
      </div>

      {/* Productivity Overview Chart + Completed vs Pending Tasks */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-8 min-w-0 editorial-surface rounded-2xl p-5 sm:p-6">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
            <div>
              <h3 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8]">
                {chartMode === 'weekly'
                  ? 'Weekly Productivity Overview'
                  : 'Monthly Productivity Trend (6 Months)'}
              </h3>
              <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] mt-0.5 font-body">
                {chartMode === 'weekly'
                  ? `Completed, active, and overdue items centered on ${todayStr}`
                  : 'Monthly completed vs pending volume across your workspace'}
              </p>
            </div>

            <div className="inline-flex items-center gap-1 p-1 bg-[#ECE8DF] dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] rounded-xl self-start sm:self-auto shrink-0">
              <button
                type="button"
                onClick={() => setChartMode('weekly')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  chartMode === 'weekly'
                    ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] shadow-xs'
                    : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
                }`}
              >
                Weekly
              </button>
              <button
                type="button"
                onClick={() => setChartMode('monthly')}
                className={`px-3 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  chartMode === 'monthly'
                    ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] shadow-xs'
                    : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
                }`}
              >
                Monthly
              </button>
            </div>
          </div>

          <div className="h-64 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              {chartMode === 'weekly' ? (
                <BarChart data={weeklySeries} margin={{ top: 8, right: 4, left: -24, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#77786F" strokeOpacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#A7A9B1' }} interval={0} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#A7A9B1' }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Bar dataKey="completed" name="Completed" fill="#C6A66B" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="pending" name="Active / Pending" fill="#7189A8" radius={[4, 4, 0, 0]} />
                  <Bar dataKey="missed" name="Overdue" fill="#B86B6B" radius={[4, 4, 0, 0]} />
                </BarChart>
              ) : (
                <AreaChart data={monthlySeries} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="edCompletedGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#C6A66B" stopOpacity={0.32} />
                      <stop offset="95%" stopColor="#C6A66B" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="edPendingGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#7189A8" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#7189A8" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="#77786F" strokeOpacity={0.2} />
                  <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#A7A9B1' }} />
                  <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#A7A9B1' }} />
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                  <Area
                    type="monotone"
                    dataKey="completed"
                    name="Completed"
                    stroke="#C6A66B"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#edCompletedGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="pending"
                    name="Pending"
                    stroke="#7189A8"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#edPendingGrad)"
                  />
                </AreaChart>
              )}
            </ResponsiveContainer>
          </div>
        </section>

        {/* Completed vs Pending Tasks Breakdown */}
        <section className="lg:col-span-4 min-w-0 editorial-surface rounded-2xl p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <h3 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8]">
              Task Distribution
            </h3>
            <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] mt-0.5 font-body">
              Completed vs pending within selected range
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
                  <Tooltip contentStyle={TOOLTIP_STYLE} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <div className="py-12 text-center text-xs text-[#77786F] dark:text-[#A7A9B1] font-body">
              No tasks recorded in this window yet.
            </div>
          )}

          <div className="space-y-2.5 pt-3 border-t border-[#E4DED3] dark:border-[#303541] text-xs">
            <div className="flex items-center justify-between">
              <span className="text-[#77786F] dark:text-[#A7A9B1] font-medium">Completed Tasks</span>
              <span className="tabular-nums font-semibold text-[#9B8054] dark:text-[#C6A66B]">
                {metrics.completedTasks} ({metrics.taskRate}%)
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-[#77786F] dark:text-[#A7A9B1] font-medium">Pending Tasks</span>
              <span className="tabular-nums font-semibold text-[#829080] dark:text-[#7189A8]">
                {metrics.pendingTasks} ({metrics.totalTasks > 0 ? 100 - metrics.taskRate : 0}%)
              </span>
            </div>
          </div>
        </section>
      </div>

      {/* Focus Time Analysis + 14-Day Activity Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-5 min-w-0 editorial-surface rounded-2xl p-5 sm:p-6">
          <div className="mb-4">
            <h3 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8]">
              Focus Time Analysis
            </h3>
            <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] mt-0.5 font-body">
              Deep-work minutes logged over the last 7 days
            </p>
          </div>

          <div className="h-44 w-full min-w-0">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={focusSeries} margin={{ top: 6, right: 4, left: -24, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#77786F" strokeOpacity={0.18} />
                <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#A7A9B1' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#A7A9B1' }} />
                <Tooltip contentStyle={TOOLTIP_STYLE} />
                <Bar dataKey="minutes" name="Focus Minutes" fill="#C6A66B" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <div className="mt-4 pt-3.5 border-t border-[#E4DED3] dark:border-[#303541] flex items-center justify-between text-xs">
            <span className="text-[#77786F] dark:text-[#A7A9B1]">
              Sessions in range: <strong className="text-[#252821] dark:text-[#F5F1E8] tabular-nums">{metrics.focusSessionCount}</strong>
            </span>
            <span className="text-[#9B8054] dark:text-[#C6A66B] font-medium tabular-nums">
              Avg {metrics.avgFocusMinutes}m / block
            </span>
          </div>
        </section>

        <section className="lg:col-span-7 min-w-0 editorial-surface rounded-2xl p-5 sm:p-6 flex flex-col justify-between">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 mb-4">
            <div>
              <h3 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8]">
                Daily Activity Rhythm
              </h3>
              <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] mt-0.5 font-body">
                Completed items vs scheduled workload across the past 14 days
              </p>
            </div>
            <span className="text-xs tabular-nums text-[#77786F] dark:text-[#A7A9B1]">
              Ending {todayStr}
            </span>
          </div>

          <div className="grid grid-cols-7 gap-2">
            {dailyActivity.map((day) => {
              const intensity =
                day.total === 0
                  ? 'bg-[#F5F2EC] dark:bg-[#171B24] border-[#E4DED3] dark:border-[#303541] text-[#77786F] dark:text-[#A7A9B1]'
                  : day.completed === day.total
                  ? 'bg-[#9B8054]/20 dark:bg-[#C6A66B]/22 border-[#9B8054]/55 dark:border-[#C6A66B]/55 text-[#252821] dark:text-[#F5F1E8]'
                  : day.completed > 0
                  ? 'bg-[#829080]/18 dark:bg-[#7189A8]/22 border-[#829080]/50 dark:border-[#7189A8]/50 text-[#252821] dark:text-[#F5F1E8]'
                  : 'bg-[#ECE8DF] dark:bg-[#171B24] border-[#E4DED3] dark:border-[#303541] text-[#77786F] dark:text-[#A7A9B1]';

              return (
                <div
                  key={day.dateKey}
                  title={`${day.dateKey}: ${day.completed} completed / ${day.total} total`}
                  className={`rounded-xl border p-2.5 text-center transition-colors ${intensity}`}
                >
                  <p className="text-[10px] font-medium uppercase tracking-wider opacity-75">
                    {day.dayLabel.slice(0, 2)}
                  </p>
                  <p className="mt-0.5 text-xs font-semibold tabular-nums">{day.numLabel}</p>
                  <p className="mt-1 text-[10px] tabular-nums opacity-85">
                    {day.completed}/{day.total}
                  </p>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Category Breakdown */}
      <section className="editorial-surface rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-[#E4DED3] dark:border-[#303541]">
          <h3 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8]">
            Category Breakdown
          </h3>
        </div>

        {/* Mobile Stacked List */}
        <div className="sm:hidden divide-y divide-[#E4DED3] dark:divide-[#303541]">
          {categoryRows.map((row) => (
            <div key={row.category} className="px-5 py-3.5 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-[#252821] dark:text-[#F5F1E8]">
                  {row.category}
                </p>
                <p className="mt-0.5 text-xs text-[#77786F] dark:text-[#A7A9B1] tabular-nums">
                  {row.reminders} reminders · {row.tasks} tasks
                </p>
              </div>
              <div className="text-right shrink-0">
                <p className="text-sm font-semibold tabular-nums text-[#9B8054] dark:text-[#C6A66B]">
                  {row.completionPct}%
                </p>
                <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] tabular-nums">
                  {row.total} total
                </p>
              </div>
            </div>
          ))}
        </div>

        {/* Desktop Table */}
        <div className="hidden sm:block overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E4DED3] dark:border-[#303541] bg-[#ECE8DF]/45 dark:bg-[#171B24]/60 text-[11px] uppercase tracking-[0.12em] font-medium text-[#77786F] dark:text-[#A7A9B1]">
                <th className="py-3 px-6">Category</th>
                <th className="py-3 px-6 text-right">Reminders</th>
                <th className="py-3 px-6 text-right">Tasks</th>
                <th className="py-3 px-6 text-right">Combined</th>
                <th className="py-3 px-6 text-right">Completion</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E4DED3] dark:divide-[#303541] text-sm">
              {categoryRows.map((row) => (
                <tr
                  key={row.category}
                  className="hover:bg-[#F5F2EC]/65 dark:hover:bg-[#171B24]/60 transition-colors"
                >
                  <td className="py-3.5 px-6 font-medium text-[#252821] dark:text-[#F5F1E8]">
                    {row.category}
                  </td>
                  <td className="py-3.5 px-6 text-right tabular-nums text-[#77786F] dark:text-[#A7A9B1]">
                    {row.reminders}
                  </td>
                  <td className="py-3.5 px-6 text-right tabular-nums text-[#77786F] dark:text-[#A7A9B1]">
                    {row.tasks}
                  </td>
                  <td className="py-3.5 px-6 text-right tabular-nums text-[#252821] dark:text-[#F5F1E8] font-medium">
                    {row.total}
                  </td>
                  <td className="py-3.5 px-6 text-right">
                    <div className="inline-flex items-center gap-3 justify-end">
                      <div className="w-20 h-1.5 rounded-full bg-[#ECE8DF] dark:bg-[#171B24] overflow-hidden">
                        <div
                          className="h-full bg-[#9B8054] dark:bg-[#C6A66B] rounded-full"
                          style={{ width: `${row.completionPct}%` }}
                        />
                      </div>
                      <span className="tabular-nums text-xs font-medium text-[#252821] dark:text-[#F5F1E8] w-9 text-right">
                        {row.completionPct}%
                      </span>
                    </div>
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
