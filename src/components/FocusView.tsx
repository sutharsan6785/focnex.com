import { useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  CheckCircle2,
  Clock,
  Pause,
  Play,
  RotateCcw,
  Target,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { loadFocusSessions, saveFocusSession } from '../services/guestStorage';
import { FocusSessionItem, SoundTone, TaskItem } from '../types';
import { playNotificationSound } from '../utils/sound';
import { EditorialImage } from './EditorialImage';

interface FocusViewProps {
  scopeId: string;
  tasks: TaskItem[];
  soundTone: SoundTone;
  onCompleteTask: (task: TaskItem) => Promise<void>;
  onSessionSaved?: () => void;
}

type FocusModeType = 'focus' | 'short_break' | 'long_break';

const MODE_LABELS: Record<FocusModeType, string> = {
  focus: 'Deep Focus',
  short_break: 'Short Break',
  long_break: 'Long Break',
};

export function FocusView({
  scopeId,
  tasks,
  soundTone,
  onCompleteTask,
  onSessionSaved,
}: FocusViewProps) {
  const [focusMinutes, setFocusMinutes] = useState(25);
  const [shortBreakMinutes, setShortBreakMinutes] = useState(5);
  const [longBreakMinutes, setLongBreakMinutes] = useState(15);

  const [mode, setMode] = useState<FocusModeType>('focus');
  const [secondsLeft, setSecondsLeft] = useState(25 * 60);
  const [running, setRunning] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState('');
  const [soundOn, setSoundOn] = useState(true);
  const [sessions, setSessions] = useState<FocusSessionItem[]>(() => loadFocusSessions(scopeId));
  const [completionBanner, setCompletionBanner] = useState('');

  useEffect(() => {
    setSessions(loadFocusSessions(scopeId));
  }, [scopeId]);

  const activeTasks = useMemo(
    () => tasks.filter((t) => t.status !== 'completed'),
    [tasks]
  );

  const selectedTask = useMemo(
    () => activeTasks.find((t) => t.taskId === selectedTaskId) || null,
    [activeTasks, selectedTaskId]
  );

  const totalSecondsForMode = useMemo(() => {
    if (mode === 'focus') return Math.max(1, focusMinutes) * 60;
    if (mode === 'short_break') return Math.max(1, shortBreakMinutes) * 60;
    return Math.max(1, longBreakMinutes) * 60;
  }, [mode, focusMinutes, shortBreakMinutes, longBreakMinutes]);

  const switchMode = (nextMode: FocusModeType) => {
    setRunning(false);
    setMode(nextMode);
    const mins =
      nextMode === 'focus'
        ? focusMinutes
        : nextMode === 'short_break'
        ? shortBreakMinutes
        : longBreakMinutes;
    setSecondsLeft(Math.max(1, mins) * 60);
  };

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          setRunning(false);
          const mins = Math.round(totalSecondsForMode / 60);
          const nextSessions = saveFocusSession(scopeId, {
            mode,
            durationMinutes: mins,
            taskTitle: selectedTask?.title || '',
            completedAt: new Date().toISOString(),
          });
          setSessions(nextSessions);
          onSessionSaved?.();
          setCompletionBanner(
            `${MODE_LABELS[mode]} complete (${mins}m)${
              selectedTask ? ` · ${selectedTask.title}` : ''
            }`
          );
          if (soundOn && soundTone !== 'none') {
            playNotificationSound(soundTone);
          }
          window.setTimeout(() => setCompletionBanner(''), 5000);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [running, mode, scopeId, selectedTask, soundOn, soundTone, totalSecondsForMode, onSessionSaved]);

  const progress = Math.min(
    1,
    Math.max(0, (totalSecondsForMode - secondsLeft) / Math.max(1, totalSecondsForMode))
  );

  const minsDisplay = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const secsDisplay = String(secondsLeft % 60).padStart(2, '0');

  const todayIsoDate = new Date().toISOString().slice(0, 10);
  const todayStats = useMemo(() => {
    const todayFocus = sessions.filter(
      (s) => s.mode === 'focus' && s.completedAt.startsWith(todayIsoDate)
    );
    const totalMinutes = todayFocus.reduce((acc, s) => acc + s.durationMinutes, 0);
    return { count: todayFocus.length, totalMinutes };
  }, [sessions, todayIsoDate]);

  const ringRadius = 112;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const strokeDashoffset = ringCircumference * (1 - progress);

  return (
    <div className="max-w-5xl mx-auto w-full space-y-6">
      {/* Editorial Sanctuary Hero Banner */}
      <section className="relative h-44 sm:h-52 rounded-2xl overflow-hidden border border-[#E4DED3] dark:border-[#303541]">
        <EditorialImage
          imageKey="focusSanctuary"
          className="w-full h-full"
          priority
        />
        <div className="absolute inset-0 bg-gradient-to-t from-[#10131A]/85 via-[#10131A]/40 to-[#10131A]/15" />
        <div className="absolute inset-0 p-6 sm:p-8 flex flex-col justify-end">
          <p className="text-[11px] uppercase tracking-[0.18em] text-[#C6A66B] font-medium">
            Deep Work Sanctuary
          </p>
          <div className="mt-1 flex flex-col sm:flex-row sm:items-end justify-between gap-2">
            <div>
              <h2 className="font-editorial text-2xl sm:text-3xl font-medium text-[#F5F1E8] tracking-tight">
                Uninterrupted Focus
              </h2>
              <p className="mt-1 text-xs sm:text-sm text-[#F5F1E8]/80 font-body">
                Protect a quiet block of time for your most meaningful task.
              </p>
            </div>
            <p className="text-xs text-[#F5F1E8]/85 tabular-nums">
              Today: {todayStats.count} {todayStats.count === 1 ? 'session' : 'sessions'} ·{' '}
              {todayStats.totalMinutes} min
            </p>
          </div>
        </div>
      </section>

      {completionBanner && (
        <motion.div
          initial={{ opacity: 0, y: -8 }}
          animate={{ opacity: 1, y: 0 }}
          className="px-4 py-3 text-xs font-medium text-[#252821] dark:text-[#F5F1E8] bg-[#829080]/18 dark:bg-[#C6A66B]/15 border border-[#829080]/40 dark:border-[#C6A66B]/40 rounded-xl flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 text-[#829080] dark:text-[#C6A66B]" />
          <span>{completionBanner}</span>
        </motion.div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Main Focus Timer Surface */}
        <section className="lg:col-span-7 editorial-surface rounded-2xl p-6 sm:p-8 flex flex-col items-center">
          {/* Mode Selector */}
          <div className="w-full max-w-sm grid grid-cols-3 gap-1 p-1 bg-[#ECE8DF] dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] rounded-xl">
            {(['focus', 'short_break', 'long_break'] as FocusModeType[]).map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => switchMode(m)}
                className={`min-h-[38px] px-2 py-1.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                  mode === m
                    ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] shadow-xs border border-[#E4DED3]/80 dark:border-[#303541]'
                    : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
                }`}
              >
                {MODE_LABELS[m]}
              </button>
            ))}
          </div>

          {/* Brushed Gold Circular Progress Timer */}
          <div className="relative my-8 flex items-center justify-center">
            <svg
              className="w-60 h-60 sm:w-64 sm:h-64 -rotate-90"
              viewBox="0 0 256 256"
              aria-hidden="true"
            >
              <circle
                cx="128"
                cy="128"
                r={ringRadius}
                stroke="currentColor"
                strokeWidth="5"
                fill="none"
                className="text-[#E4DED3] dark:text-[#303541]"
              />
              <circle
                cx="128"
                cy="128"
                r={ringRadius}
                stroke="url(#editorial-gold-ring)"
                strokeWidth="5"
                strokeLinecap="round"
                fill="none"
                strokeDasharray={ringCircumference}
                strokeDashoffset={strokeDashoffset}
                style={{ transition: 'stroke-dashoffset 0.35s ease' }}
              />
              <defs>
                <linearGradient id="editorial-gold-ring" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#9B8054" />
                  <stop offset="100%" stopColor="#C6A66B" />
                </linearGradient>
              </defs>
            </svg>

            <div className="absolute inset-0 flex flex-col items-center justify-center text-center px-6">
              <span className="text-[11px] uppercase tracking-[0.14em] font-medium text-[#9B8054] dark:text-[#C6A66B]">
                {MODE_LABELS[mode]}
              </span>
              <span className="mt-1.5 text-5xl sm:text-6xl font-semibold tabular-nums tracking-tight text-[#252821] dark:text-[#F5F1E8]">
                {minsDisplay}:{secsDisplay}
              </span>
              {selectedTask && (
                <span className="mt-2.5 text-xs text-[#77786F] dark:text-[#A7A9B1] truncate max-w-[180px] font-body">
                  {selectedTask.title}
                </span>
              )}
            </div>
          </div>

          {/* Primary Controls */}
          <div className="flex items-center justify-center gap-3 w-full">
            <button
              type="button"
              onClick={() => {
                setRunning(false);
                setSecondsLeft(totalSecondsForMode);
              }}
              aria-label="Reset timer"
              title="Reset timer"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center btn-editorial-secondary rounded-xl"
            >
              <RotateCcw className="w-4 h-4" />
            </button>

            <motion.button
              whileTap={{ scale: 0.97 }}
              type="button"
              onClick={() => {
                if (secondsLeft === 0) setSecondsLeft(totalSecondsForMode);
                setRunning((v) => !v);
              }}
              className="min-h-[48px] px-8 inline-flex items-center justify-center gap-2 text-sm font-semibold btn-editorial-primary rounded-xl whitespace-nowrap"
            >
              {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              {running
                ? 'Pause Session'
                : secondsLeft === totalSecondsForMode
                ? 'Begin Focus'
                : 'Resume'}
            </motion.button>

            <button
              type="button"
              onClick={() => setSoundOn((v) => !v)}
              aria-label={soundOn ? 'Mute completion chime' : 'Enable completion chime'}
              title={soundOn ? 'Sound enabled' : 'Sound muted'}
              className="min-h-[44px] min-w-[44px] flex items-center justify-center btn-editorial-secondary rounded-xl"
            >
              {soundOn ? <Volume2 className="w-4 h-4" /> : <VolumeX className="w-4 h-4" />}
            </button>
          </div>

          {/* Custom Interval Settings */}
          <div className="mt-8 pt-6 border-t border-[#E4DED3] dark:border-[#303541] w-full grid grid-cols-3 gap-3">
            <div className="min-w-0">
              <label
                htmlFor="focus-dur"
                className="block text-xs text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
              >
                Focus (min)
              </label>
              <input
                id="focus-dur"
                type="number"
                min={1}
                max={120}
                value={focusMinutes}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(120, Number(e.target.value) || 25));
                  setFocusMinutes(val);
                  if (mode === 'focus' && !running) setSecondsLeft(val * 60);
                }}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm tabular-nums bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="short-dur"
                className="block text-xs text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
              >
                Short (min)
              </label>
              <input
                id="short-dur"
                type="number"
                min={1}
                max={30}
                value={shortBreakMinutes}
                onChange={(e) => {
                  const val = Math.max(1, Math.min(30, Number(e.target.value) || 5));
                  setShortBreakMinutes(val);
                  if (mode === 'short_break' && !running) setSecondsLeft(val * 60);
                }}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm tabular-nums bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
              />
            </div>

            <div className="min-w-0">
              <label
                htmlFor="long-dur"
                className="block text-xs text-[#77786F] dark:text-[#A7A9B1] mb-1.5"
              >
                Long (min)
              </label>
              <input
                id="long-dur"
                type="number"
                min={5}
                max={60}
                value={longBreakMinutes}
                onChange={(e) => {
                  const val = Math.max(5, Math.min(60, Number(e.target.value) || 15));
                  setLongBreakMinutes(val);
                  if (mode === 'long_break' && !running) setSecondsLeft(val * 60);
                }}
                className="w-full min-h-[40px] px-3 py-1.5 text-sm tabular-nums bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
              />
            </div>
          </div>
        </section>

        {/* Right Column: Progress Ledger, Task Pairing & History */}
        <div className="lg:col-span-5 space-y-5">
          {/* Today's Focus Progress */}
          <section className="editorial-surface rounded-2xl p-5 sm:p-6">
            <div className="flex items-center gap-2 text-xs uppercase tracking-[0.14em] font-medium text-[#9B8054] dark:text-[#C6A66B]">
              <Target className="w-3.5 h-3.5" />
              Today&apos;s Focus Ledger
            </div>
            <div className="mt-4 grid grid-cols-2 divide-x divide-[#E4DED3] dark:divide-[#303541]">
              <div className="pr-4">
                <p className="text-xs text-[#77786F] dark:text-[#A7A9B1]">Blocks Completed</p>
                <p className="mt-1 font-editorial text-3xl font-medium tabular-nums text-[#252821] dark:text-[#F5F1E8]">
                  {todayStats.count}
                </p>
              </div>
              <div className="pl-4">
                <p className="text-xs text-[#77786F] dark:text-[#A7A9B1]">Deep Work Time</p>
                <p className="mt-1 font-editorial text-3xl font-medium tabular-nums text-[#9B8054] dark:text-[#C6A66B]">
                  {todayStats.totalMinutes}m
                </p>
              </div>
            </div>
          </section>

          {/* Task Pairing */}
          <section className="editorial-surface rounded-2xl p-5 sm:p-6 space-y-3">
            <label
              htmlFor="focus-task-select"
              className="block text-sm font-semibold text-[#252821] dark:text-[#F5F1E8]"
            >
              Active Focus Task
            </label>
            <select
              id="focus-task-select"
              value={selectedTaskId}
              onChange={(e) => setSelectedTaskId(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 text-sm bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
            >
              <option value="">Open focus session (no linked task)</option>
              {activeTasks.map((t) => (
                <option key={t.taskId} value={t.taskId}>
                  {t.title} ({t.priority})
                </option>
              ))}
            </select>

            {selectedTask && (
              <div className="pt-2 flex items-center justify-between gap-3 border-t border-[#E4DED3] dark:border-[#303541]">
                <span className="text-xs text-[#77786F] dark:text-[#A7A9B1] truncate tabular-nums">
                  {selectedTask.category} · Due {selectedTask.dueDate}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    void onCompleteTask(selectedTask);
                    setSelectedTaskId('');
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#252821] dark:text-[#F5F1E8] bg-[#829080]/20 dark:bg-[#C6A66B]/18 hover:bg-[#829080]/30 dark:hover:bg-[#C6A66B]/28 rounded-lg transition-colors whitespace-nowrap shrink-0"
                >
                  <CheckCircle2 className="w-3.5 h-3.5 text-[#829080] dark:text-[#C6A66B]" />
                  Mark Done
                </button>
              </div>
            )}
          </section>

          {/* Session History */}
          <section className="editorial-surface rounded-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E4DED3] dark:border-[#303541] flex items-center justify-between">
              <span className="text-sm font-semibold text-[#252821] dark:text-[#F5F1E8] inline-flex items-center gap-2">
                <Clock className="w-4 h-4 text-[#9B8054] dark:text-[#C6A66B]" />
                Session Log
              </span>
              <span className="text-xs tabular-nums text-[#77786F] dark:text-[#A7A9B1]">
                {sessions.length} total
              </span>
            </div>

            {sessions.length === 0 ? (
              <div className="p-5 text-xs text-[#77786F] dark:text-[#A7A9B1] font-body leading-relaxed">
                Complete a focus block to record your deep-work history here. Completed sessions
                automatically update your Dashboard and Analytics.
              </div>
            ) : (
              <ul className="divide-y divide-[#E4DED3] dark:divide-[#303541] max-h-64 overflow-y-auto">
                {sessions.slice(0, 8).map((s) => (
                  <li key={s.sessionId} className="px-5 py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#252821] dark:text-[#F5F1E8] truncate">
                        {s.taskTitle || MODE_LABELS[s.mode]}
                      </p>
                      <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] tabular-nums mt-0.5">
                        {MODE_LABELS[s.mode]} ·{' '}
                        {new Date(s.completedAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                    <span className="text-xs tabular-nums font-semibold text-[#9B8054] dark:text-[#C6A66B] shrink-0">
                      {s.durationMinutes}m
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
