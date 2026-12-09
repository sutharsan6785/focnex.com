import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  History,
  Lightbulb,
  ListChecks,
  MessageSquare,
  Mic,
  MicOff,
  PanelLeft,
  Send,
  SquarePen,
  Trash2,
  User as UserIcon,
  WifiOff,
  X,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  AiMessageItem,
  AiProposedAction,
  Category,
  NavSection,
  ReminderFormInput,
  ReminderItem,
  TaskFormInput,
  TaskItem,
  UserMode,
} from '../types';
import { formatDisplayTime, getTodayInTimezone } from '../utils/datetime';
import { EditorialImage } from './EditorialImage';

interface AssistantViewProps {
  userMode: UserMode;
  messages: AiMessageItem[];
  tasks: TaskItem[];
  reminders: ReminderItem[];
  userName: string;
  roleTitle?: string;
  dailyGoal?: number;
  timezone: string;
  onSaveMessage: (role: 'user' | 'assistant', content: string, actionSummary?: string) => Promise<void>;
  onClearMessages: () => Promise<void>;
  onCreateTask: (input: TaskFormInput) => Promise<string | void>;
  onUpdateTask: (taskId: string, updates: Partial<TaskFormInput>) => Promise<void>;
  onCompleteTask: (task: TaskItem) => Promise<void>;
  onDeleteTask: (task: TaskItem) => Promise<void>;
  onCreateReminder: (input: ReminderFormInput) => Promise<void>;
  onNavigate: (section: NavSection) => void;
}

interface SpeechRecognitionResultEvent {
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

const STARTER_PROMPTS = [
  {
    label: 'Plan my day',
    prompt: 'Plan a realistic focused schedule for today using my current tasks, calendar, and daily goal.',
    icon: CalendarClock,
  },
  {
    label: 'Analyze productivity',
    prompt: 'Analyze my productivity right now, including completion rate, overdue tasks, and recommendations.',
    icon: BarChart3,
  },
  {
    label: 'Summarize tasks',
    prompt: 'Summarize my completed and pending tasks and highlight what I should focus on first.',
    icon: ListChecks,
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

function FocusMonogram({ className = 'w-7 h-7' }: { className?: string }) {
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
  timezone,
  onSaveMessage,
  onClearMessages,
  onCreateTask,
  onUpdateTask,
  onCompleteTask,
  onDeleteTask,
  onCreateReminder,
  onNavigate,
}: AssistantViewProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [statusLabel, setStatusLabel] = useState('Focus AI is composing...');
  const [error, setError] = useState('');
  const [voiceError, setVoiceError] = useState('');
  const [listening, setListening] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [sessionStartIndex, setSessionStartIndex] = useState<number>(0);
  const [sessionEndIndex, setSessionEndIndex] = useState<number | null>(null);
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [pendingDeletes, setPendingDeletes] = useState<PendingTaskDeletion[]>([]);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isBrowserOnline, setIsBrowserOnline] = useState<boolean>(
    () => (typeof navigator !== 'undefined' ? navigator.onLine : true)
  );
  const [aiConfigured, setAiConfigured] = useState<boolean | null>(null);

  const scrollEndRef = useRef<HTMLDivElement | null>(null);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const abortRef = useRef<AbortController | null>(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    ('SpeechRecognition' in window || 'webkitSpeechRecognition' in window);

  // Derive natural conversation threads from saved message history (splits on >30min pauses or every 10 exchanges)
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

  useEffect(() => {
    const checkHealth = () => {
      fetch('/api/ai/health')
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { aiConfigured?: boolean } | null) => {
          setAiConfigured(Boolean(data?.aiConfigured));
        })
        .catch(() => {
          setAiConfigured(null);
        });
    };

    const handleOnline = () => {
      setIsBrowserOnline(true);
      setError('');
      checkHealth();
    };
    const handleOffline = () => {
      setIsBrowserOnline(false);
    };

    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    checkHealth();

    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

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

  const toggleVoiceInput = () => {
    setVoiceError('');
    if (!speechSupported) {
      setVoiceError('Voice input is not supported in this browser. Try Chrome, Edge, or Safari.');
      return;
    }

    if (listening && recognitionRef.current) {
      recognitionRef.current.stop();
      setListening(false);
      return;
    }

    try {
      const win = window as unknown as Record<string, new () => SpeechRecognitionInstance>;
      const SpeechCtor = win.SpeechRecognition || win.webkitSpeechRecognition;
      const recognition = new SpeechCtor();
      recognition.continuous = false;
      recognition.interimResults = true;
      recognition.lang = navigator.language || 'en-US';

      recognition.onresult = (event) => {
        let transcript = '';
        for (let i = 0; i < event.results.length; i++) {
          transcript += event.results[i][0].transcript;
        }
        setInput(transcript.trimStart());
      };

      recognition.onerror = (ev) => {
        setListening(false);
        if (ev.error === 'not-allowed') {
          setVoiceError('Microphone permission was denied. Allow microphone access in browser settings.');
        } else if (ev.error && ev.error !== 'no-speech' && ev.error !== 'aborted') {
          setVoiceError(`Voice recognition error: ${ev.error}`);
        }
      };

      recognition.onend = () => {
        setListening(false);
      };

      recognitionRef.current = recognition;
      setListening(true);
      recognition.start();
    } catch {
      setListening(false);
      setVoiceError('Unable to start microphone input.');
    }
  };

  const executeActions = async (actions: AiProposedAction[]): Promise<string> => {
    if (!actions || actions.length === 0) return '';
    const summaries: string[] = [];

    for (const action of actions) {
      if (action.type === 'create_task') {
        await onCreateTask(action.payload);
        summaries.push(`Task created: "${action.payload.title}" (${action.payload.dueDate})`);
      } else if (action.type === 'update_task') {
        await onUpdateTask(action.payload.taskId, action.payload.updates);
        const label = action.payload.updates.title || action.payload.originalTitle;
        summaries.push(`Task updated: "${label}"`);
      } else if (action.type === 'complete_task') {
        const target = tasks.find((t) => t.taskId === action.payload.taskId);
        if (target && target.status !== 'completed') {
          await onCompleteTask(target);
          summaries.push(`Task completed: "${target.title}"`);
        }
      } else if (action.type === 'delete_task_confirmation') {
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
        summaries.push(`Awaiting confirmation to delete "${action.payload.title}"`);
      } else if (action.type === 'create_reminder') {
        await onCreateReminder({
          title: action.payload.title,
          description: action.payload.description,
          date: action.payload.date,
          time: action.payload.time,
          timezone,
          taskId: '',
          category: action.payload.category,
          repeatType: action.payload.repeatType,
          notificationType: 'Both',
          status: 'scheduled',
          notificationEnabled: true,
        });
        summaries.push(
          `Reminder scheduled: "${action.payload.title}" (${action.payload.date} ${formatDisplayTime(action.payload.time)})`
        );
      }
    }

    return summaries.join(' · ');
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
      await onSaveMessage(
        'assistant',
        `Deleted "${item.title}" from your workspace.`,
        `Task deleted: "${item.title}"`
      );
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

  const sendMessage = async (textOverride?: string) => {
    const trimmed = (textOverride ?? input).trim();
    if (!trimmed || sending) return;

    if (!isBrowserOnline) {
      setError(
        'You are offline. Focus AI requires an internet connection. Your local tasks, reminders, and calendar remain fully usable.'
      );
      return;
    }

    // If user was viewing an older archived slice, reopen live tail before appending
    if (sessionEndIndex !== null) {
      setSessionEndIndex(null);
    }

    setError('');
    setVoiceError('');
    setInput('');
    setSending(true);
    setStreamingText('');
    setStatusLabel('Focus AI is composing...');

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const historySnapshot = visibleMessages.slice(-16).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      await onSaveMessage('user', trimmed, '');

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
        const errData = (await resp.json().catch(() => ({}))) as { error?: string };
        setError(errData.error || `Focus AI request failed (HTTP ${resp.status}).`);
        return;
      }

      if (contentType.includes('text/event-stream') && resp.body) {
        const reader = resp.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let finalReply = '';
        let finalActions: AiProposedAction[] = [];
        let streamError = '';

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
                streamError = payload.error || 'Focus AI encountered an error while responding.';
              }
            } catch {
              // Ignore partial or malformed SSE line
            }
          }
        }

        if (streamError) {
          setError(streamError);
          return;
        }

        const actionSummary = await executeActions(finalActions);
        const replyContent =
          finalReply.trim() ||
          (actionSummary ? `Done. ${actionSummary}` : 'I processed your request.');

        setStreamingText('');
        await onSaveMessage('assistant', replyContent, actionSummary);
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
        const actionSummary = await executeActions(data.actions || []);
        const replyContent =
          (data.reply || '').trim() ||
          (actionSummary ? `Done. ${actionSummary}` : 'I processed your request.');
        await onSaveMessage('assistant', replyContent, actionSummary);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (!navigator.onLine) {
        setIsBrowserOnline(false);
        setError(
          'Connection lost. Focus AI requires an internet connection, while your local tasks and reminders remain available.'
        );
      } else {
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to reach Focus AI right now. Please check your connection and try again.'
        );
      }
    } finally {
      setSending(false);
      setStreamingText('');
      abortRef.current = null;
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void sendMessage();
  };

  const handleConfirmClear = async () => {
    setClearing(true);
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

  const sidebarContent = (
    <div className="flex flex-col h-full">
      {/* Atelier Header Visual */}
      <div className="p-4 border-b border-[#E4DED3] dark:border-[#303541]">
        <div className="relative h-24 rounded-lg overflow-hidden mb-3.5 border border-[#E4DED3] dark:border-[#303541]">
          <EditorialImage
            imageKey="aiAtelier"
            className="w-full h-full"
            hoverZoom
          />
          <div className="absolute inset-0 bg-gradient-to-t from-[#10131A]/70 via-[#10131A]/15 to-transparent" />
          <div className="absolute bottom-2.5 left-3 right-3 flex items-end justify-between">
            <span className="font-editorial text-sm font-medium text-[#F5F1E8] tracking-tight">
              Focus Atelier
            </span>
            <span className="text-[10px] uppercase tracking-[0.14em] text-[#C6A66B] font-medium">
              Live Context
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
            Your conversation history will appear here once you ask Focus AI a question.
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
          Connected Workspace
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

      {/* Main Chat Pane */}
      <div className="flex-1 min-w-0 flex flex-col bg-[#FFFEFA] dark:bg-[#1D2330]">
        {/* Editorial Header */}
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
            <FocusMonogram className="w-9 h-9" />
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2 className="font-editorial text-lg font-medium text-[#252821] dark:text-[#F5F1E8] truncate leading-tight">
                  Focus AI
                </h2>
                <span
                  className={`text-xs font-medium whitespace-nowrap ${
                    !isBrowserOnline
                      ? 'text-[#9B8054] dark:text-[#C6A66B]'
                      : aiConfigured === false
                      ? 'text-rose-700 dark:text-rose-400'
                      : 'text-[#829080] dark:text-[#7189A8]'
                  }`}
                >
                  · {!isBrowserOnline ? 'Offline' : aiConfigured === false ? 'Unavailable' : 'Ready'}
                </span>
              </div>
              <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] truncate tabular-nums">
                Personal Productivity Assistant · {activeTaskCount} active tasks · {activeReminderCount} reminders
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            {hiddenHistoryCount > 0 && (
              <button
                type="button"
                onClick={handleRestoreHistory}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] hover:bg-[#ECE8DF] dark:hover:bg-[#171B24] rounded-lg transition-colors whitespace-nowrap"
              >
                <History className="w-3.5 h-3.5" />
                Full History ({messages.length})
              </button>
            )}

            {visibleMessages.length > 0 && (
              <button
                type="button"
                disabled={sending}
                onClick={handleNewConversation}
                className="min-h-[34px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium btn-editorial-secondary rounded-lg whitespace-nowrap disabled:opacity-50"
              >
                <SquarePen className="w-3.5 h-3.5" />
                New Chat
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
                    {clearing ? 'Clearing...' : 'Confirm Clear'}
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
                  className="min-h-[34px] inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] hover:text-rose-700 dark:hover:text-rose-400 hover:bg-[#ECE8DF]/70 dark:hover:bg-[#171B24] rounded-lg transition-colors whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Clear
                </button>
              ))}
          </div>
        </div>

        {/* Honest Offline Banner */}
        {!isBrowserOnline && (
          <div className="px-4 sm:px-6 py-3 bg-[#ECE8DF] dark:bg-[#171B24] border-b border-[#E4DED3] dark:border-[#303541] flex items-start gap-2.5 text-xs text-[#252821] dark:text-[#F5F1E8] shrink-0">
            <WifiOff className="w-4 h-4 shrink-0 mt-0.5 text-[#9B8054] dark:text-[#C6A66B]" />
            <div className="space-y-0.5">
              <p className="font-semibold">You are currently offline</p>
              <p className="text-[#77786F] dark:text-[#A7A9B1]">
                Focus AI requires an internet connection to generate responses. Your tasks,
                reminders, calendar, and Focus Mode remain fully available locally.
              </p>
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
                Personal Productivity Assistant
              </p>
              <h3 className="mt-1.5 font-editorial text-2xl sm:text-3xl font-medium text-[#252821] dark:text-[#F5F1E8] tracking-tight">
                How can we structure today, {firstName}?
              </h3>
              <p className="mt-2 text-sm text-[#77786F] dark:text-[#A7A9B1] leading-relaxed max-w-lg font-body">
                Ask Focus AI to create, edit, search, complete, or tidy up tasks, schedule
                reminders, review your calendar, or plan a calm, realistic schedule.
              </p>

              <div className="mt-7 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 w-full">
                {STARTER_PROMPTS.map((item) => {
                  const Icon = item.icon;
                  return (
                    <button
                      key={item.label}
                      type="button"
                      disabled={sending || !isBrowserOnline}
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
                  return (
                    <motion.div
                      key={msg.messageId}
                      initial={{ opacity: 0, y: 8 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className={`flex items-start gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                    >
                      {!isUser && <FocusMonogram className="w-7 h-7 sm:w-8 sm:h-8 mt-0.5" />}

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
                                  Focus AI
                                </span>
                              )}

                              {(msg.actionSummary.toLowerCase().includes('task') ||
                                msg.actionSummary.toLowerCase().includes('reminder')) && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    onNavigate(
                                      msg.actionSummary.toLowerCase().includes('reminder')
                                        ? 'reminders'
                                        : 'tasks'
                                    )
                                  }
                                  className="text-[#9B8054] dark:text-[#C6A66B] font-medium hover:underline whitespace-nowrap shrink-0"
                                >
                                  View in workspace
                                </button>
                              )}
                            </div>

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
                  <FocusMonogram className="w-7 h-7 sm:w-8 sm:h-8 mt-0.5" />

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
            {STARTER_PROMPTS.map((item) => (
              <button
                key={item.label}
                type="button"
                disabled={sending || !isBrowserOnline}
                onClick={() => void sendMessage(item.prompt)}
                className="px-3 py-1.5 text-xs font-medium text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] bg-[#FFFEFA] dark:bg-[#1D2330] border border-[#E4DED3] dark:border-[#303541] hover:border-[#9B8054] dark:hover:border-[#C6A66B] rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
              >
                {item.label}
              </button>
            ))}
          </div>
        )}

        {/* Error & Voice Notice */}
        {(error || voiceError) && (
          <div className="px-4 sm:px-6 pt-2.5 shrink-0">
            <div className="px-3.5 py-2.5 text-xs text-rose-800 dark:text-rose-200 bg-rose-50/80 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 rounded-xl flex items-start gap-2 break-words">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error || voiceError}</span>
            </div>
          </div>
        )}

        {/* Modern Editorial Composer */}
        <form
          onSubmit={handleSubmit}
          className="p-3.5 sm:p-4 border-t border-[#E4DED3] dark:border-[#303541] bg-[#ECE8DF]/40 dark:bg-[#171B24]/75 shrink-0"
        >
          <div className="max-w-3xl mx-auto flex items-end gap-2">
            <button
              type="button"
              onClick={toggleVoiceInput}
              disabled={sending || !isBrowserOnline}
              aria-label={listening ? 'Stop voice input' : 'Start voice input'}
              title={listening ? 'Stop listening' : 'Voice input'}
              className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border transition-colors shrink-0 disabled:opacity-50 ${
                listening
                  ? 'bg-rose-700 text-white border-rose-600'
                  : 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#77786F] dark:text-[#A7A9B1] border-[#E4DED3] dark:border-[#303541] hover:border-[#9B8054] dark:hover:border-[#C6A66B] hover:text-[#252821] dark:hover:text-[#F5F1E8]'
              }`}
            >
              {listening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </button>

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
                !isBrowserOnline
                  ? 'Offline — connect to the internet to chat with Focus AI'
                  : listening
                  ? 'Listening... speak your request'
                  : 'Ask Focus AI to plan your day, manage tasks, or set reminders...'
              }
              maxLength={4000}
              disabled={sending || !isBrowserOnline}
              className="flex-1 min-w-0 min-h-[44px] max-h-32 px-3.5 py-2.5 text-sm bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] placeholder:text-[#77786F]/70 dark:placeholder:text-[#A7A9B1]/60 border border-[#E4DED3] dark:border-[#303541] rounded-xl focus:outline-none focus:border-[#9B8054] dark:focus:border-[#C6A66B] resize-none disabled:opacity-60 font-body"
            />

            <motion.button
              whileTap={{ scale: 0.97 }}
              type="submit"
              disabled={sending || !isBrowserOnline || !input.trim()}
              aria-label="Send message"
              className="min-h-[44px] min-w-[44px] px-4 inline-flex items-center justify-center gap-1.5 text-xs font-semibold btn-editorial-primary rounded-xl disabled:opacity-45 shrink-0"
            >
              <Send className="w-4 h-4" />
              <span className="hidden sm:inline">Send</span>
            </motion.button>
          </div>
        </form>
      </div>
    </div>
  );
}
