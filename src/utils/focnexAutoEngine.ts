import {
  AiProposedAction,
  BrowserPermissionState,
  CATEGORIES,
  Category,
  FocusModeType,
  FocusTimerControls,
  FocusTimerSnapshot,
  NavSection,
  ReminderFormInput,
  ReminderItem,
  RepeatType,
  TaskFormInput,
  TaskItem,
  TaskPriority,
} from '../types';
import {
  computeNextRecurringDate,
  formatDisplayTime,
  getTodayInTimezone,
} from './datetime';

// -----------------------------------------------------------------------------
// 1. Real Connectivity & Gemini Reachability Probe (Never trusts navigator.onLine alone)
// -----------------------------------------------------------------------------

export interface HealthCheckResult {
  reachable: boolean;
  aiConfigured: boolean;
  geminiReachable: boolean;
  reason?: string;
}

export async function checkFocnexServerHealth(timeoutMs = 4500): Promise<HealthCheckResult> {
  if (typeof navigator !== 'undefined' && navigator.onLine === false) {
    return {
      reachable: false,
      aiConfigured: false,
      geminiReachable: false,
      reason: 'Browser reports no network connection.',
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const resp = await fetch(`/api/ai/health?t=${Date.now()}`, {
      method: 'GET',
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!resp.ok) {
      return {
        reachable: false,
        aiConfigured: false,
        geminiReachable: false,
        reason: `Health check returned HTTP ${resp.status}.`,
      };
    }
    const data = (await resp.json()) as {
      ok?: boolean;
      aiConfigured?: boolean;
      geminiReachable?: boolean;
    };
    const aiConfigured = Boolean(data?.aiConfigured);
    const geminiReachable = data?.geminiReachable !== false && aiConfigured;
    return {
      reachable: Boolean(data?.ok),
      aiConfigured,
      geminiReachable,
      reason: !aiConfigured
        ? 'Gemini API key is not configured on the server.'
        : !geminiReachable
        ? 'Gemini API is temporarily unreachable.'
        : undefined,
    };
  } catch (err) {
    const isAbort = err instanceof DOMException && err.name === 'AbortError';
    return {
      reachable: false,
      aiConfigured: false,
      geminiReachable: false,
      reason: isAbort ? 'Connection timed out.' : 'Unable to reach Focnex server.',
    };
  } finally {
    window.clearTimeout(timer);
  }
}

// -----------------------------------------------------------------------------
// 2. Natural Voice Engine (Warm Voice Ranking, Sentence Pacing, Speed & Interrupt)
// -----------------------------------------------------------------------------

export interface VoiceLanguageOption {
  code: string;
  label: string;
}

export const SUPPORTED_VOICE_LANGUAGES: VoiceLanguageOption[] = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'ta-IN', label: 'Tamil (India)' },
  { code: 'hi-IN', label: 'Hindi (India)' },
  { code: 'es-ES', label: 'Spanish' },
  { code: 'fr-FR', label: 'French' },
  { code: 'de-DE', label: 'German' },
  { code: 'pt-BR', label: 'Portuguese (Brazil)' },
  { code: 'ja-JP', label: 'Japanese' },
  { code: 'zh-CN', label: 'Chinese (Mandarin)' },
  { code: 'ar-SA', label: 'Arabic' },
];

export const SPEECH_RATE_OPTIONS: Array<{ value: number; label: string }> = [
  { value: 0.85, label: '0.85x' },
  { value: 1.0, label: '1.0x' },
  { value: 1.15, label: '1.15x' },
  { value: 1.3, label: '1.3x' },
];

let activeSpeechGeneration = 0;
let activePauseTimer: number | null = null;

export function isSpeechRecognitionSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window)
  );
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window;
}

export function getDefaultVoiceLanguage(): string {
  if (typeof navigator === 'undefined') return 'en-US';
  const navLang = (navigator.language || 'en-US').trim();
  const exact = SUPPORTED_VOICE_LANGUAGES.find(
    (l) => l.code.toLowerCase() === navLang.toLowerCase()
  );
  if (exact) return exact.code;
  const prefix = navLang.split('-')[0]?.toLowerCase();
  const byPrefix = SUPPORTED_VOICE_LANGUAGES.find((l) =>
    l.code.toLowerCase().startsWith(`${prefix}-`)
  );
  return byPrefix?.code || 'en-US';
}

export function stripMarkdownForSpeech(raw: string): string {
  return raw
    // Replace fenced code blocks gracefully instead of reading raw code punctuation
    .replace(/```[\s\S]*?```/g, ' I have shared a code example on screen. ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, 'a link on screen')
    .replace(/^#{1,6}\s+/gm, '')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/__([^_]+)__/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/_([^_]+)_/g, '$1')
    .replace(/^\s*[-•*]\s+/gm, '')
    .replace(/^\s*\d+\.\s+/gm, '')
    .replace(/→|->/g, ' to ')
    .replace(/[·|]/g, ', ')
    .replace(/[—–]/g, ', ')
    .replace(/["“”]/g, '')
    .replace(/\n{2,}/g, '. ')
    .replace(/\n/g, '. ')
    .replace(/:\s*\./g, '.')
    .replace(/\.(\s*\.)+/g, '.')
    .replace(/\.\s*,/g, '.')
    .replace(/\s+/g, ' ')
    .trim();
}

function splitIntoNaturalSentences(text: string): string[] {
  const rawParts = text
    .split(/(?<=[.!?])\s+/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (rawParts.length <= 1) return rawParts;

  // Group very short fragments together so speech flows smoothly without choppy pauses
  const chunks: string[] = [];
  let buffer = '';
  for (const part of rawParts) {
    if (!buffer) {
      buffer = part;
    } else if (buffer.length + part.length < 110) {
      buffer = `${buffer} ${part}`;
    } else {
      chunks.push(buffer);
      buffer = part;
    }
  }
  if (buffer) chunks.push(buffer);
  return chunks.slice(0, 18);
}

function selectWarmNaturalVoice(voices: SpeechSynthesisVoice[], lang: string): SpeechSynthesisVoice | null {
  if (voices.length === 0) return null;
  const targetLower = (lang || 'en-US').toLowerCase();
  const prefix = targetLower.split('-')[0];

  const matching = voices.filter(
    (v) => v.lang.toLowerCase() === targetLower || v.lang.toLowerCase().startsWith(`${prefix}-`) || v.lang.toLowerCase() === prefix
  );
  if (matching.length === 0) return null;

  const preferredPatterns = [
    /natural/i,
    /neural/i,
    /online/i,
    /samantha/i,
    /aria/i,
    /jenny/i,
    /ava/i,
    /moira/i,
    /daniel/i,
    /google/i,
    /enhanced/i,
    /premium/i,
  ];

  let bestVoice = matching[0];
  let bestScore = -1;

  for (const voice of matching) {
    let score = 0;
    if (voice.lang.toLowerCase() === targetLower) score += 20;
    if (voice.default) score += 4;
    for (let i = 0; i < preferredPatterns.length; i++) {
      if (preferredPatterns[i].test(voice.name)) {
        score += 30 - i;
        break;
      }
    }
    // Avoid obviously robotic novelty voices when better ones exist
    if (/espeak|zarvox|trinoids|whisper|bubbles|boing/i.test(voice.name)) {
      score -= 40;
    }
    if (score > bestScore) {
      bestScore = score;
      bestVoice = voice;
    }
  }

  return bestVoice;
}

export function stopBrowserSpeech(): void {
  activeSpeechGeneration += 1;
  if (activePauseTimer !== null && typeof window !== 'undefined') {
    window.clearTimeout(activePauseTimer);
    activePauseTimer = null;
  }
  if (!isSpeechSynthesisSupported()) return;
  try {
    window.speechSynthesis.cancel();
  } catch {
    // Ignore browser speech synthesis cancellation errors
  }
}

export function speakWithBrowserTts(
  rawText: string,
  lang: string,
  callbacks?: {
    rate?: number;
    onStart?: () => void;
    onEnd?: () => void;
    onError?: (reason: string) => void;
  }
): boolean {
  if (!isSpeechSynthesisSupported()) {
    callbacks?.onError?.('Text-to-speech is not supported in this browser.');
    return false;
  }

  const clean = stripMarkdownForSpeech(rawText);
  if (!clean) {
    callbacks?.onEnd?.();
    return false;
  }

  const sentences = splitIntoNaturalSentences(clean.slice(0, 1800));
  if (sentences.length === 0) {
    callbacks?.onEnd?.();
    return false;
  }

  // Interrupt any ongoing speech before starting the new utterance sequence
  stopBrowserSpeech();
  const generation = activeSpeechGeneration;
  const clampedRate = Math.max(0.75, Math.min(1.5, Number(callbacks?.rate) || 1.0));
  const voices = window.speechSynthesis.getVoices();
  const chosenVoice = selectWarmNaturalVoice(voices, lang);

  let started = false;

  const speakIndex = (idx: number) => {
    if (generation !== activeSpeechGeneration) return;
    if (idx >= sentences.length) {
      callbacks?.onEnd?.();
      return;
    }

    try {
      const utterance = new SpeechSynthesisUtterance(sentences[idx]);
      utterance.lang = lang || 'en-US';
      utterance.rate = clampedRate;
      utterance.pitch = 1.0;
      if (chosenVoice) utterance.voice = chosenVoice;

      utterance.onstart = () => {
        if (generation !== activeSpeechGeneration) return;
        if (!started) {
          started = true;
          callbacks?.onStart?.();
        }
      };

      utterance.onend = () => {
        if (generation !== activeSpeechGeneration) return;
        if (idx + 1 >= sentences.length) {
          callbacks?.onEnd?.();
        } else {
          // Subtle natural conversational pause between sentences
          activePauseTimer = window.setTimeout(() => {
            activePauseTimer = null;
            speakIndex(idx + 1);
          }, 135);
        }
      };

      utterance.onerror = (ev) => {
        if (generation !== activeSpeechGeneration) return;
        if (ev.error === 'interrupted' || ev.error === 'canceled') {
          callbacks?.onEnd?.();
          return;
        }
        callbacks?.onError?.(`Unable to play voice audio (${ev.error || 'unknown error'}).`);
        callbacks?.onEnd?.();
      };

      window.speechSynthesis.speak(utterance);
    } catch {
      if (generation !== activeSpeechGeneration) return;
      callbacks?.onError?.('Unable to start browser voice playback.');
      callbacks?.onEnd?.();
    }
  };

  speakIndex(0);
  return true;
}

// -----------------------------------------------------------------------------
// 3. Offline Local Command Engine (Natural Local Execution — Zero API Calls)
// -----------------------------------------------------------------------------

export interface OfflineExecutionContext {
  userName: string;
  dailyGoal?: number;
  timezone: string;
  tasks: TaskItem[];
  reminders: ReminderItem[];
  focusNote: string;
  userMemory?: string[];
  timerState: FocusTimerSnapshot;
  timerControls: FocusTimerControls;
  browserPermission: BrowserPermissionState;
  onCreateTask: (input: TaskFormInput) => Promise<string | void>;
  onUpdateTask: (taskId: string, updates: Partial<TaskFormInput>) => Promise<void>;
  onCompleteTask: (task: TaskItem) => Promise<void>;
  onCreateReminder: (input: ReminderFormInput) => Promise<void>;
  onCompleteReminder: (reminder: ReminderItem) => Promise<void>;
  onSnoozeReminder: (reminder: ReminderItem, minutes: number) => Promise<void>;
  onUpdateFocusNote: (nextNote: string) => Promise<void>;
  onSaveMemory?: (preference: string) => void;
  onNavigate: (section: NavSection) => void;
}

export interface OfflineCommandResult {
  handled: boolean;
  reply: string;
  actionSummary: string;
  proposedActions?: AiProposedAction[];
}

const MODE_DISPLAY: Record<FocusModeType, string> = {
  focus: 'Deep Focus',
  short_break: 'Short Break',
  long_break: 'Long Break',
};

const SECTION_META: Array<{ section: NavSection; label: string; aliases: string[] }> = [
  { section: 'dashboard', label: 'Dashboard', aliases: ['dashboard', 'home', 'overview', 'main page'] },
  { section: 'tasks', label: 'My Tasks', aliases: ['my tasks', 'tasks', 'task list', 'to-do', 'todo', 'todos'] },
  { section: 'calendar', label: 'Calendar', aliases: ['calendar', 'schedule', 'planner'] },
  { section: 'reminders', label: 'Reminders', aliases: ['reminders', 'reminder', 'alerts'] },
  { section: 'focus', label: 'Focus Mode', aliases: ['focus mode', 'focus', 'pomodoro', 'timer page', 'focus timer'] },
  { section: 'analytics', label: 'Analytics', aliases: ['analytics', 'stats', 'statistics', 'insights', 'reports'] },
  { section: 'profile', label: 'Profile', aliases: ['profile', 'account', 'my notes', 'bio'] },
  { section: 'settings', label: 'Settings', aliases: ['settings', 'preferences', 'config'] },
];

function extractDateFromText(
  text: string,
  today: string
): { date: string; cleaned: string } {
  const isoMatch = text.match(/\b(\d{4}-\d{2}-\d{2})\b/);
  if (isoMatch) {
    return {
      date: isoMatch[1],
      cleaned: text.replace(isoMatch[0], ' ').trim(),
    };
  }

  if (/\bnext week\b/i.test(text)) {
    return {
      date: computeNextRecurringDate(today, 'Weekly'),
      cleaned: text.replace(/\bnext week\b/i, ' ').trim(),
    };
  }

  if (/\b(tomorrow|tmrw|tomorow)\b/i.test(text)) {
    return {
      date: computeNextRecurringDate(today, 'Daily'),
      cleaned: text.replace(/\b(tomorrow|tmrw|tomorow)\b/i, ' ').trim(),
    };
  }

  if (/\btoday\b/i.test(text)) {
    return {
      date: today,
      cleaned: text.replace(/\btoday\b/i, ' ').trim(),
    };
  }

  return { date: today, cleaned: text };
}

function extractTimeFromText(text: string): { time: string; cleaned: string } {
  const ampmMatch = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i);
  if (ampmMatch) {
    let hour = Number(ampmMatch[1]);
    const minute = Number(ampmMatch[2] || '0');
    const period = ampmMatch[3].toLowerCase();
    if (hour >= 1 && hour <= 12 && minute >= 0 && minute <= 59) {
      if (period === 'pm' && hour < 12) hour += 12;
      if (period === 'am' && hour === 12) hour = 0;
      const formatted = `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
      return {
        time: formatted,
        cleaned: text.replace(ampmMatch[0], ' ').trim(),
      };
    }
  }

  const h24Match = text.match(/\b(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)\b/i);
  if (h24Match) {
    const formatted = `${String(Number(h24Match[1])).padStart(2, '0')}:${h24Match[2]}`;
    return {
      time: formatted,
      cleaned: text.replace(h24Match[0], ' ').trim(),
    };
  }

  return { time: '', cleaned: text };
}

function extractPriorityFromText(text: string): { priority?: TaskPriority; cleaned: string } {
  const m = text.match(/\b(high|medium|low)\s*(?:priority)?\b/i);
  if (!m) return { cleaned: text };
  const p = m[1].toLowerCase() as TaskPriority;
  return {
    priority: p,
    cleaned: text.replace(m[0], ' ').trim(),
  };
}

function extractCategoryFromText(text: string): { category?: Category; cleaned: string } {
  for (const cat of CATEGORIES) {
    const rx = new RegExp(`\\b(?:in\\s+|category\\s+)?${cat}\\b`, 'i');
    if (rx.test(text)) {
      return { category: cat, cleaned: text.replace(rx, ' ').trim() };
    }
  }
  return { cleaned: text };
}

function extractRepeatFromText(text: string): { repeatType: RepeatType; cleaned: string } {
  if (/\b(daily|every\s+day)\b/i.test(text)) {
    return { repeatType: 'Daily', cleaned: text.replace(/\b(daily|every\s+day)\b/i, ' ').trim() };
  }
  if (/\b(weekly|every\s+week)\b/i.test(text)) {
    return { repeatType: 'Weekly', cleaned: text.replace(/\b(weekly|every\s+week)\b/i, ' ').trim() };
  }
  if (/\b(monthly|every\s+month)\b/i.test(text)) {
    return {
      repeatType: 'Monthly',
      cleaned: text.replace(/\b(monthly|every\s+month)\b/i, ' ').trim(),
    };
  }
  return { repeatType: 'Never', cleaned: text };
}

function cleanPhrase(str: string): string {
  return str
    .replace(/\s+/g, ' ')
    .replace(/^[\s,:;\-–"']+|[\s,:;\-–"'.!?]+$/g, '')
    .trim();
}

function findBestTaskMatch(query: string, tasks: TaskItem[], preferPending = false): TaskItem | null {
  const q = cleanPhrase(query).toLowerCase();
  if (!q) return null;

  const pool = preferPending ? tasks.filter((t) => t.status !== 'completed') : tasks;
  const searchList = pool.length > 0 ? pool : tasks;

  const exact = searchList.find((t) => t.title.toLowerCase() === q);
  if (exact) return exact;

  const includes = searchList.find(
    (t) => t.title.toLowerCase().includes(q) || q.includes(t.title.toLowerCase())
  );
  if (includes) return includes;

  const tokens = q.split(/\s+/).filter((w) => w.length > 2);
  if (tokens.length === 0) return null;

  let best: TaskItem | null = null;
  let bestScore = 0;
  for (const task of searchList) {
    const hay = `${task.title} ${task.category} ${task.description}`.toLowerCase();
    const score = tokens.reduce((acc, tok) => acc + (hay.includes(tok) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = task;
    }
  }
  return bestScore > 0 ? best : null;
}

function findBestReminderMatch(query: string, reminders: ReminderItem[]): ReminderItem | null {
  const q = cleanPhrase(query).toLowerCase();
  if (!q) return null;

  const active = reminders.filter((r) => r.status !== 'completed');
  const pool = active.length > 0 ? active : reminders;

  const exact = pool.find((r) => r.title.toLowerCase() === q);
  if (exact) return exact;

  const partial = pool.find(
    (r) => r.title.toLowerCase().includes(q) || q.includes(r.title.toLowerCase())
  );
  if (partial) return partial;

  const tokens = q.split(/\s+/).filter((w) => w.length > 2);
  let best: ReminderItem | null = null;
  let bestScore = 0;
  for (const rem of pool) {
    const hay = `${rem.title} ${rem.category}`.toLowerCase();
    const score = tokens.reduce((acc, tok) => acc + (hay.includes(tok) ? 1 : 0), 0);
    if (score > bestScore) {
      bestScore = score;
      best = rem;
    }
  }
  return bestScore > 0 ? best : null;
}

function formatTimerRemaining(seconds: number): string {
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  if (mins === 0) return `${secs} seconds`;
  if (secs === 0) return `${mins} ${mins === 1 ? 'minute' : 'minutes'}`;
  return `${mins}m ${String(secs).padStart(2, '0')}s`;
}

export async function executeOfflineCommand(
  rawInput: string,
  ctx: OfflineExecutionContext
): Promise<OfflineCommandResult> {
  const input = rawInput.trim();
  const lower = input.toLowerCase();
  const today = getTodayInTimezone(ctx.timezone);
  const firstName = ctx.userName.trim().split(/\s+/)[0] || 'there';

  // ---------------------------------------------------------------------------
  // 0. Casual Greetings & Quick Conversational Checks
  // ---------------------------------------------------------------------------
  if (/^(hi|hey|hello|yo|good morning|good afternoon|good evening|sup)[\s!.,?]*$/i.test(input)) {
    const pendingCount = ctx.tasks.filter((t) => t.status !== 'completed').length;
    return {
      handled: true,
      actionSummary: 'Offline Mode · Local greeting',
      reply: `Hey ${firstName}! I'm in Offline Local Mode right now, so I'm running locally on your device. You have ${pendingCount} active ${
        pendingCount === 1 ? 'task' : 'tasks'
      } — want to check them or start a focus timer?`,
    };
  }

  // ---------------------------------------------------------------------------
  // 0b. Local Preference Memory ("remember that ...")
  // ---------------------------------------------------------------------------
  const rememberMatch = input.match(/^(?:please\s+)?remember\s+(?:that\s+)?(.+)$/i);
  if (rememberMatch && ctx.onSaveMemory) {
    const pref = cleanPhrase(rememberMatch[1]).slice(0, 160);
    if (pref) {
      ctx.onSaveMemory(pref);
      return {
        handled: true,
        actionSummary: 'Offline Mode · Saved local preference',
        reply: `Got it, I'll remember that: "${pref}".`,
      };
    }
  }

  // ---------------------------------------------------------------------------
  // A. Help / Offline Capabilities Inquiry
  // ---------------------------------------------------------------------------
  if (
    /^(help|offline help|commands|what can you do|what can you do offline|list commands)\??$/i.test(
      input
    ) ||
    /\bwhat\s+(?:commands|can you do)\b.*\boffline\b/i.test(input)
  ) {
    return {
      handled: true,
      actionSummary: 'Offline Mode · Local capabilities',
      reply: [
        `I'm running locally in Offline Mode right now. Here's what I can take care of without internet:`,
        `- Tasks: add, edit, complete, delete, or read your tasks (like "Add task Study algorithms tomorrow at 3pm").`,
        `- Focus Timer: start, pause, reset, or check your timer (like "Start a 25 minute focus timer").`,
        `- Reminders & Productivity: schedule, snooze, complete, or read reminders, or summarize your productivity today.`,
        `- Notes & Navigation: save or read your focus notes, or open any page like Calendar or Analytics.`,
        `Once your connection is back, I'll reconnect to Gemini automatically.`,
      ].join('\n'),
    };
  }

  // ---------------------------------------------------------------------------
  // A2. Local Productivity Summary (Offline Analytics Readout)
  // ---------------------------------------------------------------------------
  if (
    /\b(summarize|check|how\s+am\s+i\s+doing|show|my)\b.*\b(productivity|progress|today'?s?\s+stats|overview)\b/i.test(
      lower
    )
  ) {
    const total = ctx.tasks.length;
    const completed = ctx.tasks.filter((t) => t.status === 'completed').length;
    const pending = total - completed;
    const overdue = ctx.tasks.filter((t) => t.status !== 'completed' && t.dueDate < today).length;
    const dueToday = ctx.tasks.filter((t) => t.status !== 'completed' && t.dueDate === today).length;
    const rate = total > 0 ? Math.round((completed / total) * 100) : 0;
    const goal = ctx.dailyGoal || 5;

    return {
      handled: true,
      actionSummary: 'Offline Mode · Local productivity summary',
      reply: `You've finished ${completed} of ${total} tasks (${rate}%), with ${pending} still open${
        dueToday > 0 ? ` and ${dueToday} due today` : ''
      }${overdue > 0 ? `. You also have ${overdue} overdue` : ''}. Your daily goal is ${goal} tasks.`,
    };
  }

  // ---------------------------------------------------------------------------
  // B. Page Navigation Commands
  // ---------------------------------------------------------------------------
  const navMatch = input.match(
    /^(?:please\s+)?(?:open|go\s+to|navigate\s+to|switch\s+to|show\s+me|take\s+me\s+to)\s+(?:the\s+)?(.+?)(?:\s+page|\s+view|\s+tab)?[.!?]?$/i
  );
  if (navMatch) {
    const targetPhrase = cleanPhrase(navMatch[1]).toLowerCase();
    for (const entry of SECTION_META) {
      if (entry.aliases.some((alias) => targetPhrase === alias)) {
        ctx.onNavigate(entry.section);
        return {
          handled: true,
          actionSummary: `Offline Mode · Opened ${entry.label}`,
          reply: `Opened ${entry.label} for you.`,
        };
      }
    }
  }

  // ---------------------------------------------------------------------------
  // C. Focus Timer Controls (Start / Stop / Pause / Reset / Status — typo tolerant)
  // ---------------------------------------------------------------------------
  if (
    /\b(timer|timr|pomodoro|focus\s+session|focus\s+timer|short\s+break|long\s+break|countdown)\b/i.test(
      lower
    )
  ) {
    if (/\b(status|how\s+much|time\s+left|remaining|check)\b/i.test(lower)) {
      const { mode, running, secondsLeft } = ctx.timerState;
      const stateWord = running ? 'running' : 'paused';
      return {
        handled: true,
        actionSummary: `Offline Mode · Timer status (${MODE_DISPLAY[mode]})`,
        reply: `Your ${MODE_DISPLAY[mode]} timer is ${stateWord} with ${formatTimerRemaining(
          secondsLeft
        )} left.`,
      };
    }

    if (/\b(reset|restart|clear)\b/i.test(lower)) {
      const minsMatch = lower.match(/(\d{1,3})\s*(?:min|mins|minute|minutes|m)\b/);
      const mins = minsMatch ? Math.max(1, Math.min(120, Number(minsMatch[1]))) : undefined;
      ctx.timerControls.resetTimer(mins);
      return {
        handled: true,
        actionSummary: 'Offline Mode · Focus timer reset',
        reply: mins
          ? `Reset your focus timer to ${mins} minutes.`
          : `Reset your ${MODE_DISPLAY[ctx.timerState.mode]} timer back to the start.`,
      };
    }

    if (/\b(stop|pause|halt|end|freeze)\b/i.test(lower)) {
      ctx.timerControls.pauseTimer();
      return {
        handled: true,
        actionSummary: 'Offline Mode · Focus timer paused',
        reply: `Paused your ${MODE_DISPLAY[ctx.timerState.mode]} timer with ${formatTimerRemaining(
          ctx.timerState.secondsLeft
        )} left.`,
      };
    }

    if (/\b(start|strt|begin|resume|run|launch|set)\b/i.test(lower)) {
      let targetMode: FocusModeType | undefined;
      if (/\bshort\s+break\b/i.test(lower)) targetMode = 'short_break';
      else if (/\blong\s+break\b/i.test(lower)) targetMode = 'long_break';
      else if (/\bbreak\b/i.test(lower)) targetMode = 'short_break';
      else if (/\bfocus|pomodoro\b/i.test(lower)) targetMode = 'focus';

      const minsMatch = lower.match(/(\d{1,3})\s*(?:min|mins|minute|minutes|m)\b/);
      const mins = minsMatch ? Math.max(1, Math.min(120, Number(minsMatch[1]))) : undefined;

      const started = ctx.timerControls.startTimer({ mode: targetMode, minutes: mins });
      return {
        handled: true,
        actionSummary: `Offline Mode · Started ${MODE_DISPLAY[started.mode]} (${started.minutes}m)`,
        reply: `Got it — started a ${started.minutes}-minute ${MODE_DISPLAY[started.mode]} timer. Let me know if you want to pause or reset it.`,
      };
    }
  }

  // ---------------------------------------------------------------------------
  // D. Read / Save Local Notes (Profile Focus Note)
  // ---------------------------------------------------------------------------
  const saveNoteMatch = input.match(
    /^(?:please\s+)?(?:save|add|update|set|write)\s+(?:a\s+|my\s+)?(?:focus\s+)?note(?:\s*(?::|to|as))?\s+(.+)$/i
  );
  if (saveNoteMatch) {
    const noteText = cleanPhrase(saveNoteMatch[1]).slice(0, 300);
    if (noteText) {
      const isAppend = /^add\b/i.test(input.trim()) && ctx.focusNote.trim().length > 0;
      const nextNote = isAppend
        ? `${ctx.focusNote.trim()} · ${noteText}`.slice(0, 300)
        : noteText;
      await ctx.onUpdateFocusNote(nextNote);
      return {
        handled: true,
        actionSummary: 'Offline Mode · Saved local focus note',
        reply: `Saved that to your focus note: "${nextNote}".`,
      };
    }
  }

  if (
    /^(?:please\s+)?(?:read|show|list|get|what(?:'s|s|\s+is|\s+are))\s+(?:my\s+)?(?:saved\s+|local\s+|focus\s+)?notes?\??$/i.test(
      input
    )
  ) {
    const note = ctx.focusNote.trim();
    const taskNotes = ctx.tasks
      .filter((t) => t.description.trim().length > 0)
      .slice(0, 5);

    if (!note && taskNotes.length === 0) {
      return {
        handled: true,
        actionSummary: 'Offline Mode · Checked local notes',
        reply: `You don't have any saved notes yet. Just say "Save note ..." to jot one down locally.`,
      };
    }

    const lines: string[] = [];
    if (note) {
      lines.push(`Focus Note: ${note}`);
    }
    if (taskNotes.length > 0) {
      lines.push('Task notes:');
      for (const t of taskNotes) {
        lines.push(`- ${t.title}: ${t.description}`);
      }
    }
    return {
      handled: true,
      actionSummary: 'Offline Mode · Read local notes',
      reply: lines.join('\n'),
    };
  }

  // ---------------------------------------------------------------------------
  // E. Reminder Management (Create / Read / Complete / Snooze — typo tolerant)
  // ---------------------------------------------------------------------------
  if (
    /^(?:please\s+)?(?:read|show|list|check|what(?:'s|s|\s+are))\s+(?:my\s+)?(?:upcoming\s+|active\s+|pending\s+|saved\s+)?reminders?\??$/i.test(
      input
    )
  ) {
    const active = ctx.reminders.filter((r) => r.status !== 'completed');
    if (active.length === 0) {
      return {
        handled: true,
        actionSummary: 'Offline Mode · Checked reminders (0 active)',
        reply: `You don't have any active reminders right now. Tell me what you'd like to be reminded about and when, and I'll set it up.`,
      };
    }
    const list = active.slice(0, 6).map(
      (r) =>
        `- ${r.title} (${r.date} at ${formatDisplayTime(r.time)}${
          r.repeatType !== 'Never' ? `, ${r.repeatType}` : ''
        })`
    );
    return {
      handled: true,
      actionSummary: `Offline Mode · Read ${active.length} active reminders`,
      reply: `You have ${active.length} active ${
        active.length === 1 ? 'reminder' : 'reminders'
      }:\n${list.join('\n')}`,
    };
  }

  const snoozeRemMatch = input.match(
    /^(?:please\s+)?snooze\s+(?:the\s+|my\s+)?reminder\s+(.+?)(?:\s+(?:for|by)\s+(\d{1,3})\s*(?:min|mins|minute|minutes|m))?[.!?]?$/i
  );
  if (snoozeRemMatch) {
    const query = snoozeRemMatch[1];
    const mins = Math.max(1, Math.min(180, Number(snoozeRemMatch[2] || '15')));
    const target = findBestReminderMatch(query, ctx.reminders);
    if (!target) {
      return {
        handled: true,
        actionSummary: 'Offline Mode · Reminder not found',
        reply: `I couldn't find an active reminder matching "${cleanPhrase(query)}".`,
      };
    }
    await ctx.onSnoozeReminder(target, mins);
    return {
      handled: true,
      actionSummary: `Offline Mode · Snoozed reminder "${target.title}" (${mins}m)`,
      reply: `Snoozed "${target.title}" for ${mins} minutes.`,
    };
  }

  const completeRemMatch = input.match(
    /^(?:please\s+)?(?:complete|finish|dismiss|mark\s+done)\s+(?:the\s+|my\s+)?reminder\s+(.+?)[.!?]?$/i
  );
  if (completeRemMatch) {
    const target = findBestReminderMatch(completeRemMatch[1], ctx.reminders);
    if (!target) {
      return {
        handled: true,
        actionSummary: 'Offline Mode · Reminder not found',
        reply: `I couldn't find an active reminder matching "${cleanPhrase(completeRemMatch[1])}".`,
      };
    }
    await ctx.onCompleteReminder(target);
    return {
      handled: true,
      actionSummary: `Offline Mode · Completed reminder "${target.title}"`,
      reply: `Done — marked the "${target.title}" reminder complete.`,
    };
  }

  const createRemMatch = input.match(
    /^(?:please\s+)?(?:(?:remind|rmind)\s+me\s+(?:to\s+)?|(?:set|add|create|schedule)\s+(?:a\s+)?reminder\s+(?:to\s+|for\s+)?)(.+)$/i
  );
  if (createRemMatch) {
    const phrase = createRemMatch[1].trim();
    const { repeatType, cleaned: c1 } = extractRepeatFromText(phrase);
    const { date, cleaned: c2 } = extractDateFromText(c1, today);
    const { time, cleaned: c3 } = extractTimeFromText(c2);
    const { category, cleaned: c4 } = extractCategoryFromText(c3);
    const title = (cleanPhrase(c4) || cleanPhrase(c3)).slice(0, 140);

    if (!title) {
      return {
        handled: true,
        actionSummary: 'Offline Mode · Missing reminder title',
        reply: `What should I remind you about? Try something like "Remind me to study at 7 PM."`,
      };
    }

    const finalTime = time || '09:00';
    await ctx.onCreateReminder({
      title,
      description: '',
      date,
      time: finalTime,
      timezone: ctx.timezone,
      taskId: '',
      category: category || 'General',
      repeatType,
      notificationType: ctx.browserPermission === 'granted' ? 'Both' : 'In-App',
      status: 'scheduled',
      notificationEnabled: true,
    });

    const permissionNote =
      ctx.browserPermission !== 'granted'
        ? ' In-app alerts are on while Focnex is open.'
        : '';

    return {
      handled: true,
      actionSummary: `Offline Mode · Reminder scheduled: "${title}" (${date} ${formatDisplayTime(finalTime)})`,
      reply: `Done — I'll remind you to ${title} on ${date} at ${formatDisplayTime(finalTime)}${
        repeatType !== 'Never' ? ` (${repeatType.toLowerCase()})` : ''
      }.${permissionNote}`,
    };
  }

  // ---------------------------------------------------------------------------
  // F. Task Management (Read / Create / Edit / Complete / Delete)
  // ---------------------------------------------------------------------------
  if (
    /^(?:please\s+)?(?:read|show|list|check|summarize|what(?:'s|s|\s+are))\s+(?:my\s+|on\s+my\s+)?(?:pending\s+|active\s+|overdue\s+|today(?:'s)?\s+|completed\s+|saved\s+|all\s+)?(?:tasks?|list)\b/i.test(
      input
    ) ||
    /\b(?:what|which)\s+(?:tasks?|do\s+i\s+have)\s+(?:do\s+i\s+have|are\s+due|are\s+overdue|are\s+pending|today)\b/i.test(
      lower
    )
  ) {
    const wantsOverdue = /\boverdue\b/i.test(lower);
    const wantsToday = /\btoday\b/i.test(lower);
    const wantsCompleted = /\bcompleted|done\b/i.test(lower);

    let filtered = ctx.tasks;
    let label = 'active tasks';
    if (wantsCompleted) {
      filtered = ctx.tasks.filter((t) => t.status === 'completed');
      label = 'completed tasks';
    } else if (wantsOverdue) {
      filtered = ctx.tasks.filter((t) => t.status !== 'completed' && t.dueDate < today);
      label = 'overdue tasks';
    } else if (wantsToday) {
      filtered = ctx.tasks.filter((t) => t.status !== 'completed' && t.dueDate === today);
      label = 'tasks due today';
    } else {
      filtered = ctx.tasks.filter((t) => t.status !== 'completed');
    }

    if (filtered.length === 0) {
      return {
        handled: true,
        actionSummary: `Offline Mode · Checked ${label} (0)`,
        reply: `You're all clear — no ${label} right now.`,
      };
    }

    const lines = filtered.slice(0, 6).map(
      (t) =>
        `- ${t.title} (${t.priority}, due ${t.dueDate}${
          t.dueTime ? ` at ${formatDisplayTime(t.dueTime)}` : ''
        })`
    );
    return {
      handled: true,
      actionSummary: `Offline Mode · Read ${filtered.length} ${label}`,
      reply: `You have ${filtered.length} ${label}:\n${lines.join('\n')}`,
    };
  }

  // Delete task (presents safe inline confirmation card just like Online Mode)
  const deleteTaskMatch = input.match(
    /^(?:please\s+)?(?:delete|remove)\s+(?:the\s+|my\s+)?task\s+(.+?)[.!?]?$/i
  );
  if (deleteTaskMatch) {
    const target = findBestTaskMatch(deleteTaskMatch[1], ctx.tasks, false);
    if (!target) {
      return {
        handled: true,
        actionSummary: 'Offline Mode · Task not found',
        reply: `I couldn't find a task matching "${cleanPhrase(deleteTaskMatch[1])}".`,
      };
    }
    return {
      handled: true,
      actionSummary: `Offline Mode · Awaiting confirmation to delete "${target.title}"`,
      reply: `Just to be safe, confirm below if you'd like me to permanently delete "${target.title}".`,
      proposedActions: [
        {
          type: 'delete_task_confirmation',
          payload: {
            taskId: target.taskId,
            title: target.title,
            dueDate: target.dueDate,
            category: target.category,
            reason: 'Requested in Offline Mode',
          },
        },
      ],
    };
  }

  // Complete task
  const completeTaskMatch = input.match(
    /^(?:please\s+)?(?:complete|finish|check\s+off|mark)\s+(?:the\s+|my\s+)?(?:task\s+)?(.+?)(?:\s+(?:as\s+)?(?:done|completed|complete|finished))?[.!?]?$/i
  );
  if (
    completeTaskMatch &&
    (/\b(complete|finish|check\s+off)\b/i.test(input) || /\b(done|completed|complete|finished)\b/i.test(input))
  ) {
    const query = cleanPhrase(completeTaskMatch[1]);
    const target = findBestTaskMatch(query, ctx.tasks, true);
    if (target) {
      if (target.status === 'completed') {
        return {
          handled: true,
          actionSummary: `Offline Mode · "${target.title}" already completed`,
          reply: `"${target.title}" is already checked off.`,
        };
      }
      await ctx.onCompleteTask(target);
      return {
        handled: true,
        actionSummary: `Offline Mode · Completed task "${target.title}"`,
        reply: `Nice — marked "${target.title}" complete.`,
      };
    }
    if (/\btask\b/i.test(input)) {
      return {
        handled: true,
        actionSummary: 'Offline Mode · Task not found',
        reply: `I couldn't find an active task matching "${query}".`,
      };
    }
  }

  // Edit / Rename / Reprioritize / Reschedule task
  const editTaskMatch = input.match(
    /^(?:please\s+)?(?:edit|update|rename|change|move|reschedule)\s+(?:the\s+|my\s+)?(?:priority\s+of\s+)?(?:task\s+)?(.+?)\s+(?:to|due)\s+(.+)$/i
  );
  if (editTaskMatch) {
    const targetQuery = cleanPhrase(editTaskMatch[1]);
    const changeSpec = cleanPhrase(editTaskMatch[2]);
    const target = findBestTaskMatch(targetQuery, ctx.tasks, false);
    if (!target) {
      return {
        handled: true,
        actionSummary: 'Offline Mode · Task not found',
        reply: `I couldn't find a task matching "${targetQuery}" to update.`,
      };
    }

    const updates: Partial<TaskFormInput> = {};
    const { priority, cleaned: c1 } = extractPriorityFromText(changeSpec);
    const { date, cleaned: c2 } = extractDateFromText(c1, today);
    const { time, cleaned: c3 } = extractTimeFromText(c2);
    const { category, cleaned: c4 } = extractCategoryFromText(c3);

    const explicitDatePresent =
      /\b(\d{4}-\d{2}-\d{2}|today|tomorrow|tmrw|tomorow|next week)\b/i.test(changeSpec);

    if (priority) updates.priority = priority;
    if (explicitDatePresent) updates.dueDate = date;
    if (time) updates.dueTime = time;
    if (category) updates.category = category;

    const leftoverTitle = cleanPhrase(c4);
    if (
      leftoverTitle &&
      (Object.keys(updates).length === 0 || /^rename\b/i.test(input))
    ) {
      updates.title = leftoverTitle.slice(0, 140);
    }

    if (Object.keys(updates).length === 0) {
      return {
        handled: true,
        actionSummary: 'Offline Mode · No changes detected',
        reply: `Let me know what you'd like to change on "${target.title}" — like a new title, priority, or due date.`,
      };
    }

    await ctx.onUpdateTask(target.taskId, updates);
    const changes: string[] = [];
    if (updates.title) changes.push(`renamed to "${updates.title}"`);
    if (updates.priority) changes.push(`priority set to ${updates.priority}`);
    if (updates.dueDate) changes.push(`due ${updates.dueDate}`);
    if (updates.dueTime) changes.push(`at ${formatDisplayTime(updates.dueTime)}`);
    if (updates.category) changes.push(`moved to ${updates.category}`);

    return {
      handled: true,
      actionSummary: `Offline Mode · Updated task "${updates.title || target.title}"`,
      reply: `Updated "${target.title}" — ${changes.join(', ')}.`,
    };
  }

  // Create task
  const createTaskMatch = input.match(
    /^(?:please\s+)?(?:add|create|new|make|log)\s+(?:a\s+)?(?:(high|medium|low)\s+(?:priority\s+)?)?(?:(study|college|project|personal|work|general)\s+)?(?:task|to-?do)\s*(?::|to|for|called|named)?\s*(.+)$/i
  );
  if (createTaskMatch) {
    const leadPriority = createTaskMatch[1]?.toLowerCase() as TaskPriority | undefined;
    const leadCategoryRaw = createTaskMatch[2];
    const leadCategory = leadCategoryRaw
      ? CATEGORIES.find((c) => c.toLowerCase() === leadCategoryRaw.toLowerCase())
      : undefined;

    const body = createTaskMatch[3].trim();
    const { priority: bodyPriority, cleaned: c1 } = extractPriorityFromText(body);
    const { date, cleaned: c2 } = extractDateFromText(c1, today);
    const { time, cleaned: c3 } = extractTimeFromText(c2);
    const { category: bodyCategory, cleaned: c4 } = extractCategoryFromText(c3);

    const title = (cleanPhrase(c4) || cleanPhrase(c3)).slice(0, 140);
    if (!title) {
      return {
        handled: true,
        actionSummary: 'Offline Mode · Missing task title',
        reply: `What should I call the task? For example: "Add task Review notes tomorrow at 2pm."`,
      };
    }

    const finalPriority: TaskPriority = leadPriority || bodyPriority || 'medium';
    const finalCategory: Category = leadCategory || bodyCategory || 'General';

    await ctx.onCreateTask({
      title,
      description: '',
      dueDate: date,
      dueTime: time,
      category: finalCategory,
      priority: finalPriority,
      status: 'todo',
    });

    return {
      handled: true,
      actionSummary: `Offline Mode · Task created: "${title}" (${date})`,
      reply: `Added "${title}" (${finalPriority} priority, due ${date}${
        time ? ` at ${formatDisplayTime(time)}` : ''
      }) to your local tasks.`,
    };
  }

  // ---------------------------------------------------------------------------
  // G. Honest, Natural Offline Fallback (Never pretends Gemini is running offline)
  // ---------------------------------------------------------------------------
  return {
    handled: false,
    actionSummary: 'Offline Mode · Needs Gemini Online Mode',
    reply: `I'm offline right now, so I can't reach Gemini for open-ended questions or deep explanations. While you're offline, I can still add or update tasks, run your focus timer, set reminders, summarize your productivity, read your notes, or open pages. I'll switch back to Gemini automatically once you're reconnected.`,
  };
}
