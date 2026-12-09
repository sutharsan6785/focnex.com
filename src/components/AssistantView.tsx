import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowUpRight,
  BarChart3,
  Calendar,
  CalendarClock,
  Check,
  CheckCircle2,
  CheckSquare,
  Copy,
  Globe,
  History,
  Lightbulb,
  ListChecks,
  Loader2,
  MessageSquare,
  Mic,
  MicOff,
  NotebookPen,
  PanelLeft,
  Send,
  Square,
  SquarePen,
  Timer,
  Trash2,
  User as UserIcon,
  Volume2,
  VolumeX,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  AiConnectionMode,
  AiMessageItem,
  AiProposedAction,
  BrowserPermissionState,
  Category,
  FocusTimerControls,
  FocusTimerSnapshot,
  NavSection,
  ReminderFormInput,
  ReminderItem,
  TaskFormInput,
  TaskItem,
  UserMode,
} from '../types';
import { formatDisplayTime, getTodayInTimezone } from '../utils/datetime';
import {
  checkFocnexServerHealth,
  executeOfflineCommand,
  getDefaultVoiceLanguage,
  isSpeechRecognitionSupported,
  isSpeechSynthesisSupported,
  SPEECH_RATE_OPTIONS,
  speakWithBrowserTts,
  stopBrowserSpeech,
  SUPPORTED_VOICE_LANGUAGES,
} from '../utils/focnexAutoEngine';
import { EditorialImage } from './EditorialImage';

interface AssistantViewProps {
  userMode: UserMode;
  messages: AiMessageItem[];
  tasks: TaskItem[];
  reminders: ReminderItem[];
  userName: string;
  roleTitle?: string;
  dailyGoal?: number;
  focusNote: string;
  timezone: string;
  browserPermission: BrowserPermissionState;
  timerState: FocusTimerSnapshot;
  timerControls: FocusTimerControls;
  onSaveMessage: (role: 'user' | 'assistant', content: string, actionSummary?: string) => Promise<void>;
  onClearMessages: () => Promise<void>;
  onCreateTask: (input: TaskFormInput) => Promise<string | void>;
  onUpdateTask: (taskId: string, updates: Partial<TaskFormInput>) => Promise<void>;
  onCompleteTask: (task: TaskItem) => Promise<void>;
  onDeleteTask: (task: TaskItem) => Promise<void>;
  onCreateReminder: (input: ReminderFormInput) => Promise<void>;
  onCompleteReminder: (reminder: ReminderItem) => Promise<void>;
  onSnoozeReminder: (reminder: ReminderItem, minutes: number) => Promise<void>;
  onUpdateFocusNote: (nextNote: string) => Promise<void>;
  onNavigate: (section: NavSection) => void;
}

interface SpeechRecognitionResultEvent {
  resultIndex: number;
  results: {
    [index: number]: {
      [index: number]: { transcript: string };
      isFinal?: boolean;
    };
    length: number;
  };
}

interface SpeechRecognitionInstance {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((ev: SpeechRecognitionResultEvent) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

interface PendingTaskDeletion {
  id: string;
  taskId: string;
  title: string;
  dueDate: string;
  category: Category;
  reason: string;
  state: 'pending' | 'deleted' | 'cancelled';
}

interface ConversationSlice {
  id: string;
  title: string;
  startIndex: number;
  endIndex: number;
  messageCount: number;
}

interface BackgroundOperation {
  id: string;
  label: string;
  status: 'pending' | 'completed' | 'failed';
}

interface VoicePreferences {
  autoSpeak: boolean;
  autoSendVoice: boolean;
  voiceLang: string;
  speechRate: number;
}

const VOICE_PREFS_KEY = 'focnex_ai_voice_prefs_v1';
const USER_MEMORY_KEY = 'focnex_ai_memory_v1';

function loadUserMemory(): string[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(USER_MEMORY_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      .slice(0, 8);
  } catch {
    return [];
  }
}

function saveUserMemory(items: string[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(USER_MEMORY_KEY, JSON.stringify(items.slice(0, 8)));
  } catch {
    // Ignore storage errors
  }
}

function loadVoicePreferences(): VoicePreferences {
  const fallback: VoicePreferences = {
    autoSpeak: true,
    autoSendVoice: true,
    voiceLang: getDefaultVoiceLanguage(),
    speechRate: 1.0,
  };
  if (typeof window === 'undefined') return fallback;
  try {
    const raw = window.localStorage.getItem(VOICE_PREFS_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<VoicePreferences>;
    const rate = Number(parsed.speechRate);
    return {
      autoSpeak: parsed.autoSpeak !== undefined ? Boolean(parsed.autoSpeak) : fallback.autoSpeak,
      autoSendVoice:
        parsed.autoSendVoice !== undefined ? Boolean(parsed.autoSendVoice) : fallback.autoSendVoice,
      voiceLang:
        typeof parsed.voiceLang === 'string' && parsed.voiceLang.trim()
          ? parsed.voiceLang
          : fallback.voiceLang,
      speechRate:
        Number.isFinite(rate) && rate >= 0.75 && rate <= 1.5 ? rate : fallback.speechRate,
    };
  } catch {
    return fallback;
  }
}

function saveVoicePreferences(prefs: VoicePreferences): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(VOICE_PREFS_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}

const ONLINE_STARTER_PROMPTS = [
  {
    label: 'Plan my day',
    prompt: 'Plan a realistic focused schedule for today using my current tasks, calendar, and daily goal.',
    icon: CalendarClock,
  },
  {
    label: 'Start focus timer',
    prompt: 'Start a 25 minute focus timer for my top priority task.',
    icon: Timer,
  },
  {
    label: 'Analyze productivity',
    prompt: 'Analyze my productivity right now, including completion rate, overdue tasks, and recommendations.',
    icon: BarChart3,
  },
  {
    label: 'Create a task',
    prompt: 'Create a high priority Study task to review my notes tomorrow at 2pm.',
    icon: CheckSquare,
  },
  {
    label: 'Check my calendar',
    prompt: 'What tasks and reminders are on my calendar for today and tomorrow?',
    icon: Calendar,
  },
  {
    label: 'Set a reminder',
    prompt: 'Remind me to stretch and hydrate daily at 4pm.',
    icon: Lightbulb,
  },
];

const OFFLINE_STARTER_PROMPTS = [
  {
    label: 'Start 25m focus',
    prompt: 'Start a 25 minute focus timer',
    icon: Timer,
  },
  {
    label: 'Read my tasks',
    prompt: 'Read my pending tasks',
    icon: ListChecks,
  },
  {
    label: 'Add a task',
    prompt: 'Add high priority Study task Review lecture notes tomorrow at 2pm',
    icon: CheckSquare,
  },
  {
    label: 'Set a reminder',
    prompt: 'Remind me to stretch at 4pm daily',
    icon: Lightbulb,
  },
  {
    label: 'Read my notes',
    prompt: 'Read my notes',
    icon: NotebookPen,
  },
  {
    label: 'Open Calendar',
    prompt: 'Open Calendar',
    icon: Calendar,
  },
];

function FocnexMonogram({ className = 'w-7 h-7' }: { className?: string }) {
  return (
    <div
      className={`${className} rounded-lg bg-[#252821] dark:bg-[#10131A] border border-[#9B8054]/45 dark:border-[#C6A66B]/45 flex items-center justify-center shrink-0`}
      aria-hidden="true"
    >
      <span className="font-editorial text-xs font-semibold tracking-tight text-[#F5F2EC] dark:text-[#C6A66B]">
        F
      </span>
    </div>
  );
}

export function AssistantView({
  userMode,
  messages,
  tasks,
  reminders,
  userName,
  roleTitle = '',
  dailyGoal = 5,
  focusNote,
  timezone,
  browserPermission,
  timerState,
  timerControls,
  onSaveMessage,
  onClearMessages,
  onCreateTask,
  onUpdateTask,
  onCompleteTask,
  onDeleteTask,
  onCreateReminder,
  onCompleteReminder,
  onSnoozeReminder,
  onUpdateFocusNote,
  onNavigate,
}: AssistantViewProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [statusLabel, setStatusLabel] = useState('Focnex AI is composing...');
  const [error, setError] = useState('');
  const [voiceError, setVoiceError] = useState('');

  // Auto AI Mode state (ONLINE / OFFLINE / CONNECTING)
  const [connectionMode, setConnectionMode] = useState<AiConnectionMode>('CONNECTING');
  const [connectionReason, setConnectionReason] = useState('');

  // Voice I/O state (STT + TTS)
  const [voicePrefs, setVoicePrefs] = useState<VoicePreferences>(() => loadVoicePreferences());
  const [listening, setListening] = useState(false);
  const [liveTranscript, setLiveTranscript] = useState('');
  const [speakingMessageId, setSpeakingMessageId] = useState<string | null>(null);
  const [isSpeaking, setIsSpeaking] = useState(false);

  // Conversation / UI state
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sessionStartIndex, setSessionStartIndex] = useState<number>(0);
  const [sessionEndIndex, setSessionEndIndex] = useState<number | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [pendingDeletes, setPendingDeletes] = useState<PendingTaskDeletion[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [bgOps, setBgOps] = useState<BackgroundOperation[]>([]);
  const [userMemory, setUserMemory] = useState<string[]>(() => loadUserMemory());

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const userCancelledRef = useRef<boolean>(false);
  const lastSubmissionRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const finalTranscriptRef = useRef<string>('');
  const sendMessageRef = useRef<(textOverride?: string, options?: { fromVoice?: boolean }) => Promise<void>>(
    async () => {}
  );
  const voicePrefsRef = useRef<VoicePreferences>(voicePrefs);

  const sttSupported = isSpeechRecognitionSupported();
  const ttsSupported = isSpeechSynthesisSupported();

  useEffect(() => {
    voicePrefsRef.current = voicePrefs;
    saveVoicePreferences(voicePrefs);
  }, [voicePrefs]);

  const handleSaveMemory = useCallback((preference: string) => {
    const clean = preference.trim().slice(0, 160);
    if (!clean) return;
    setUserMemory((prev) => {
      const deduped = [clean, ...prev.filter((p) => p.toLowerCase() !== clean.toLowerCase())].slice(
        0,
        8
      );
      saveUserMemory(deduped);
      return deduped;
    });
  }, []);

  const handleClearMemory = useCallback(() => {
    setUserMemory([]);
    saveUserMemory([]);
  }, []);

  // ---------------------------------------------------------------------------
  // Auto AI Mode: Real Network & Gemini Reachability Monitor (Zero manual toggle)
  // ---------------------------------------------------------------------------
  const probeConnectivity = useCallback(async (showConnecting = false) => {
    if (showConnecting) {
      setConnectionMode('CONNECTING');
    }
    const result = await checkFocnexServerHealth(4500);
    if (result.reachable && result.aiConfigured && result.geminiReachable) {
      setConnectionMode('ONLINE');
      setConnectionReason('');
    } else {
      setConnectionMode('OFFLINE');
      setConnectionReason(result.reason || 'Gemini API is unreachable.');
    }
  }, []);

  useEffect(() => {
    void probeConnectivity(true);

    const handleOnline = () => {
      setError('');
      void probeConnectivity(true);
    };
    const handleOffline = () => {
      setConnectionMode('OFFLINE');
      setConnectionReason('Internet connection lost. Switched automatically to Offline Local Mode.');
    };
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        void probeConnectivity(false);
      }
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    document.addEventListener('visibilitychange', handleVisibility);

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [probeConnectivity]);

  // Automatic background recovery polling whenever OFFLINE
  useEffect(() => {
    if (connectionMode !== 'OFFLINE') return;
    const interval = window.setInterval(() => {
      if (typeof navigator !== 'undefined' && navigator.onLine !== false) {
        void probeConnectivity(false);
      }
    }, 15_000);
    return () => window.clearInterval(interval);
  }, [connectionMode, probeConnectivity]);

  // Cleanup active requests, mic, and TTS on unmount
  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      stopBrowserSpeech();
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore speech recognition cleanup errors
      }
    };
  }, []);

  // Derive natural conversation threads from saved message history
  const conversationSlices = useMemo<ConversationSlice[]>(() => {
    if (messages.length === 0) return [];
    const slices: ConversationSlice[] = [];
    let currentStart = 0;

    const getTimestampMs = (msg: AiMessageItem): number => {
      const ts = msg.createdAt;
      if (!ts) return 0;
      if (typeof ts === 'number') return ts;
      if (typeof ts === 'string') return Date.parse(ts) || 0;
      if (typeof ts === 'object' && 'toMillis' in ts && typeof ts.toMillis === 'function') {
        return ts.toMillis();
      }
      return 0;
    };

    for (let i = 1; i < messages.length; i++) {
      const prevMs = getTimestampMs(messages[i - 1]);
      const currMs = getTimestampMs(messages[i]);
      const gap = prevMs > 0 && currMs > 0 ? currMs - prevMs : 0;
      const isNewCluster =
        messages[i].role === 'user' && (gap > 30 * 60 * 1000 || i - currentStart >= 14);
      if (isNewCluster) {
        const firstUser = messages.slice(currentStart, i).find((m) => m.role === 'user');
        const rawTitle = firstUser?.content || messages[currentStart].content;
        slices.push({
          id: `slice-${currentStart}`,
          title: rawTitle.length > 42 ? `${rawTitle.slice(0, 42)}…` : rawTitle,
          startIndex: currentStart,
          endIndex: i,
          messageCount: i - currentStart,
        });
        currentStart = i;
      }
    }

    const lastFirstUser = messages.slice(currentStart).find((m) => m.role === 'user');
    const lastRawTitle = lastFirstUser?.content || messages[currentStart].content;
    slices.push({
      id: `slice-${currentStart}`,
      title: lastRawTitle.length > 42 ? `${lastRawTitle.slice(0, 42)}…` : lastRawTitle,
      startIndex: currentStart,
      endIndex: messages.length,
      messageCount: messages.length - currentStart,
    });

    return slices.reverse();
  }, [messages]);

  const safeStartIndex = Math.min(sessionStartIndex, messages.length);
  const safeEndIndex =
    sessionEndIndex === null ? messages.length : Math.min(sessionEndIndex, messages.length);
  const visibleMessages = useMemo(
    () => messages.slice(safeStartIndex, Math.max(safeStartIndex, safeEndIndex)),
    [messages, safeStartIndex, safeEndIndex]
  );
  const hiddenHistoryCount =
    safeStartIndex > 0 || safeEndIndex < messages.length ? messages.length - visibleMessages.length : 0;

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [visibleMessages.length, streamingText, sending, pendingDeletes.length]);

  // ---------------------------------------------------------------------------
  // Speech Synthesis Helpers (Speak / Stop / Interrupt)
  // ---------------------------------------------------------------------------
  const handleStopSpeaking = useCallback(() => {
    stopBrowserSpeech();
    setIsSpeaking(false);
    setSpeakingMessageId(null);
  }, []);

  const speakResponseText = useCallback(
    (text: string, messageId: string | null = 'latest') => {
      if (!ttsSupported) return;
      setVoiceError('');
      speakWithBrowserTts(text, voicePrefsRef.current.voiceLang, {
        rate: voicePrefsRef.current.speechRate,
        onStart: () => {
          setIsSpeaking(true);
          setSpeakingMessageId(messageId);
        },
        onEnd: () => {
          setIsSpeaking(false);
          setSpeakingMessageId(null);
        },
        onError: (reason) => {
          setVoiceError(reason);
          setIsSpeaking(false);
          setSpeakingMessageId(null);
        },
      });
    },
    [ttsSupported]
  );

  // ---------------------------------------------------------------------------
  // Voice Input (Web Speech Recognition with Live Transcript + Interrupt)
  // ---------------------------------------------------------------------------
  const stopVoiceInput = useCallback(() => {
    try {
      recognitionRef.current?.stop();
    } catch {
      // Ignore stop errors
    }
    setListening(false);
  }, []);

  const toggleVoiceInput = () => {
    setVoiceError('');
    if (!sttSupported) {
      setVoiceError(
        'Voice input (Web Speech API) is not supported in this browser. Type your message below — text chat and voice playback remain available.'
      );
      return;
    }

    // Interrupt ongoing assistant speech immediately when user activates microphone
    if (isSpeaking) {
      handleStopSpeaking();
    }

    if (listening && recognitionRef.current) {
      stopVoiceInput();
      return;
    }

    try {
      const win = window as unknown as Record<string, new () => SpeechRecognitionInstance>;
      const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
      const recognition = new SpeechCtor();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = voicePrefs.voiceLang || getDefaultVoiceLanguage();

      finalTranscriptRef.current = '';
      setLiveTranscript('');

      recognition.onresult = (event) => {
        let finalText = '';
        let interimText = '';
        for (let i = 0; i < event.results.length; i++) {
          const res = event.results[i];
          const text = res[0]?.transcript || '';
          if (res.isFinal) {
            finalText += `${text} `;
          } else {
            interimText += text;
          }
        }
        const combined = `${finalText}${interimText}`.trim();
        finalTranscriptRef.current = combined;
        setLiveTranscript(combined);
        setInput(combined);
      };

      recognition.onerror = (ev) => {
        setListening(false);
        setLiveTranscript('');
        if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
          setVoiceError(
            'Microphone permission was denied. Allow microphone access in your browser site settings to use voice input.'
          );
        } else if (ev.error === 'audio-capture') {
          setVoiceError('No microphone was detected on this device.');
        } else if (ev.error === 'network') {
          setVoiceError(
            'Browser speech recognition could not reach its transcription service while offline. Type your local command below — Offline Mode commands work immediately.'
          );
        } else if (ev.error && ev.error !== 'no-speech' && ev.error !== 'aborted') {
          setVoiceError(`Voice recognition error: ${ev.error}`);
        }
      };

      recognition.onend = () => {
        setListening(false);
        const captured = finalTranscriptRef.current.trim();
        finalTranscriptRef.current = '';
        setLiveTranscript('');
        if (captured && voicePrefsRef.current.autoSendVoice) {
          void sendMessageRef.current(captured, { fromVoice: true });
        }
      };

      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setLiveTranscript('');
      setVoiceError('Unable to start microphone input right now.');
    }
  };

  // ---------------------------------------------------------------------------
  // Efficient Async Workspace Action Executor (Concurrent + Honest Status Tracking)
  // ---------------------------------------------------------------------------
  const executeActions = useCallback(
    async (actions: AiProposedAction[]): Promise<{ summary: string; failedCount: number }> => {
      if (!actions || actions.length === 0) return { summary: '', failedCount: 0 };

      const opEntries: Array<{
        id: string;
        label: string;
        action: AiProposedAction;
      }> = actions.map((action, idx) => {
        let label = 'Workspace update';
        if (action.type === 'create_task') label = `Create task "${action.payload.title}"`;
        else if (action.type === 'update_task') label = `Update "${action.payload.originalTitle}"`;
        else if (action.type === 'complete_task') label = `Complete "${action.payload.title}"`;
        else if (action.type === 'delete_task_confirmation')
          label = `Confirm delete "${action.payload.title}"`;
        else if (action.type === 'create_reminder')
          label = `Schedule reminder "${action.payload.title}"`;
        else if (action.type === 'control_timer') label = `Focus timer (${action.payload.command})`;
        else if (action.type === 'navigate_page') label = `Open ${action.payload.section}`;
        return {
          id: `op_${Date.now()}_${idx}`,
          label,
          action,
        };
      });

      setBgOps((prev) => [
        ...prev.slice(-3),
        ...opEntries.map((e) => ({ id: e.id, label: e.label, status: 'pending' as const })),
      ]);

      const runOne = async (entry: (typeof opEntries)[number]): Promise<string> => {
        const { action } = entry;
        if (action.type === 'create_task') {
          await onCreateTask(action.payload);
          return `Task created: "${action.payload.title}" (${action.payload.dueDate})`;
        }
        if (action.type === 'update_task') {
          await onUpdateTask(action.payload.taskId, action.payload.updates);
          const label = action.payload.updates.title || action.payload.originalTitle;
          return `Task updated: "${label}"`;
        }
        if (action.type === 'complete_task') {
          const target = tasks.find((t) => t.taskId === action.payload.taskId);
          if (!target) throw new Error(`Task "${action.payload.title}" was not found.`);
          if (target.status !== 'completed') {
            await onCompleteTask(target);
            return `Task completed: "${target.title}"`;
          }
          return `Task already completed: "${target.title}"`;
        }
        if (action.type === 'delete_task_confirmation') {
          const delItem: PendingTaskDeletion = {
            id: `del_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            taskId: action.payload.taskId,
            title: action.payload.title,
            dueDate: action.payload.dueDate,
            category: action.payload.category,
            reason: action.payload.reason,
            state: 'pending',
          };
          setPendingDeletes((prev) => [...prev, delItem]);
          return `Pending confirmation to delete "${action.payload.title}"`;
        }
        if (action.type === 'create_reminder') {
          await onCreateReminder({
            title: action.payload.title,
            description: action.payload.description,
            date: action.payload.date,
            time: action.payload.time,
            timezone,
            taskId: '',
            category: action.payload.category,
            repeatType: action.payload.repeatType,
            notificationType: browserPermission === 'granted' ? 'Both' : 'In-App',
            status: 'scheduled',
            notificationEnabled: true,
          });
          return `Reminder scheduled: "${action.payload.title}" (${action.payload.date} ${formatDisplayTime(
            action.payload.time
          )})`;
        }
        if (action.type === 'control_timer') {
          const { command, mode, minutes } = action.payload;
          if (command === 'start') {
            const started = timerControls.startTimer({ mode, minutes });
            const modeLabel =
              started.mode === 'focus'
                ? 'Deep Focus'
                : started.mode === 'short_break'
                ? 'Short Break'
                : 'Long Break';
            return `Timer started: ${modeLabel} (${started.minutes}m)`;
          }
          if (command === 'pause') {
            timerControls.pauseTimer();
            return 'Focus timer paused';
          }
          if (command === 'reset') {
            timerControls.resetTimer(minutes);
            return 'Focus timer reset';
          }
          return 'Checked focus timer';
        }
        if (action.type === 'navigate_page') {
          onNavigate(action.payload.section);
          return `Opened ${action.payload.section}`;
        }
        return '';
      };

      // Run independent actions concurrently and record honest per-operation outcomes
      const settled = await Promise.allSettled(
        opEntries.map(async (entry) => {
          try {
            const msg = await runOne(entry);
            setBgOps((prev) =>
              prev.map((op) => (op.id === entry.id ? { ...op, status: 'completed' } : op))
            );
            return msg;
          } catch (err) {
            setBgOps((prev) =>
              prev.map((op) => (op.id === entry.id ? { ...op, status: 'failed' } : op))
            );
            throw err;
          }
        })
      );

      const summaries: string[] = [];
      let failedCount = 0;

      settled.forEach((res, idx) => {
        if (res.status === 'fulfilled' && res.value) {
          summaries.push(res.value);
        } else if (res.status === 'rejected') {
          failedCount += 1;
          summaries.push(`Failed: ${opEntries[idx].label}`);
        }
      });

      // Notify user in background if browser notification permission is granted and tab is hidden
      if (
        typeof document !== 'undefined' &&
        document.hidden &&
        browserPermission === 'granted' &&
        'Notification' in window &&
        summaries.length > 0
      ) {
        try {
          new Notification('Focnex AI', {
            body: summaries.join(' · ').slice(0, 160),
          });
        } catch {
          // Ignore browser notification restrictions
        }
      }

      // Auto-clear completed indicators after a brief moment so UI stays uncluttered
      const completedIds = new Set(
        opEntries
          .filter((_, idx) => settled[idx]?.status === 'fulfilled')
          .map((e) => e.id)
      );
      if (completedIds.size > 0) {
        window.setTimeout(() => {
          setBgOps((prev) => prev.filter((op) => !completedIds.has(op.id)));
        }, 3200);
      }

      return { summary: summaries.join(' · '), failedCount };
    },
    [
      onCreateTask,
      onUpdateTask,
      tasks,
      onCompleteTask,
      onCreateReminder,
      timezone,
      browserPermission,
      timerControls,
      onNavigate,
    ]
  );

  // ---------------------------------------------------------------------------
  // Offline Command Runner (Zero Network Calls)
  // ---------------------------------------------------------------------------
  const runOfflineTurn = useCallback(
    async (trimmed: string, shouldSpeak: boolean, alreadySavedUserMsg: boolean) => {
      if (!alreadySavedUserMsg) {
        await onSaveMessage('user', trimmed, '');
      }
      const offlineResult = await executeOfflineCommand(trimmed, {
        userName,
        dailyGoal,
        timezone,
        tasks,
        reminders,
        focusNote,
        userMemory,
        timerState,
        timerControls,
        browserPermission,
        onCreateTask,
        onUpdateTask,
        onCompleteTask,
        onCreateReminder,
        onCompleteReminder,
        onSnoozeReminder,
        onUpdateFocusNote,
        onSaveMemory: handleSaveMemory,
        onNavigate,
      });

      if (offlineResult.proposedActions && offlineResult.proposedActions.length > 0) {
        await executeActions(offlineResult.proposedActions);
      }

      await onSaveMessage('assistant', offlineResult.reply, offlineResult.actionSummary);

      if (shouldSpeak && ttsSupported) {
        speakResponseText(offlineResult.reply, 'latest');
      }
    },
    [
      onSaveMessage,
      userName,
      dailyGoal,
      timezone,
      tasks,
      reminders,
      focusNote,
      userMemory,
      timerState,
      timerControls,
      browserPermission,
      onCreateTask,
      onUpdateTask,
      onCompleteTask,
      onCreateReminder,
      onCompleteReminder,
      onSnoozeReminder,
      onUpdateFocusNote,
      handleSaveMemory,
      onNavigate,
      executeActions,
      ttsSupported,
      speakResponseText,
    ]
  );

  // Cancel active request cleanly without triggering offline fallback
  const handleCancelGeneration = useCallback(() => {
    userCancelledRef.current = true;
    abortRef.current?.abort();
    setSending(false);
    setStreamingText('');
  }, []);

  // ---------------------------------------------------------------------------
  // Unified Auto-Mode Send Flow (Online Gemini -> Automatic Offline Fallback)
  // ---------------------------------------------------------------------------
  const sendMessage = useCallback(
    async (textOverride?: string, options?: { fromVoice?: boolean }) => {
      const trimmed = (textOverride ?? input).trim();
      if (!trimmed || sending) return;

      // Prevent accidental duplicate submissions within 1.5s
      const now = Date.now();
      if (
        lastSubmissionRef.current.text === trimmed.toLowerCase() &&
        now - lastSubmissionRef.current.at < 1500
      ) {
        return;
      }
      lastSubmissionRef.current = { text: trimmed.toLowerCase(), at: now };

      // Capture explicit local preference memory cleanly ("remember that ...")
      const prefMatch = trimmed.match(/^(?:please\s+)?remember\s+(?:that\s+)?(.+)$/i);
      if (prefMatch && prefMatch[1]) {
        handleSaveMemory(prefMatch[1]);
      }

      // Interrupt any active assistant speech when sending a new message
      handleStopSpeaking();
      if (listening) stopVoiceInput();

      // If user was viewing an older archived slice, reopen live tail before appending
      if (sessionEndIndex !== null) {
        setSessionEndIndex(null);
      }

      const shouldSpeak = Boolean(options?.fromVoice || voicePrefsRef.current.autoSpeak);

      setError('');
      setVoiceError('');
      setInput('');
      setSending(true);
      setStreamingText('');
      userCancelledRef.current = false;

      // 1. If already OFFLINE (or browser is offline), run Offline Local Command Engine immediately
      if (connectionMode === 'OFFLINE' || (typeof navigator !== 'undefined' && !navigator.onLine)) {
        setConnectionMode('OFFLINE');
        setStatusLabel('Running locally...');
        try {
          await runOfflineTurn(trimmed, shouldSpeak, false);
        } catch (err) {
          setError(
            err instanceof Error ? err.message : 'Unable to execute local offline command.'
          );
        } finally {
          setSending(false);
          setStreamingText('');
        }
        return;
      }

      // 2. Otherwise attempt Online Mode via Google Gemini API with timeout & automatic fallback
      setStatusLabel('Focnex AI (Gemini) is thinking...');
      const controller = new AbortController();
      abortRef.current = controller;
      const timeoutId = window.setTimeout(() => controller.abort(), 22_000);

      let userMessageSaved = false;

      try {
        const historySnapshot = visibleMessages.slice(-16).map((m) => ({
          role: m.role,
          content: m.content,
        }));

        await onSaveMessage('user', trimmed, '');
        userMessageSaved = true;

        const headers: Record<string, string> = {
          'Content-Type': 'application/json',
          Accept: 'text/event-stream',
        };

        if (userMode === 'registered' && auth.currentUser) {
          const idToken = await auth.currentUser.getIdToken();
          headers.Authorization = `Bearer ${idToken}`;
        } else {
          headers['X-FocusAI-Mode'] = 'guest';
        }

        const today = getTodayInTimezone(timezone);
        const currentTime = new Intl.DateTimeFormat('en-US', {
          timeZone: timezone,
          hour: '2-digit',
          minute: '2-digit',
          hour12: false,
        }).format(new Date());

        const timerMins = Math.floor(timerState.secondsLeft / 60);
        const timerSecs = String(timerState.secondsLeft % 60).padStart(2, '0');
        const timerSummary = `${timerState.mode} (${timerState.running ? 'running' : 'paused'}, ${timerMins}:${timerSecs} left)`;

        const resp = await fetch('/api/ai/chat', {
          method: 'POST',
          headers,
          signal: controller.signal,
          body: JSON.stringify({
            message: trimmed,
            history: historySnapshot,
            stream: true,
            context: {
              userName,
              roleTitle,
              dailyGoal,
              timezone,
              today,
              currentTime,
              focusNote,
              timerSummary,
              voiceMode: shouldSpeak,
              userMemory,
              tasks: tasks.slice(0, 60).map((t) => ({
                taskId: t.taskId,
                title: t.title,
                description: t.description,
                status: t.status,
                priority: t.priority,
                category: t.category,
                dueDate: t.dueDate,
                dueTime: t.dueTime,
              })),
              reminders: reminders.slice(0, 60).map((r) => ({
                reminderId: r.reminderId,
                title: r.title,
                description: r.description,
                status: r.status,
                category: r.category,
                date: r.date,
                time: r.time,
                repeatType: r.repeatType,
              })),
            },
          }),
        });

        const contentType = resp.headers.get('content-type') || '';

        if (!resp.ok) {
          const errData = (await resp.json().catch(() => ({}))) as {
            error?: string;
            errorCode?: string;
          };
          const shouldSwitchOffline =
            resp.status >= 502 ||
            errData.errorCode === 'NETWORK_ERROR' ||
            errData.errorCode === 'UNCONFIGURED' ||
            errData.errorCode === 'AUTH_ERROR' ||
            errData.errorCode === 'MODEL_ERROR';

          if (shouldSwitchOffline) {
            setConnectionMode('OFFLINE');
            setConnectionReason(errData.error || 'Gemini API is unavailable. Switched to Offline Local Mode.');
            await runOfflineTurn(trimmed, shouldSpeak, userMessageSaved);
            return;
          }

          setError(errData.error || `Focnex AI request failed (HTTP ${resp.status}).`);
          return;
        }

        // Successful HTTP connection confirms ONLINE mode
        setConnectionMode('ONLINE');
        setConnectionReason('');

        if (contentType.includes('text/event-stream') && resp.body) {
          const reader = resp.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';
          let finalReply = '';
          let finalActions: AiProposedAction[] = [];
          let streamError = '';
          let streamErrorCode = '';

          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });

            const events = buffer.split('\n\n');
            buffer = events.pop() || '';

            for (const rawEvent of events) {
              const dataLine = rawEvent
                .split('\n')
                .find((line) => line.startsWith('data: '));
              if (!dataLine) continue;

              try {
                const payload = JSON.parse(dataLine.slice(6)) as {
                  type?: string;
                  text?: string;
                  reply?: string;
                  actions?: AiProposedAction[];
                  error?: string;
                  errorCode?: string;
                };

                if (payload.type === 'delta' && typeof payload.text === 'string') {
                  finalReply += payload.text;
                  setStreamingText(finalReply);
                } else if (payload.type === 'status' && typeof payload.text === 'string') {
                  setStatusLabel(payload.text);
                } else if (payload.type === 'done') {
                  if (typeof payload.reply === 'string' && payload.reply.trim()) {
                    finalReply = payload.reply.trim();
                  }
                  if (Array.isArray(payload.actions)) {
                    finalActions = payload.actions;
                  }
                } else if (payload.type === 'error') {
                  streamError = payload.error || 'Focnex AI encountered an error while responding.';
                  streamErrorCode = payload.errorCode || '';
                }
              } catch {
                // Ignore partial or malformed SSE line
              }
            }
          }

          if (streamError) {
            if (
              streamErrorCode === 'NETWORK_ERROR' ||
              streamErrorCode === 'UNCONFIGURED' ||
              streamErrorCode === 'AUTH_ERROR' ||
              streamErrorCode === 'MODEL_ERROR'
            ) {
              setConnectionMode('OFFLINE');
              setConnectionReason(streamError);
              setStreamingText('');
              await runOfflineTurn(trimmed, shouldSpeak, userMessageSaved);
              return;
            }
            setError(streamError);
            return;
          }

          const { summary: actionSummary, failedCount } = await executeActions(finalActions);
          const baseReply =
            finalReply.trim() ||
            (actionSummary ? `Done. ${actionSummary}` : 'I processed your request.');
          const replyContent =
            failedCount > 0
              ? `${baseReply}\n\nNote: ${failedCount} workspace ${
                  failedCount === 1 ? 'action could not be completed' : 'actions could not be completed'
                }.`
              : baseReply;

          setStreamingText('');
          await onSaveMessage('assistant', replyContent, actionSummary);
          if (shouldSpeak && ttsSupported) {
            speakResponseText(replyContent, 'latest');
          }
        } else {
          const data = (await resp.json().catch(() => ({}))) as {
            reply?: string;
            actions?: AiProposedAction[];
            error?: string;
          };
          if (data.error) {
            setError(data.error);
            return;
          }
          const { summary: actionSummary, failedCount } = await executeActions(data.actions || []);
          const baseReply =
            (data.reply || '').trim() ||
            (actionSummary ? `Done. ${actionSummary}` : 'I processed your request.');
          const replyContent =
            failedCount > 0
              ? `${baseReply}\n\nNote: ${failedCount} workspace ${
                  failedCount === 1 ? 'action could not be completed' : 'actions could not be completed'
                }.`
              : baseReply;
          await onSaveMessage('assistant', replyContent, actionSummary);
          if (shouldSpeak && ttsSupported) {
            speakResponseText(replyContent, 'latest');
          }
        }
      } catch (err) {
        if (userCancelledRef.current) {
          return;
        }
        const isTimeoutOrAbort = err instanceof DOMException && err.name === 'AbortError';
        // Automatic fallback to Offline Local Mode on network drop or timeout
        setConnectionMode('OFFLINE');
        setConnectionReason(
          isTimeoutOrAbort
            ? 'Gemini response timed out. Switched automatically to Offline Local Mode.'
            : 'Unable to reach Gemini right now. Switched automatically to Offline Local Mode.'
        );
        setStreamingText('');
        try {
          await runOfflineTurn(trimmed, shouldSpeak, userMessageSaved);
        } catch (fallbackErr) {
          setError(
            fallbackErr instanceof Error
              ? fallbackErr.message
              : 'Unable to complete request in Offline Mode.'
          );
        }
      } finally {
        window.clearTimeout(timeoutId);
        setSending(false);
        setStreamingText('');
        abortRef.current = null;
      }
    },
    [
      input,
      sending,
      handleSaveMemory,
      handleStopSpeaking,
      listening,
      stopVoiceInput,
      sessionEndIndex,
      connectionMode,
      runOfflineTurn,
      visibleMessages,
      onSaveMessage,
      userMode,
      timezone,
      timerState.secondsLeft,
      timerState.mode,
      timerState.running,
      userName,
      roleTitle,
      dailyGoal,
      focusNote,
      userMemory,
      tasks,
      reminders,
      executeActions,
      ttsSupported,
      speakResponseText,
    ]
  );

  useEffect(() => {
    sendMessageRef.current = sendMessage;
  }, [sendMessage]);

  const handleCopy = async (messageId: string, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedId(messageId);
      window.setTimeout(() => {
        setCopiedId((curr) => (curr === messageId ? null : curr));
      }, 2000);
    } catch {
      // Clipboard API may be unavailable
    }
  };

  const handleNewConversation = () => {
    if (sending) return;
    handleStopSpeaking();
    setSessionStartIndex(messages.length);
    setSessionEndIndex(null);
    setPendingDeletes([]);
    setError('');
    setConfirmClear(false);
    setMobileDrawerOpen(false);
  };

  const handleSelectSlice = (slice: ConversationSlice) => {
    if (sending) return;
    setSessionStartIndex(slice.startIndex);
    setSessionEndIndex(slice.endIndex === messages.length ? null : slice.endIndex);
    setError('');
    setMobileDrawerOpen(false);
  };

  const handleRestoreHistory = () => {
    setSessionStartIndex(0);
    setSessionEndIndex(null);
    setMobileDrawerOpen(false);
  };

  const handleConfirmTaskDelete = async (item: PendingTaskDeletion) => {
    const target = tasks.find((t) => t.taskId === item.taskId);
    setDeletingId(item.id);
    try {
      if (target) {
        await onDeleteTask(target);
      }
      setPendingDeletes((prev) =>
        prev.map((d) => (d.id === item.id ? { ...d, state: 'deleted' } : d))
      );
      const msg = `Deleted "${item.title}" from your workspace.`;
      await onSaveMessage('assistant', msg, `Task deleted: "${item.title}"`);
      if (voicePrefs.autoSpeak && ttsSupported) {
        speakResponseText(msg, 'latest');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete the task right now.');
    } finally {
      setDeletingId(null);
    }
  };

  const handleCancelTaskDelete = (item: PendingTaskDeletion) => {
    setPendingDeletes((prev) =>
      prev.map((d) => (d.id === item.id ? { ...d, state: 'cancelled' } : d))
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage();
  };

  const handleConfirmClear = async () => {
    setClearing(true);
    handleStopSpeaking();
    try {
      await onClearMessages();
      setSessionStartIndex(0);
      setSessionEndIndex(null);
      setPendingDeletes([]);
      setConfirmClear(false);
    } finally {
      setClearing(false);
    }
  };

  const activeTaskCount = tasks.filter((t) => t.status !== 'completed').length;
  const activeReminderCount = reminders.filter((r) => r.status !== 'completed').length;
  const firstName = userName.trim().split(/\s+/)[0] || 'Guest';

  const timerMinsDisplay = String(Math.floor(timerState.secondsLeft / 60)).padStart(2, '0');
  const timerSecsDisplay = String(timerState.secondsLeft % 60).padStart(2, '0');

  const isOffline = connectionMode === 'OFFLINE';
  const isConnecting = connectionMode === 'CONNECTING';
  const starterPrompts = isOffline ? OFFLINE_STARTER_PROMPTS : ONLINE_STARTER_PROMPTS;

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Atelier Header Visual */}
      <div className="p-4 border-b border-[#E4DED3] dark:border-[#303541]">
        <div className="relative h-24 rounded-lg overflow-hidden mb-3.5 border border-[#E4DED3] dark:border-[#303541]">
          <EditorialImage imageKey="aiAtelier" className="w-full h-full" hoverZoom />
          <div className="absolute inset-0 bg-gradient-to-t from-[#10131A]/75 via-[#10131A]/20 to-transparent" />
          <div className="absolute bottom-2.5 left-3 right-3 flex items-end justify-between">
            <span className="font-editorial text-sm font-medium text-[#F5F1E8] tracking-tight">
              Focnex AI
            </span>
            <span className="text-[10px] uppercase tracking-[0.14em] text-[#C6A66B] font-medium">
              {isOffline ? 'Local Auto' : isConnecting ? 'Checking' : 'Gemini Live'}
            </span>
          </div>
        </div>

        <button
          type="button"
          disabled={sending}
          onClick={handleNewConversation}
          className="w-full min-h-[38px] inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium rounded-lg btn-editorial-primary disabled:opacity-50"
        >
          <SquarePen className="w-3.5 h-3.5" />
          New Conversation
        </button>
      </div>

      {/* Live Focus Timer Readout (when active or paused mid-session) */}
      {(timerState.running || timerState.secondsLeft !== timerState.totalSeconds) && (
        <div className="mx-3 mt-3 px-3 py-2.5 rounded-lg bg-[#FFFEFA] dark:bg-[#1D2330] border border-[#E4DED3] dark:border-[#303541] flex items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <Timer className="w-3.5 h-3.5 text-[#9B8054] dark:text-[#C6A66B] shrink-0" />
            <div className="min-w-0">
              <p className="font-medium text-[#252821] dark:text-[#F5F1E8] tabular-nums">
                {timerMinsDisplay}:{timerSecsDisplay}
              </p>
              <p className="text-[11px] text-[#77786F] dark:text-[#A7A9B1] truncate">
                {timerState.running ? 'Focus running' : 'Focus paused'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => (timerState.running ? timerControls.pauseTimer() : timerControls.toggleTimer())}
            className="px-2 py-1 text-[11px] font-medium text-[#9B8054] dark:text-[#C6A66B] hover:underline whitespace-nowrap shrink-0"
          >
            {timerState.running ? 'Pause' : 'Resume'}
          </button>
        </div>
      )}

      {/* Conversation History List */}
      <div className="flex-1 overflow-y-auto px-3 py-3 space-y-1">
        <div className="px-2 pb-1.5 flex items-center justify-between">
          <span className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#77786F] dark:text-[#A7A9B1]">
            Conversations
          </span>
          {messages.length > 0 && (
            <button
              type="button"
              onClick={handleRestoreHistory}
              className="text-[11px] text-[#9B8054] dark:text-[#C6A66B] hover:underline"
            >
              All ({messages.length})
            </button>
          )}
        </div>

        {conversationSlices.length === 0 ? (
          <div className="px-2.5 py-6 text-xs text-[#77786F] dark:text-[#A7A9B1] leading-relaxed">
            Your conversation history will appear here once you speak or write to Focnex AI.
          </div>
        ) : (
          conversationSlices.map((slice) => {
            const isSelected =
              safeStartIndex === slice.startIndex &&
              (sessionEndIndex === slice.endIndex ||
                (sessionEndIndex === null && slice.endIndex === messages.length));
            return (
              <button
                key={slice.id}
                type="button"
                onClick={() => handleSelectSlice(slice)}
                className={`w-full text-left px-2.5 py-2 rounded-lg transition-colors flex items-start gap-2 ${
                  isSelected
                    ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541]'
                    : 'text-[#77786F] dark:text-[#A7A9B1] hover:bg-[#FFFEFA]/60 dark:hover:bg-[#1D2330]/60 hover:text-[#252821] dark:hover:text-[#F5F1E8] border border-transparent'
                }`}
              >
                <MessageSquare className="w-3.5 h-3.5 mt-0.5 shrink-0 text-[#9B8054] dark:text-[#C6A66B]" />
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium truncate">{slice.title}</p>
                  <p className="text-[11px] opacity-75 tabular-nums mt-0.5">
                    {slice.messageCount} {slice.messageCount === 1 ? 'message' : 'messages'}
                  </p>
                </div>
              </button>
            );
          })
        )}
      </div>

      {/* Live Workspace Context Footer */}
      <div className="p-4 border-t border-[#E4DED3] dark:border-[#303541] space-y-2 text-xs">
        <p className="text-[11px] font-medium uppercase tracking-[0.12em] text-[#77786F] dark:text-[#A7A9B1]">
          Auto Mode Workspace
        </p>
        <div className="flex items-center justify-between text-[#252821] dark:text-[#F5F1E8]">
          <span className="text-[#77786F] dark:text-[#A7A9B1]">Active tasks</span>
          <span className="font-medium tabular-nums">{activeTaskCount}</span>
        </div>
        <div className="flex items-center justify-between text-[#252821] dark:text-[#F5F1E8]">
          <span className="text-[#77786F] dark:text-[#A7A9B1]">Reminders</span>
          <span className="font-medium tabular-nums">{activeReminderCount}</span>
        </div>
        <div className="flex items-center justify-between text-[#252821] dark:text-[#F5F1E8]">
          <span className="text-[#77786F] dark:text-[#A7A9B1]">Daily goal</span>
          <span className="font-medium tabular-nums">{dailyGoal} tasks</span>
        </div>
        {userMemory.length > 0 && (
          <div className="pt-2 mt-2 border-t border-[#E4DED3]/70 dark:border-[#303541] flex items-center justify-between gap-2">
            <span className="text-[#77786F] dark:text-[#A7A9B1] truncate">
              Preferences ({userMemory.length})
            </span>
            <button
              type="button"
              onClick={handleClearMemory}
              className="text-[11px] text-[#9B8054] dark:text-[#C6A66B] hover:underline whitespace-nowrap shrink-0"
            >
              Reset
            </button>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <div className="relative flex h-[calc(100dvh-7.5rem)] sm:h-[calc(100dvh-8.5rem)] min-h-[500px] editorial-surface rounded-2xl overflow-hidden">
      {/* Desktop Conversation Sidebar */}
      <aside className="hidden lg:flex w-64 shrink-0 flex-col bg-[#ECE8DF]/55 dark:bg-[#171B24]/85 border-r border-[#E4DED3] dark:border-[#303541]">
        {sidebarContent}
      </aside>

      {/* Mobile Conversation Drawer */}
      <AnimatePresence>
        {mobileDrawerOpen && (
          <>
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobileDrawerOpen(false)}
              className="lg:hidden absolute inset-0 z-20 bg-[#10131A]/45 backdrop-blur-xs"
            />
            <motion.aside
              initial={{ x: -260 }}
              animate={{ x: 0 }}
              exit={{ x: -260 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="lg:hidden absolute inset-y-0 left-0 z-30 w-64 bg-[#F5F2EC] dark:bg-[#171B24] border-r border-[#E4DED3] dark:border-[#303541] flex flex-col"
            >
              <div className="px-4 py-3 border-b border-[#E4DED3] dark:border-[#303541] flex items-center justify-between">
                <span className="font-editorial text-sm font-medium text-[#252821] dark:text-[#F5F1E8]">
                  Conversations
                </span>
                <button
                  type="button"
                  onClick={() => setMobileDrawerOpen(false)}
                  aria-label="Close conversation sidebar"
                  className="p-1.5 text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] rounded-md"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex-1 overflow-hidden">{sidebarContent}</div>
            </motion.aside>
          </>
        )}
      </AnimatePresence>

      {/* Main Chat & Voice Pane */}
      <div className="flex-1 min-w-0 flex flex-col bg-[#FFFEFA] dark:bg-[#1D2330]">
        {/* Editorial Header with Auto Mode Status & Voice Controls */}
        <div className="px-4 sm:px-6 py-3.5 border-b border-[#E4DED3] dark:border-[#303541] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileDrawerOpen(true)}
              aria-label="Open conversations sidebar"
              className="lg:hidden min-h-[36px] min-w-[36px] flex items-center justify-center text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg"
            >
              <PanelLeft className="w-4 h-4" />
            </button>
            <FocnexMonogram className="w-9 h-9" />
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8] truncate leading-tight">
                  Focnex AI
                </h2>

                {/* 3-State Auto Mode Indicator (ONLINE / OFFLINE / CONNECTING) */}
                <span
                  role="status"
                  aria-live="polite"
                  className={`inline-flex items-center gap-1.5 px-2 py-0.5 text-[11px] font-medium rounded-md border whitespace-nowrap ${
                    connectionMode === 'ONLINE'
                      ? 'bg-[#829080]/15 dark:bg-[#7189A8]/18 text-[#252821] dark:text-[#F5F1E8] border-[#829080]/35 dark:border-[#7189A8]/40'
                      : connectionMode === 'CONNECTING'
                      ? 'bg-[#ECE8DF] dark:bg-[#171B24] text-[#77786F] dark:text-[#A7A9B1] border-[#E4DED3] dark:border-[#303541]'
                      : 'bg-[#9B8054]/15 dark:bg-[#C6A66B]/15 text-[#9B8054] dark:text-[#C6A66B] border-[#9B8054]/35 dark:border-[#C6A66B]/35'
                  }`}
                >
                  {connectionMode === 'ONLINE' ? (
                    <Wifi className="w-3 h-3 text-[#829080] dark:text-[#C6A66B]" />
                  ) : connectionMode === 'CONNECTING' ? (
                    <Loader2 className="w-3 h-3 animate-spin" />
                  ) : (
                    <WifiOff className="w-3 h-3" />
                  )}
                  <span>
                    {connectionMode === 'ONLINE'
                      ? 'Online · Gemini'
                      : connectionMode === 'CONNECTING'
                      ? 'Connecting...'
                      : 'Offline · Local Mode'}
                  </span>
                </span>
              </div>
              <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] truncate tabular-nums">
                Auto Voice Assistant · {activeTaskCount} tasks · {activeReminderCount} reminders
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {/* Voice Language Selector */}
            <label className="sr-only" htmlFor="focnex-voice-lang">
              Voice language
            </label>
            <div className="relative inline-flex items-center">
              <Globe className="w-3.5 h-3.5 text-[#77786F] dark:text-[#A7A9B1] absolute left-2.5 pointer-events-none" />
              <select
                id="focnex-voice-lang"
                value={voicePrefs.voiceLang}
                onChange={(e) =>
                  setVoicePrefs((prev) => ({ ...prev, voiceLang: e.target.value }))
                }
                aria-label="Voice recognition and speech language"
                className="min-h-[34px] pl-7 pr-2 py-1 text-xs font-medium bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
              >
                {SUPPORTED_VOICE_LANGUAGES.map((lang) => (
                  <option key={lang.code} value={lang.code}>
                    {lang.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Spoken Response Toggle (TTS Auto-Speak) + Speed Selector */}
            {ttsSupported && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    if (isSpeaking && voicePrefs.autoSpeak) handleStopSpeaking();
                    setVoicePrefs((prev) => ({ ...prev, autoSpeak: !prev.autoSpeak }));
                  }}
                  aria-pressed={voicePrefs.autoSpeak}
                  title={voicePrefs.autoSpeak ? 'Spoken replies enabled' : 'Spoken replies muted'}
                  className={`min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-lg border transition-colors whitespace-nowrap ${
                    voicePrefs.autoSpeak
                      ? 'bg-[#9B8054]/14 dark:bg-[#C6A66B]/16 text-[#252821] dark:text-[#F5F1E8] border-[#9B8054]/35 dark:border-[#C6A66B]/40'
                      : 'btn-editorial-secondary'
                  }`}
                >
                  {voicePrefs.autoSpeak ? (
                    <Volume2 className="w-3.5 h-3.5 text-[#9B8054] dark:text-[#C6A66B]" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                  <span className="hidden sm:inline">
                    {voicePrefs.autoSpeak ? 'Voice On' : 'Voice Off'}
                  </span>
                </button>

                <label className="sr-only" htmlFor="focnex-speech-rate">
                  Speaking speed
                </label>
                <select
                  id="focnex-speech-rate"
                  value={voicePrefs.speechRate}
                  onChange={(e) =>
                    setVoicePrefs((prev) => ({ ...prev, speechRate: Number(e.target.value) || 1.0 }))
                  }
                  aria-label="Voice speaking speed"
                  title="Speaking speed"
                  className="min-h-[34px] px-2 py-1 text-xs font-medium tabular-nums bg-[#F5F2EC] dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-lg focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B]"
                >
                  {SPEECH_RATE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </>
            )}

            {/* Active Speech Interrupt Control */}
            {isSpeaking && (
              <button
                type="button"
                onClick={handleStopSpeaking}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-semibold text-[#FFFEFA] bg-rose-700 hover:bg-rose-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Square className="w-3 h-3 fill-current" />
                Stop Speaking
              </button>
            )}

            {hiddenHistoryCount > 0 && (
              <button
                type="button"
                onClick={handleRestoreHistory}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] hover:bg-[#ECE8DF] dark:hover:bg-[#171B24] rounded-lg transition-colors whitespace-nowrap"
              >
                <History className="w-3.5 h-3.5" />
                History ({messages.length})
              </button>
            )}

            {visibleMessages.length > 0 && (
              <button
                type="button"
                disabled={sending}
                onClick={handleNewConversation}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium btn-editorial-secondary rounded-lg whitespace-nowrap disabled:opacity-50"
              >
                <SquarePen className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">New Chat</span>
              </button>
            )}

            {messages.length > 0 &&
              (confirmClear ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={clearing}
                    onClick={() => void handleConfirmClear()}
                    className="min-h-[34px] px-3 py-1.5 text-xs font-medium text-[#FFFEFA] bg-rose-700 hover:bg-rose-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    {clearing ? 'Clearing...' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    disabled={clearing}
                    onClick={() => setConfirmClear(false)}
                    className="min-h-[34px] px-2.5 py-1.5 text-xs font-medium btn-editorial-secondary rounded-lg whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClear(true)}
                  aria-label="Clear conversation history"
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] hover:text-rose-700 dark:hover:text-rose-400 hover:bg-[#ECE8DF]/70 dark:hover:bg-[#171B24] rounded-lg transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Clear</span>
                </button>
              ))}
          </div>
        </div>

        {/* Honest Auto-Mode Offline Banner (Local Commands Ready + Auto Recovery) */}
        {isOffline && (
          <div className="px-4 sm:px-6 py-2.5 bg-[#ECE8DF] dark:bg-[#171B24] border-b border-[#E4DED3] dark:border-[#303541] flex flex-wrap items-center justify-between gap-2 text-xs text-[#252821] dark:text-[#F5F1E8] shrink-0">
            <div className="flex items-start gap-2.5 min-w-0">
              <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-[#9B8054] dark:text-[#C6A66B]" />
              <div className="min-w-0">
                <p className="font-semibold">Offline Local Mode Active</p>
                <p className="text-[#77786F] dark:text-[#A7A9B1] break-words">
                  {connectionReason || 'No connection to Gemini.'} Local commands (tasks, Focus
                  timer, reminders, notes, navigation) work immediately and will auto-reconnect to
                  Gemini when online.
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Messages Stream */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-6 lg:px-8 py-6 space-y-5">
          {visibleMessages.length === 0 && !sending ? (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-2xl mx-auto py-4">
              <div className="w-40 h-24 rounded-xl overflow-hidden border border-[#E4DED3] dark:border-[#303541] mb-5 shadow-xs">
                <EditorialImage imageKey="aiAtelier" className="w-full h-full" />
              </div>

              <p className="text-[11px] uppercase tracking-[0.16em] text-[#9B8054] dark:text-[#C6A66B] font-medium">
                {isOffline ? 'Focnex AI · Offline Local Mode' : 'Focnex AI · Auto Voice Assistant'}
              </p>
              <h3 className="mt-1.5 font-editorial text-2xl sm:text-3xl font-medium text-[#252821] dark:text-[#F5F1E8] tracking-tight">
                How can we structure today, {firstName}?
              </h3>
              <p className="mt-2 text-sm text-[#77786F] dark:text-[#A7A9B1] leading-relaxed max-w-lg font-body">
                {isOffline
                  ? 'You are offline, so Focnex AI is running local commands directly on your workspace. Manage tasks, timers, reminders, notes, or navigate pages by voice or text.'
                  : 'Speak or type naturally. Focnex AI uses Gemini online for planning and intelligent answers, and switches automatically to local commands if your connection drops.'}
              </p>

              <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 w-full">
                {starterPrompts.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      disabled={sending}
                      onClick={() => void sendMessage(item.prompt)}
                      className="group text-left p-4 rounded-xl bg-[#F5F2EC]/75 dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] hover:border-[#9B8054] dark:hover:border-[#C6A66B] transition-colors disabled:opacity-50"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2 text-xs font-semibold text-[#252821] dark:text-[#F5F1E8]">
                          <Icon className="w-3.5 h-3.5 text-[#9B8054] dark:text-[#C6A66B] shrink-0" />
                          {item.label}
                        </span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-[#77786F] dark:text-[#A7A9B1] group-hover:text-[#9B8054] dark:group-hover:text-[#C6A66B] transition-colors shrink-0" />
                      </div>
                      <p className="mt-1.5 text-xs text-[#77786F] dark:text-[#A7A9B1] line-clamp-2 leading-relaxed font-body">
                        {item.prompt}
                      </p>
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="max-w-3xl mx-auto space-y-5">
              <AnimatePresence initial={false}>
                {visibleMessages.map((msg) => {
                  const isUser = msg.role === 'user';
                  const isThisSpeaking = isSpeaking && speakingMessageId === msg.messageId;
                  return (
                    <motion.div
                      key={msg.messageId}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className={`flex items-start gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      {!isUser && <FocnexMonogram className="w-7 h-7 sm:w-8 sm:h-8 mt-0.5" />}

                      <div
                        className={`group max-w-[86%] sm:max-w-[80%] rounded-2xl px-4 py-3.5 text-sm leading-relaxed break-words font-body ${
                          isUser
                            ? 'bg-[#252821] text-[#F5F2EC] dark:bg-[#C6A66B] dark:text-[#10131A] rounded-tr-sm'
                            : 'bg-[#F5F2EC]/80 dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541] rounded-tl-sm'
                        }`}
                      >
                        <div className="whitespace-pre-wrap">{msg.content}</div>

                        {!isUser && (
                          <div className="mt-3 pt-2.5 border-t border-[#E4DED3]/80 dark:border-[#303541] flex flex-wrap items-center justify-between gap-2 text-xs">
                            <div className="flex flex-wrap items-center gap-2 min-w-0">
                              {msg.actionSummary ? (
                                <span className="inline-flex items-center gap-1.5 text-[#829080] dark:text-[#C6A66B] font-medium">
                                  <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>{msg.actionSummary}</span>
                                </span>
                              ) : (
                                <span className="text-[#77786F] dark:text-[#A7A9B1]">
                                  Focnex AI
                                </span>
                              )}

                              {(msg.actionSummary.toLowerCase().includes('task') ||
                                msg.actionSummary.toLowerCase().includes('reminder') ||
                                msg.actionSummary.toLowerCase().includes('timer')) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onNavigate(
                                      msg.actionSummary.toLowerCase().includes('timer')
                                        ? 'focus'
                                        : msg.actionSummary.toLowerCase().includes('reminder')
                                        ? 'reminders'
                                        : 'tasks'
                                    )
                                  }
                                  className="text-[#9B8054] dark:text-[#C6A66B] font-medium hover:underline whitespace-nowrap shrink-0"
                                >
                                  Open in workspace
                                </button>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {ttsSupported && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isThisSpeaking) {
                                      handleStopSpeaking();
                                    } else {
                                      speakResponseText(msg.content, msg.messageId);
                                    }
                                  }}
                                  aria-label={isThisSpeaking ? 'Stop speaking' : 'Read response aloud'}
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] hover:bg-[#ECE8DF] dark:hover:bg-[#1D2330] rounded-md transition-colors whitespace-nowrap shrink-0"
                                >
                                  {isThisSpeaking ? (
                                    <>
                                      <Square className="w-3 h-3 text-rose-600 dark:text-rose-400 fill-current" />
                                      <span>Stop</span>
                                    </>
                                  ) : (
                                    <>
                                      <Volume2 className="w-3 h-3" />
                                      <span>Speak</span>
                                    </>
                                  )}
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => void handleCopy(msg.messageId, msg.content)}
                                aria-label="Copy response"
                                className="inline-flex items-center gap-1 px-2 py-1 text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] hover:bg-[#ECE8DF] dark:hover:bg-[#1D2330] rounded-md transition-colors whitespace-nowrap shrink-0"
                              >
                                {copiedId === msg.messageId ? (
                                  <>
                                    <Check className="w-3 h-3 text-[#829080] dark:text-[#C6A66B]" />
                                    <span>Copied</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3 h-3" />
                                    <span>Copy</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>
                        )}
                      </div>

                      {isUser && (
                        <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-[#ECE8DF] dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] flex items-center justify-center text-[#77786F] dark:text-[#A7A9B1] shrink-0 mt-0.5">
                          <UserIcon className="w-3.5 h-3.5" />
                        </div>
                      )}
                    </motion.div>
                  );
                })}
              </AnimatePresence>

              {/* Inline Delete Task Confirmation Cards */}
              {pendingDeletes.map((item) => (
                <motion.div
                  key={item.id}
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-start gap-3"
                >
                  <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-rose-500/12 border border-rose-500/30 flex items-center justify-center text-rose-700 dark:text-rose-400 shrink-0 mt-0.5">
                    <Trash2 className="w-3.5 h-3.5" />
                  </div>
                  <div className="max-w-[86%] sm:max-w-[80%] rounded-2xl rounded-tl-sm px-4 py-3.5 bg-rose-50/75 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-500/25 text-xs space-y-2.5">
                    {item.state === 'pending' ? (
                      <>
                        <div>
                          <p className="font-semibold text-rose-900 dark:text-rose-200">
                            Confirm task deletion
                          </p>
                          <p className="mt-1 text-rose-800/80 dark:text-rose-200/80">
                            Delete <span className="font-semibold">&ldquo;{item.title}&rdquo;</span> (
                            {item.category} · Due {item.dueDate})? This cannot be undone.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => void handleConfirmTaskDelete(item)}
                            className="min-h-[34px] px-3.5 py-1.5 text-xs font-semibold text-white bg-rose-700 hover:bg-rose-800 rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
                          >
                            {deletingId === item.id ? 'Deleting...' : 'Confirm Delete'}
                          </button>
                          <button
                            type="button"
                            disabled={deletingId === item.id}
                            onClick={() => handleCancelTaskDelete(item)}
                            className="min-h-[34px] px-3 py-1.5 text-xs font-medium btn-editorial-secondary rounded-lg whitespace-nowrap"
                          >
                            Cancel
                          </button>
                        </div>
                      </>
                    ) : item.state === 'deleted' ? (
                      <p className="text-[#829080] dark:text-[#C6A66B] font-medium">
                        Deleted &ldquo;{item.title}&rdquo;.
                      </p>
                    ) : (
                      <p className="text-[#77786F] dark:text-[#A7A9B1]">
                        Deletion cancelled — &ldquo;{item.title}&rdquo; was kept in your tasks.
                      </p>
                    )}
                  </div>
                </motion.div>
              ))}

              {/* Live Streaming Response / Composing Indicator */}
              {sending && (
                <motion.div
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="flex items-start gap-3"
                >
                  <FocnexMonogram className="w-7 h-7 sm:w-8 sm:h-8 mt-0.5" />

                  {streamingText ? (
                    <div className="max-w-[86%] sm:max-w-[80%] rounded-2xl rounded-tl-sm px-4 py-3.5 text-sm leading-relaxed break-words font-body bg-[#F5F2EC]/80 dark:bg-[#171B24] text-[#252821] dark:text-[#F5F1E8] border border-[#9B8054]/45 dark:border-[#C6A66B]/45">
                      <div className="whitespace-pre-wrap">
                        {streamingText}
                        <span className="inline-block w-1.5 h-4 ml-0.5 align-middle bg-[#9B8054] dark:bg-[#C6A66B]" />
                      </div>
                    </div>
                  ) : (
                    <div className="bg-[#F5F2EC]/80 dark:bg-[#171B24] border border-[#E4DED3] dark:border-[#303541] rounded-2xl rounded-tl-sm px-4 py-3.5 flex items-center gap-2">
                      <div className="flex items-center gap-1">
                        {[0, 1, 2].map((dot) => (
                          <motion.span
                            key={dot}
                            className="w-1.5 h-1.5 rounded-full bg-[#9B8054] dark:bg-[#C6A66B]"
                            animate={{ opacity: [0.3, 1, 0.3], y: [0, -2, 0] }}
                            transition={{
                              duration: 0.9,
                              repeat: Infinity,
                              delay: dot * 0.16,
                              ease: 'easeInOut',
                            }}
                          />
                        ))}
                      </div>
                      <span className="text-xs text-[#77786F] dark:text-[#A7A9B1]">
                        {statusLabel}
                      </span>
                    </div>
                  )}
                </motion.div>
              )}
            </div>
          )}

          <div ref={scrollEndRef} />
        </div>

        {/* Inline Suggested Prompts Strip */}
        {visibleMessages.length > 0 && (
          <div className="px-4 sm:px-6 py-2.5 border-t border-[#E4DED3]/80 dark:border-[#303541] flex items-center gap-2 overflow-x-auto shrink-0 bg-[#F5F2EC]/40 dark:bg-[#171B24]/40">
            {starterPrompts.map((item) => (
              <button
                key={item.label}
                type="button"
                disabled={sending}
                onClick={() => void sendMessage(item.prompt)}
                className="px-3 py-1.5 text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] bg-[#FFFEFA] dark:bg-[#1D2330] border border-[#E4DED3] dark:border-[#303541] hover:border-[#9B8054] dark:hover:border-[#C6A66B] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        {/* Live Recognized Speech Preview Strip */}
        <AnimatePresence>
          {listening && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              className="px-4 sm:px-6 py-2.5 border-t border-[#9B8054]/35 dark:border-[#C6A66B]/35 bg-[#9B8054]/10 dark:bg-[#C6A66B]/10 shrink-0"
            >
              <div className="max-w-3xl mx-auto flex items-center justify-between gap-3 text-xs">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="flex items-end gap-0.5 h-3.5 shrink-0" aria-hidden="true">
                    {[0, 1, 2, 3].map((bar) => (
                      <motion.span
                        key={bar}
                        className="w-0.5 rounded-full bg-[#9B8054] dark:bg-[#C6A66B]"
                        animate={{ height: ['35%', '100%', '45%'] }}
                        transition={{
                          duration: 0.75,
                          repeat: Infinity,
                          delay: bar * 0.14,
                          ease: 'easeInOut',
                        }}
                      />
                    ))}
                  </div>
                  <span className="font-medium text-[#252821] dark:text-[#F5F1E8] truncate">
                    {liveTranscript || 'Listening — speak your request clearly...'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={stopVoiceInput}
                  className="px-2.5 py-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300 bg-rose-500/12 border border-rose-500/30 rounded-md whitespace-nowrap shrink-0"
                >
                  Stop
                </button>
              </div>
            </motion.div>
          )}
        </AnimatePresence>

        {/* Error & Voice Notice */}
        {(error || voiceError) && (
          <div className="px-4 sm:px-6 pt-2.5 shrink-0">
            <div className="max-w-3xl mx-auto px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl flex items-start justify-between gap-2 break-words">
              <div className="flex items-start gap-2 min-w-0">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{error || voiceError}</span>
              </div>
              <button
                type="button"
                onClick={() => {
                  setError('');
                  setVoiceError('');
                }}
                aria-label="Dismiss notice"
                className="p-0.5 opacity-75 hover:opacity-100 shrink-0"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>
        )}

        {/* Active Background Operations Progress Strip */}
        {bgOps.length > 0 && (
          <div className="px-4 sm:px-6 py-2 border-t border-[#E4DED3]/80 dark:border-[#303541] bg-[#F5F2EC]/70 dark:bg-[#171B24]/70 shrink-0">
            <div className="max-w-3xl mx-auto flex flex-wrap items-center justify-between gap-2 text-xs">
              <div className="flex flex-wrap items-center gap-3 min-w-0">
                {bgOps.map((op) => (
                  <span
                    key={op.id}
                    className={`inline-flex items-center gap-1.5 font-medium ${
                      op.status === 'failed'
                        ? 'text-rose-700 dark:text-rose-400'
                        : op.status === 'completed'
                        ? 'text-[#829080] dark:text-[#C6A66B]'
                        : 'text-[#252821] dark:text-[#F5F1E8]'
                    }`}
                  >
                    {op.status === 'pending' ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-[#9B8054] dark:text-[#C6A66B]" />
                    ) : op.status === 'completed' ? (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    ) : (
                      <AlertCircle className="w-3.5 h-3.5" />
                    )}
                    <span className="truncate max-w-[220px]">{op.label}</span>
                  </span>
                ))}
              </div>
              {bgOps.some((op) => op.status === 'failed') && (
                <button
                  type="button"
                  onClick={() => setBgOps((prev) => prev.filter((o) => o.status !== 'failed'))}
                  className="text-[11px] text-[#77786F] dark:text-[#A7A9B1] hover:underline whitespace-nowrap shrink-0"
                >
                  Dismiss
                </button>
              )}
            </div>
          </div>
        )}

        {/* Modern Editorial Voice & Text Composer */}
        <form
          onSubmit={handleSubmit}
          className="p-3.5 sm:p-4 border-t border-[#E4DED3] dark:border-[#303541] bg-[#ECE8DF]/40 dark:bg-[#171B24]/75 shrink-0"
        >
          <div className="max-w-3xl mx-auto space-y-2">
            <div className="flex items-end gap-2">
              <div className="relative shrink-0">
                {listening && (
                  <motion.span
                    aria-hidden="true"
                    className="absolute inset-0 rounded-xl border-2 border-[#9B8054] dark:border-[#C6A66B]"
                    animate={{ scale: [1, 1.18, 1], opacity: [0.8, 0, 0.8] }}
                    transition={{ duration: 1.4, repeat: Infinity, ease: 'easeInOut' }}
                  />
                )}
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={toggleVoiceInput}
                  disabled={sending}
                  aria-label={listening ? 'Stop voice listening' : 'Start voice listening'}
                  title={
                    !sttSupported
                      ? 'Voice input not supported in this browser'
                      : listening
                      ? 'Stop listening'
                      : 'Speak to Focnex AI'
                  }
                  className={`relative min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border transition-colors disabled:opacity-50 ${
                    listening
                      ? 'bg-[#9B8054] dark:bg-[#C6A66B] text-[#FFFEFA] dark:text-[#10131A] border-[#9B8054] dark:border-[#C6A66B]'
                      : !sttSupported
                      ? 'bg-[#ECE8DF]/60 dark:bg-[#171B24] text-[#77786F]/60 dark:text-[#A7A9B1]/50 border-[#E4DED3] dark:border-[#303541]'
                      : 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#77786F] dark:text-[#A7A9B1] border-[#E4DED3] dark:border-[#303541] hover:border-[#9B8054] dark:hover:border-[#C6A66B] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
                  }`}
                >
                  {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                </motion.button>
              </div>

              <textarea
                rows={1}
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void sendMessage();
                  }
                }}
                placeholder={
                  listening
                    ? 'Listening... speak naturally'
                    : isOffline
                    ? 'Offline Mode — try "Start 25m focus timer", "Summarize my productivity", or "Add task..."'
                    : 'Talk or type naturally — ask a question, set a reminder, or plan your day...'
                }
                maxLength={4000}
                disabled={sending}
                className="flex-1 min-w-0 min-h-[44px] max-h-32 px-3.5 py-2.5 text-sm bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] placeholder:text-[#77786F]/70 dark:placeholder:text-[#A7A9B1]/60 border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B] resize-none disabled:opacity-60 font-body"
              />

              {sending ? (
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="button"
                  onClick={handleCancelGeneration}
                  aria-label="Cancel response"
                  className="min-h-[44px] min-w-[44px] px-4 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-[#FFFEFA] bg-rose-700 hover:bg-rose-800 rounded-xl transition-colors shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span className="hidden sm:inline">Stop</span>
                </motion.button>
              ) : (
                <motion.button
                  whileTap={{ scale: 0.97 }}
                  type="submit"
                  disabled={!input.trim()}
                  aria-label="Send message"
                  className="min-h-[44px] min-w-[44px] px-4 inline-flex items-center justify-center gap-1.5 text-xs font-semibold btn-editorial-primary rounded-xl disabled:opacity-45 shrink-0"
                >
                  <Send className="w-4 h-4" />
                  <span className="hidden sm:inline">Send</span>
                </motion.button>
              )}
            </div>

            {/* Subtle Voice Behavior Footer */}
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#77786F] dark:text-[#A7A9B1] px-0.5">
              <span>
                {isOffline
                  ? 'Auto Mode: Local command execution active · Reconnects automatically when online'
                  : 'Auto Mode: Gemini online · Automatic offline fallback if connection drops'}
              </span>
              {sttSupported && (
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={voicePrefs.autoSendVoice}
                    onChange={(e) =>
                      setVoicePrefs((prev) => ({ ...prev, autoSendVoice: e.target.checked }))
                    }
                    className="rounded border-[#E4DED3] dark:border-[#303541] accent-[#9B8054] dark:accent-[#C6A66B]"
                  />
                  <span>Auto-send voice</span>
                </label>
              )}
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
