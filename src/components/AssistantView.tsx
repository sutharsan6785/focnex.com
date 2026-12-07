import React, { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  ArrowUpRight,
  Bot,
  CalendarClock,
  CheckCircle2,
  CheckSquare,
  Lightbulb,
  ListChecks,
  Mic,
  MicOff,
  Send,
  Sparkles,
  Trash2,
  User as UserIcon,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  AiMessageItem,
  AiProposedAction,
  NavSection,
  ReminderFormInput,
  ReminderItem,
  TaskFormInput,
  TaskItem,
} from '../types';
import { formatDisplayTime, getTodayInTimezone } from '../utils/datetime';

interface AssistantViewProps {
  messages: AiMessageItem[];
  tasks: TaskItem[];
  reminders: ReminderItem[];
  userName: string;
  timezone: string;
  onSaveMessage: (role: 'user' | 'assistant', content: string, actionSummary?: string) => Promise<void>;
  onClearMessages: () => Promise<void>;
  onCreateTask: (input: TaskFormInput) => Promise<string | void>;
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

const STARTER_PROMPTS = [
  {
    label: 'Summarize my tasks',
    prompt: 'Summarize my active and completed tasks, highlighting what needs attention first.',
    icon: ListChecks,
  },
  {
    label: 'Plan my day',
    prompt: 'Build a realistic time-blocked schedule for my day based on my tasks and reminders.',
    icon: CalendarClock,
  },
  {
    label: 'Productivity tips',
    prompt: 'Analyze my current workload and give me 3 specific, actionable productivity suggestions.',
    icon: Lightbulb,
  },
  {
    label: 'Create a task',
    prompt: 'Create a high-priority Work task called "Review weekly milestones" due tomorrow at 10:00.',
    icon: CheckSquare,
  },
];

export function AssistantView({
  messages,
  tasks,
  reminders,
  userName,
  timezone,
  onSaveMessage,
  onClearMessages,
  onCreateTask,
  onCreateReminder,
  onNavigate,
}: AssistantViewProps) {
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [confirmClear, setConfirmClear] = useState(false);
  const [clearing, setClearing] = useState(false);

  // Voice input state
  const [listening, setListening] = useState(false);
  const [voiceError, setVoiceError] = useState('');
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  const scrollEndRef = useRef<HTMLDivElement | null>(null);

  const speechSupported =
    typeof window !== 'undefined' &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition
    );

  useEffect(() => {
    scrollEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  useEffect(() => {
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // Ignore cleanup errors
      }
    };
  }, []);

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

  const sendMessage = async (textOverride?: string) => {
    const trimmed = (textOverride ?? input).trim();
    if (!trimmed || sending) return;

    setError('');
    setVoiceError('');
    setInput('');
    setSending(true);

    try {
      const currentUser = auth.currentUser;
      if (!currentUser) {
        setError('Please sign in to chat with FocusAI.');
        return;
      }

      const historySnapshot = messages.slice(-12).map((m) => ({
        role: m.role,
        content: m.content,
      }));

      // Persist user message immediately to Firestore
      await onSaveMessage('user', trimmed, '');

      const idToken = await currentUser.getIdToken();
      const today = getTodayInTimezone(timezone);
      const currentTime = new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }).format(new Date());

      const resp = await fetch('/api/ai/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          message: trimmed,
          history: historySnapshot,
          context: {
            userName,
            timezone,
            today,
            currentTime,
            tasks: tasks.slice(0, 40).map((t) => ({
              title: t.title,
              status: t.status,
              priority: t.priority,
              category: t.category,
              dueDate: t.dueDate,
              dueTime: t.dueTime,
            })),
            reminders: reminders.slice(0, 40).map((r) => ({
              title: r.title,
              status: r.status,
              category: r.category,
              date: r.date,
              time: r.time,
              repeatType: r.repeatType,
            })),
          },
        }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        reply?: string;
        actions?: AiProposedAction[];
        error?: string;
      };

      if (!resp.ok) {
        setError(data.error || `AI request failed (${resp.status}).`);
        return;
      }

      const actionSummary = await executeActions(data.actions || []);
      const replyContent =
        (data.reply || '').trim() ||
        (actionSummary ? `Done! ${actionSummary}` : 'I processed your request.');

      await onSaveMessage('assistant', replyContent, actionSummary);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to reach the FocusAI backend. Please check your connection and try again.'
      );
    } finally {
      setSending(false);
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
      setConfirmClear(false);
    } finally {
      setClearing(false);
    }
  };

  const activeTaskCount = tasks.filter((t) => t.status !== 'completed').length;
  const activeReminderCount = reminders.filter((r) => r.status !== 'completed').length;

  return (
    <div className="flex flex-col h-[calc(100dvh-7.5rem)] sm:h-[calc(100dvh-8.5rem)] min-h-[480px] max-w-5xl mx-auto bg-white dark:bg-slate-900/80 dark:backdrop-blur-md border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
      {/* Assistant Header */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-9 h-9 rounded-xl accent-gradient flex items-center justify-center text-white shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
              FocusAI Personal Assistant
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate tabular-nums">
              Synced with {activeTaskCount} active tasks · {activeReminderCount} reminders
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          {messages.length > 0 && (
            confirmClear ? (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => void handleConfirmClear()}
                  className="min-h-[36px] px-3 py-1.5 text-xs font-medium text-white bg-red-600 hover:bg-red-700 rounded-lg transition-colors whitespace-nowrap"
                >
                  {clearing ? 'Clearing...' : 'Confirm Clear'}
                </button>
                <button
                  type="button"
                  disabled={clearing}
                  onClick={() => setConfirmClear(false)}
                  className="min-h-[36px] px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg transition-colors whitespace-nowrap"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmClear(true)}
                className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-red-600 dark:hover:text-red-400 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Clear Chat
              </button>
            )
          )}
        </div>
      </div>

      {/* Chat Messages Area */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-5 space-y-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center max-w-xl mx-auto py-6">
            <div className="w-12 h-12 rounded-2xl accent-gradient flex items-center justify-center text-white shadow-lg shadow-indigo-950/30 mb-4">
              <Bot className="w-6 h-6" />
            </div>
            <h3 className="text-base sm:text-lg font-semibold text-slate-900 dark:text-slate-100 font-display">
              How can I help you focus today, {userName.split(' ')[0]}?
            </h3>
            <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400 leading-relaxed">
              Ask me to summarize your tasks, plan your day, suggest productivity improvements, or
              create new tasks and reminders directly in Firestore.
            </p>

            <div className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-2.5 w-full">
              {STARTER_PROMPTS.map((item) => {
                const Icon = item.icon;
                return (
                  <button
                    key={item.label}
                    type="button"
                    disabled={sending}
                    onClick={() => void sendMessage(item.prompt)}
                    className="group text-left p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 hover:border-indigo-500/60 dark:hover:border-indigo-500/60 transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-800 dark:text-slate-200">
                        <Icon className="w-3.5 h-3.5 text-indigo-500 dark:text-indigo-400 shrink-0" />
                        {item.label}
                      </span>
                      <ArrowUpRight className="w-3.5 h-3.5 text-slate-400 group-hover:text-indigo-400 transition-colors shrink-0" />
                    </div>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 line-clamp-2">
                      {item.prompt}
                    </p>
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          <AnimatePresence initial={false}>
            {messages.map((msg) => {
              const isUser = msg.role === 'user';
              return (
                <motion.div
                  key={msg.messageId}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                  className={`flex items-start gap-2.5 sm:gap-3 ${isUser ? 'justify-end' : 'justify-start'}`}
                >
                  {!isUser && (
                    <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg accent-gradient flex items-center justify-center text-white shrink-0 mt-0.5">
                      <Bot className="w-4 h-4" />
                    </div>
                  )}

                  <div
                    className={`max-w-[85%] sm:max-w-[78%] rounded-2xl px-4 py-3 text-sm leading-relaxed break-words ${
                      isUser
                        ? 'accent-gradient text-white rounded-tr-sm'
                        : 'bg-slate-100 dark:bg-slate-800/80 text-slate-900 dark:text-slate-100 border border-slate-200/80 dark:border-slate-700/70 rounded-tl-sm'
                    }`}
                  >
                    <div className="whitespace-pre-wrap">{msg.content}</div>

                    {msg.actionSummary && (
                      <div className="mt-3 pt-2.5 border-t border-slate-200/80 dark:border-slate-700/80 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="inline-flex items-center gap-1.5 text-emerald-700 dark:text-emerald-400 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
                          <span>{msg.actionSummary}</span>
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            onNavigate(
                              msg.actionSummary.toLowerCase().includes('reminder')
                                ? 'reminders'
                                : 'tasks'
                            )
                          }
                          className="text-indigo-600 dark:text-indigo-400 font-medium hover:underline whitespace-nowrap shrink-0"
                        >
                          View in workspace
                        </button>
                      </div>
                    )}
                  </div>

                  {isUser && (
                    <div className="w-7 h-7 sm:w-8 sm:h-8 rounded-lg bg-slate-200 dark:bg-slate-800 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0 mt-0.5">
                      <UserIcon className="w-4 h-4" />
                    </div>
                  )}
                </motion.div>
              );
            })}
          </AnimatePresence>
        )}

        {/* Typing Animation Indicator */}
        {sending && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            className="flex items-start gap-3"
          >
            <div className="w-8 h-8 rounded-lg accent-gradient flex items-center justify-center text-white shrink-0">
              <Bot className="w-4 h-4" />
            </div>
            <div className="bg-slate-100 dark:bg-slate-800/80 border border-slate-200/80 dark:border-slate-700/70 rounded-2xl rounded-tl-sm px-4 py-3.5 flex items-center gap-1.5">
              {[0, 1, 2].map((dot) => (
                <motion.span
                  key={dot}
                  className="w-2 h-2 rounded-full bg-indigo-500 dark:bg-indigo-400"
                  animate={{ opacity: [0.3, 1, 0.3], y: [0, -3, 0] }}
                  transition={{
                    duration: 0.9,
                    repeat: Infinity,
                    delay: dot * 0.16,
                    ease: 'easeInOut',
                  }}
                />
              ))}
              <span className="ml-1.5 text-xs text-slate-500 dark:text-slate-400">
                FocusAI is thinking...
              </span>
            </div>
          </motion.div>
        )}

        <div ref={scrollEndRef} />
      </div>

      {/* Inline Quick Prompts Strip when conversation is active */}
      {messages.length > 0 && (
        <div className="px-4 sm:px-6 py-2 border-t border-slate-200/70 dark:border-slate-800/70 flex items-center gap-2 overflow-x-auto shrink-0">
          {STARTER_PROMPTS.map((item) => (
            <button
              key={item.label}
              type="button"
              disabled={sending}
              onClick={() => void sendMessage(item.prompt)}
              className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-800 rounded-lg transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}

      {/* Error & Voice Notice */}
      {(error || voiceError) && (
        <div className="px-4 sm:px-6 pt-2 shrink-0">
          <div className="px-3.5 py-2.5 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800/80 rounded-lg flex items-start gap-2 break-words">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>{error || voiceError}</span>
          </div>
        </div>
      )}

      {/* Composer Bar */}
      <form
        onSubmit={handleSubmit}
        className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 shrink-0"
      >
        <div className="flex items-end gap-2">
          <button
            type="button"
            onClick={toggleVoiceInput}
            disabled={sending}
            aria-label={listening ? 'Stop voice input' : 'Start voice input'}
            title={listening ? 'Stop listening' : 'Voice input'}
            className={`min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl border transition-colors shrink-0 ${
              listening
                ? 'bg-red-600 text-white border-red-500 animate-pulse'
                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800 hover:border-indigo-500'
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
              listening
                ? 'Listening... speak your request'
                : 'Ask FocusAI to plan your day, summarize tasks, or create a task...'
            }
            maxLength={4000}
            disabled={sending}
            className="flex-1 min-w-0 min-h-[44px] max-h-32 px-3.5 py-2.5 text-sm bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 border border-slate-200 dark:border-slate-800 rounded-xl focus:outline-none focus:ring-2 focus:ring-indigo-500/30 focus:border-indigo-500 resize-none"
          />

          <motion.button
            whileTap={{ scale: 0.96 }}
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send message"
            className="min-h-[44px] min-w-[44px] px-4 inline-flex items-center justify-center gap-1.5 text-xs font-semibold text-white accent-gradient rounded-xl disabled:opacity-50 transition-all shrink-0"
          >
            <Send className="w-4 h-4" />
            <span className="hidden sm:inline">Send</span>
          </motion.button>
        </div>
      </form>
    </div>
  );
}
