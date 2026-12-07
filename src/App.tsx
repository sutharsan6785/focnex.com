import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  Bell,
  Bot,
  Calendar as CalendarIcon,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Settings as SettingsIcon,
  User as UserIcon,
  X,
} from 'lucide-react';
import { AnalyticsView } from './components/AnalyticsView';
import { AssistantView } from './components/AssistantView';
import { AuthScreen, EmailVerificationGate } from './components/AuthScreen';
import { CalendarView } from './components/CalendarView';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NotificationBanner } from './components/NotificationBanner';
import { ProfileView } from './components/ProfileView';
import { ReminderModal } from './components/ReminderModal';
import { RemindersView } from './components/RemindersView';
import { SettingsView } from './components/SettingsView';
import { TaskModal } from './components/TaskModal';
import { TasksView } from './components/TasksView';
import { auth } from './firebase';
import { useReminderScheduler } from './hooks/useReminderScheduler';
import {
  clearAiMessages,
  completeReminder,
  createAiMessage,
  createDefaultNotificationSettings,
  createReminder,
  createTask,
  deleteReminder,
  deleteTaskAndUnlinkReminders,
  ensureUserProfile,
  seedSampleSchedule,
  snoozeReminder,
  subscribeAiMessages,
  subscribeReminders,
  subscribeTasks,
  subscribeUserProfile,
  updateReminder,
  updateTask,
  updateUserProfile,
} from './services/firestoreService';
import {
  getNotificationCapability,
  requestBrowserNotificationPermission,
} from './services/pushArchitecture';
import {
  AiMessageItem,
  AppTheme,
  BrowserPermissionState,
  NavSection,
  NotificationSettings,
  ReminderFormInput,
  ReminderItem,
  TaskFormInput,
  TaskItem,
  TaskStatus,
  UserProfile,
} from './types';
import { detectBrowserTimezone, getEffectiveReminderEpochMs } from './utils/datetime';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Home', icon: LayoutDashboard },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'reminders', label: 'Reminders', icon: Bell },
  { id: 'calendar', label: 'Calendar', icon: CalendarIcon },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'assistant', label: 'AI Assistant', icon: Bot },
  { id: 'profile', label: 'Profile', icon: UserIcon },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

const SECTION_LABELS: Record<NavSection, string> = {
  dashboard: 'Home',
  tasks: 'Tasks',
  reminders: 'Reminders',
  calendar: 'Calendar',
  analytics: 'Analytics',
  assistant: 'AI Assistant',
  profile: 'Profile',
  settings: 'Settings',
};

const HASH_TO_SECTION: Record<string, NavSection> = {
  home: 'dashboard',
  dashboard: 'dashboard',
  tasks: 'tasks',
  reminders: 'reminders',
  calendar: 'calendar',
  analytics: 'analytics',
  assistant: 'assistant',
  profile: 'profile',
  settings: 'settings',
};

const SECTION_TO_HASH: Record<NavSection, string> = {
  dashboard: '#/home',
  tasks: '#/tasks',
  reminders: '#/reminders',
  calendar: '#/calendar',
  analytics: '#/analytics',
  assistant: '#/assistant',
  profile: '#/profile',
  settings: '#/settings',
};

function readSectionFromHash(): NavSection {
  const raw = window.location.hash.replace(/^#\/?/, '').trim().toLowerCase();
  return HASH_TO_SECTION[raw] || 'dashboard';
}

function FocusAIApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [verifiedTick, setVerifiedTick] = useState(0);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [aiMessages, setAiMessages] = useState<AiMessageItem[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [firestoreError, setFirestoreError] = useState<Error | null>(null);

  const [activeSection, setActiveSection] = useState<NavSection>(() => readSectionFromHash());
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toastMessage, setToastMessage] = useState('');

  const [browserPermission, setBrowserPermission] = useState<BrowserPermissionState>(
    () => getNotificationCapability().permission
  );

  // Modals state
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [editingReminder, setEditingReminder] = useState<ReminderItem | null>(null);
  const [reminderPrefill, setReminderPrefill] = useState<Partial<ReminderFormInput>>({});

  const [taskModalOpen, setTaskModalOpen] = useState(false);
  const [editingTask, setEditingTask] = useState<TaskItem | null>(null);
  const [taskDefaultDate, setTaskDefaultDate] = useState<string | undefined>(undefined);

  if (firestoreError) {
    throw firestoreError;
  }

  const navigateTo = useCallback((section: NavSection) => {
    setActiveSection(section);
    setMobileMenuOpen(false);
    const nextHash = SECTION_TO_HASH[section];
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, []);

  // Browser Back / Forward history synchronization
  useEffect(() => {
    const onHashChange = () => {
      setActiveSection(readSectionFromHash());
    };
    window.addEventListener('hashchange', onHashChange);
    window.addEventListener('popstate', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      window.removeEventListener('popstate', onHashChange);
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? '' : curr));
    }, 3600);
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser && nextUser.emailVerified) {
        setDataLoading(true);
        try {
          await ensureUserProfile(nextUser);
        } catch (err) {
          setFirestoreError(err instanceof Error ? err : new Error(String(err)));
        }
      } else {
        setProfile(null);
        setTasks([]);
        setReminders([]);
        setAiMessages([]);
        setDataLoading(false);
      }
    });
    return unsub;
  }, []);

  // Firestore real-time subscriptions (strictly gated on authReady + verified email)
  useEffect(() => {
    if (!authReady || !user || !user.emailVerified) return;

    let profileLoaded = false;
    let tasksLoaded = false;
    let remindersLoaded = false;

    const checkReady = () => {
      if (profileLoaded && tasksLoaded && remindersLoaded) {
        setDataLoading(false);
      }
    };

    const unsubProfile = subscribeUserProfile(
      user.uid,
      (p) => {
        setProfile(p);
        profileLoaded = true;
        checkReady();
      },
      (err) => setFirestoreError(err)
    );

    const unsubTasks = subscribeTasks(
      user.uid,
      (t) => {
        setTasks(t);
        tasksLoaded = true;
        checkReady();
      },
      (err) => setFirestoreError(err)
    );

    const unsubReminders = subscribeReminders(
      user.uid,
      (r) => {
        setReminders(r);
        remindersLoaded = true;
        checkReady();
      },
      (err) => setFirestoreError(err)
    );

    const unsubAi = subscribeAiMessages(
      user.uid,
      (m) => {
        setAiMessages(m);
      },
      (err) => setFirestoreError(err)
    );

    return () => {
      unsubProfile();
      unsubTasks();
      unsubReminders();
      unsubAi();
    };
  }, [authReady, user, verifiedTick]);

  // Apply light/dark theme class on <html> (defaults to dark luxury theme)
  useEffect(() => {
    const theme: AppTheme = profile?.theme || 'dark';
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [profile?.theme]);

  const effectiveTimezone = profile?.timezone || detectBrowserTimezone();
  const effectiveSettings = useMemo<NotificationSettings>(
    () => profile?.notificationSettings || createDefaultNotificationSettings(),
    [profile?.notificationSettings]
  );

  const effectiveDisplayName =
    profile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'User';

  const initials = useMemo(() => {
    const parts = effectiveDisplayName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return 'FA';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }, [effectiveDisplayName]);

  const handleSignOut = async () => {
    await signOut(auth);
    setMobileMenuOpen(false);
    setActiveSection('dashboard');
    window.location.hash = '#/home';
  };

  const handleOpenNewReminder = useCallback((prefill?: Partial<ReminderFormInput>) => {
    setEditingReminder(null);
    setReminderPrefill(prefill || {});
    setReminderModalOpen(true);
  }, []);

  const handleEditReminder = useCallback((rem: ReminderItem) => {
    setEditingReminder(rem);
    setReminderPrefill({});
    setReminderModalOpen(true);
  }, []);

  const handleDuplicateReminder = useCallback(
    (rem: ReminderItem) => {
      const taskStillExists = Boolean(rem.taskId && tasks.some((t) => t.taskId === rem.taskId));
      setEditingReminder(null);
      setReminderPrefill({
        title: rem.title,
        description: rem.description,
        time: rem.time,
        timezone: rem.timezone,
        category: rem.category,
        repeatType: rem.repeatType,
        notificationType: rem.notificationType,
        taskId: taskStillExists ? rem.taskId : '',
        notificationEnabled: rem.notificationEnabled,
      });
      setReminderModalOpen(true);
    },
    [tasks]
  );

  const handleSaveReminder = useCallback(
    async (input: ReminderFormInput, existingId?: string) => {
      if (!user) return;
      if (existingId) {
        await updateReminder(existingId, { ...input, resetNotificationTracking: true });
        showToast('Reminder updated.');
      } else {
        await createReminder(user.uid, input);
        showToast('Reminder scheduled.');
      }
    },
    [user, showToast]
  );

  const handleCompleteReminder = useCallback(
    async (rem: ReminderItem) => {
      if (rem.status === 'completed') return;
      const result = await completeReminder(rem);
      if (result.nextReminderId) {
        showToast(
          `Completed "${rem.title}" · Next ${rem.repeatType.toLowerCase()} occurrence scheduled.`
        );
      } else {
        showToast(`Completed "${rem.title}".`);
      }
    },
    [showToast]
  );

  const handleSnoozeReminder = useCallback(
    async (rem: ReminderItem, minutes: number) => {
      if (rem.status === 'completed') return;
      await snoozeReminder(rem, minutes);
      showToast(
        `Snoozed "${rem.title}" for ${minutes >= 60 ? `${minutes / 60}h` : `${minutes}m`}.`
      );
    },
    [showToast]
  );

  const handleDeleteReminder = useCallback(
    async (reminderId: string) => {
      await deleteReminder(reminderId);
      showToast('Reminder deleted.');
    },
    [showToast]
  );

  const handleSaveTask = useCallback(
    async (input: TaskFormInput, existingId?: string) => {
      if (!user) return;
      if (existingId) {
        await updateTask(existingId, input);
        showToast('Task updated.');
        return existingId;
      }
      const newId = await createTask(user.uid, input);
      showToast('Task created.');
      return newId;
    },
    [user, showToast]
  );

  const handleUpdateTaskStatus = useCallback(
    async (task: TaskItem, status: TaskStatus) => {
      if (task.status === 'completed') return;
      await updateTask(task.taskId, { status });
      showToast(status === 'completed' ? `Completed task "${task.title}".` : 'Task status updated.');
    },
    [showToast]
  );

  const handleDeleteTask = useCallback(
    async (task: TaskItem) => {
      const linked = reminders.filter((r) => r.taskId === task.taskId);
      await deleteTaskAndUnlinkReminders(task.taskId, linked);
      showToast('Task deleted.');
    },
    [reminders, showToast]
  );

  const handleUpdateProfile = useCallback(
    async (updates: {
      displayName?: string;
      roleTitle?: string;
      bio?: string;
      dailyGoal?: number;
      timezone?: string;
      theme?: AppTheme;
      notificationSettings?: NotificationSettings;
    }) => {
      if (!user) return;
      await updateUserProfile(user.uid, updates);
    },
    [user]
  );

  const handleEnableBrowserNotifications = useCallback(async () => {
    const result = await requestBrowserNotificationPermission();
    setBrowserPermission(result);
    if (!user) return;
    await updateUserProfile(user.uid, {
      notificationSettings: {
        ...effectiveSettings,
        enabled: result === 'granted' ? true : effectiveSettings.enabled,
        permissionStatus: result,
      },
    });
    if (result === 'granted') {
      showToast('Browser notifications enabled.');
    } else if (result === 'denied') {
      showToast('Browser notifications blocked. See Settings to enable.');
    }
  }, [user, effectiveSettings, showToast]);

  const handleSaveAiMessage = useCallback(
    async (role: 'user' | 'assistant', content: string, actionSummary?: string) => {
      if (!user) return;
      await createAiMessage(user.uid, role, content, actionSummary || '');
    },
    [user]
  );

  const handleClearAiMessages = useCallback(async () => {
    await clearAiMessages(aiMessages);
    showToast('Conversation history cleared.');
  }, [aiMessages, showToast]);

  const { activeAlerts, nowMs, dismissAlert, dismissAlertsForReminder } = useReminderScheduler({
    reminders,
    settings: profile ? effectiveSettings : null,
    onSelectReminder: handleEditReminder,
    onCompleteReminder: handleCompleteReminder,
    onSnoozeReminder: handleSnoozeReminder,
  });

  const overdueCount = useMemo(
    () =>
      reminders.filter(
        (r) =>
          r.status !== 'completed' &&
          (r.status === 'missed' || getEffectiveReminderEpochMs(r) < nowMs - 60000)
      ).length,
    [reminders, nowMs]
  );

  // Lock background scroll while mobile navigation drawer is open
  useEffect(() => {
    if (!mobileMenuOpen) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mobileMenuOpen]);

  // Animated Loading Splash
  if (!authReady) {
    return (
      <div className="min-h-screen luxury-canvas flex flex-col items-center justify-center p-6">
        <motion.div
          initial={{ opacity: 0, scale: 0.96 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.25 }}
          className="flex flex-col items-center gap-4"
        >
          <div className="w-11 h-11 rounded-2xl accent-gradient flex items-center justify-center text-white font-display font-bold text-lg shadow-lg">
            F
          </div>
          <div className="flex items-center gap-2.5 text-sm font-medium text-slate-600 dark:text-violet-200/80">
            <span className="w-4 h-4 rounded-full border-2 border-violet-500/30 border-t-violet-400 animate-spin" />
            Loading FocusAI...
          </div>
        </motion.div>
      </div>
    );
  }

  // Unauthenticated Screen
  if (!user) {
    return <AuthScreen />;
  }

  // Email verification gate for newly signed-up Email/Password accounts
  if (!user.emailVerified) {
    return (
      <EmailVerificationGate
        user={user}
        onVerified={async () => {
          setDataLoading(true);
          await ensureUserProfile(user);
          setVerifiedTick((t) => t + 1);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen w-full overflow-x-clip luxury-canvas text-slate-900 dark:text-[#f4f2fa] flex">
      {/* Desktop Collapsible Luxury Sidebar */}
      <motion.aside
        animate={{ width: sidebarCollapsed ? 76 : 256 }}
        transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
        className="hidden md:flex md:flex-col shrink-0 glass-surface border-r border-violet-500/12 dark:border-violet-200/10 sticky top-0 h-screen z-30"
      >
        {/* Brand Row */}
        <div
          className={`h-16 flex items-center border-b border-violet-500/10 dark:border-violet-200/10 ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-5'
          }`}
        >
          <button
            type="button"
            onClick={() => navigateTo('dashboard')}
            className="flex items-center gap-2.5 min-w-0 focus:outline-none"
            title="FocusAI Home"
          >
            <span className="w-8 h-8 rounded-xl accent-gradient flex items-center justify-center text-white font-display font-bold text-sm shrink-0">
              F
            </span>
            {!sidebarCollapsed && (
              <span className="text-base font-bold tracking-tight font-display text-slate-900 dark:text-white whitespace-nowrap">
                FocusAI
              </span>
            )}
          </button>

          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Collapse sidebar"
              title="Collapse sidebar"
              className="p-1.5 text-slate-500 hover:text-slate-900 dark:text-violet-300/60 dark:hover:text-white hover:bg-violet-500/10 rounded-lg transition-colors shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav
          className="flex-1 px-2.5 py-4 space-y-1 overflow-y-auto"
          aria-label="Main navigation"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                title={sidebarCollapsed ? item.label : undefined}
                onClick={() => navigateTo(item.id)}
                className={`relative w-full flex items-center ${
                  sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-3'
                } py-2.5 text-sm font-medium rounded-xl transition-colors whitespace-nowrap ${
                  active
                    ? 'text-violet-900 dark:text-white'
                    : 'text-slate-600 dark:text-violet-200/65 hover:text-slate-900 dark:hover:text-white hover:bg-violet-500/6 dark:hover:bg-violet-400/8'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="active-nav-indicator"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    className="absolute inset-0 rounded-xl bg-violet-500/12 dark:bg-violet-500/18 border border-violet-500/20 dark:border-violet-400/25"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10 flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 ${
                      active
                        ? 'text-violet-700 dark:text-violet-300'
                        : 'text-slate-500 dark:text-violet-300/60'
                    }`}
                  />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!sidebarCollapsed && item.id === 'reminders' && overdueCount > 0 && (
                  <span className="relative z-10 text-xs font-mono-tabular font-semibold text-rose-600 dark:text-rose-400">
                    {overdueCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Expand button when collapsed */}
        {sidebarCollapsed && (
          <div className="px-2.5 pb-2 flex justify-center">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="p-2 text-slate-500 hover:text-slate-900 dark:text-violet-300/60 dark:hover:text-white hover:bg-violet-500/10 rounded-lg transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Account Footer */}
        <div className="p-3 border-t border-violet-500/10 dark:border-violet-200/10">
          <div
            className={`flex items-center ${
              sidebarCollapsed ? 'flex-col gap-2' : 'justify-between gap-2'
            }`}
          >
            <button
              type="button"
              onClick={() => navigateTo('profile')}
              title={effectiveDisplayName}
              className="flex items-center gap-2.5 min-w-0 text-left rounded-xl p-1 hover:bg-violet-500/10 transition-colors"
            >
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={effectiveDisplayName}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-violet-400/30 shrink-0"
                />
              ) : (
                <span className="w-8 h-8 rounded-full bg-violet-500/15 border border-violet-400/30 text-violet-700 dark:text-violet-200 text-xs font-semibold flex items-center justify-center shrink-0">
                  {initials}
                </span>
              )}
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                    {effectiveDisplayName}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-violet-300/55 truncate">
                    {effectiveTimezone}
                  </p>
                </div>
              )}
            </button>

            <button
              type="button"
              onClick={() => void handleSignOut()}
              title="Sign out"
              aria-label="Sign out"
              className="p-2 text-slate-500 hover:text-rose-600 dark:text-violet-300/60 dark:hover:text-rose-300 hover:bg-rose-500/10 rounded-lg transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </motion.aside>

      {/* Mobile Animated Navigation Drawer */}
      <AnimatePresence>
        {mobileMenuOpen && (
          <div
            className="fixed inset-0 z-50 md:hidden flex"
            role="dialog"
            aria-modal="true"
            aria-label="Navigation menu"
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="fixed inset-0 bg-[#05030b]/70 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-72 max-w-[85vw] bg-white dark:bg-[#0e0a1d] border-r border-violet-500/15 dark:border-violet-200/10 flex flex-col h-full z-50 shadow-2xl"
            >
              <div className="h-14 px-4 flex items-center justify-between border-b border-violet-500/10 dark:border-violet-200/10 shrink-0">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-lg accent-gradient flex items-center justify-center text-white font-display font-bold text-xs">
                    F
                  </span>
                  <span className="text-base font-bold font-display text-slate-900 dark:text-white">
                    FocusAI
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Close navigation"
                  onClick={() => setMobileMenuOpen(false)}
                  className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-slate-500 hover:text-slate-900 dark:text-violet-300/70 dark:hover:text-white rounded-lg"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav className="flex-1 p-3 space-y-1 overflow-y-auto" aria-label="Mobile navigation">
                {NAV_ITEMS.map((item) => {
                  const Icon = item.icon;
                  const active = activeSection === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => navigateTo(item.id)}
                      className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 text-sm font-medium rounded-xl transition-colors ${
                        active
                          ? 'bg-violet-500/14 dark:bg-violet-500/20 text-violet-900 dark:text-white border border-violet-500/25'
                          : 'text-slate-600 dark:text-violet-200/70 hover:bg-violet-500/8'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active
                              ? 'text-violet-700 dark:text-violet-300'
                              : 'text-slate-500 dark:text-violet-300/60'
                          }`}
                        />
                        <span>{item.label}</span>
                      </span>
                      {item.id === 'reminders' && overdueCount > 0 && (
                        <span className="text-xs font-mono-tabular font-semibold text-rose-600 dark:text-rose-400">
                          {overdueCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <div className="p-4 border-t border-violet-500/10 dark:border-violet-200/10 space-y-3 shrink-0">
                <div className="flex items-center gap-2.5 min-w-0 px-1">
                  <span className="w-8 h-8 rounded-full bg-violet-500/15 border border-violet-400/30 text-violet-700 dark:text-violet-200 text-xs font-semibold flex items-center justify-center shrink-0">
                    {initials}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-slate-900 dark:text-white truncate">
                      {effectiveDisplayName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-violet-300/60 truncate">
                      {effectiveTimezone}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => void handleSignOut()}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3.5 py-2.5 text-sm font-medium text-slate-700 dark:text-violet-100 bg-slate-100 dark:bg-white/6 hover:bg-slate-200 dark:hover:bg-white/10 rounded-xl transition-colors"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  Sign Out
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb left, 1 Primary CTA right */}
        <header className="h-14 sm:h-16 px-3.5 sm:px-6 lg:px-8 glass-surface border-b border-violet-500/10 dark:border-violet-200/10 flex items-center justify-between gap-3 sticky top-0 z-20">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden min-h-[44px] min-w-[44px] -ml-1.5 flex items-center justify-center text-slate-600 dark:text-violet-200/80 hover:bg-violet-500/10 rounded-xl shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 dark:text-violet-300/50 hidden sm:inline whitespace-nowrap">
                FocusAI
              </span>
              <span
                className="text-slate-300 dark:text-violet-300/25 hidden sm:inline"
                aria-hidden="true"
              >
                /
              </span>
              <h1 className="text-base font-semibold tracking-tight text-slate-900 dark:text-white truncate font-display">
                {SECTION_LABELS[activeSection]}
              </h1>
            </div>
          </div>

          <div className="flex items-center shrink-0">
            {activeSection === 'tasks' ? (
              <button
                type="button"
                onClick={() => {
                  setEditingTask(null);
                  setTaskDefaultDate(undefined);
                  setTaskModalOpen(true);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 min-h-[40px] sm:min-h-[36px] py-2 text-xs font-medium text-white accent-gradient rounded-xl transition-all whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>New Task</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleOpenNewReminder()}
                className="inline-flex items-center justify-center gap-1.5 px-3.5 sm:px-4 min-h-[40px] sm:min-h-[36px] py-2 text-xs font-medium text-white accent-gradient rounded-xl transition-all whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>New Reminder</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 w-full min-w-0 p-3.5 sm:p-6 lg:p-8 max-w-7xl mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeSection}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
              className="w-full min-w-0"
            >
              {activeSection === 'dashboard' && (
                <DashboardView
                  userName={effectiveDisplayName}
                  reminders={reminders}
                  tasks={tasks}
                  timezone={effectiveTimezone}
                  defaultReminderTime={effectiveSettings.defaultTime}
                  defaultSnoozeMinutes={effectiveSettings.snoozeDefaultMinutes}
                  nowMs={nowMs}
                  loading={dataLoading}
                  onQuickCreateReminder={async (input) => {
                    await handleSaveReminder(input);
                  }}
                  onOpenNewReminder={handleOpenNewReminder}
                  onEditReminder={handleEditReminder}
                  onCompleteReminder={handleCompleteReminder}
                  onSnoozeReminder={handleSnoozeReminder}
                  onNavigate={navigateTo}
                  onOpenNewTask={() => {
                    setEditingTask(null);
                    setTaskDefaultDate(undefined);
                    setTaskModalOpen(true);
                  }}
                  onEditTask={(task) => {
                    setEditingTask(task);
                    setTaskModalOpen(true);
                  }}
                  onCompleteTask={(t) => handleUpdateTaskStatus(t, 'completed')}
                  onSeedSampleSchedule={async () => {
                    await seedSampleSchedule(user.uid, effectiveTimezone);
                    showToast('Sample schedule created in Firestore.');
                  }}
                />
              )}

              {activeSection === 'reminders' && (
                <RemindersView
                  reminders={reminders}
                  tasks={tasks}
                  timezone={effectiveTimezone}
                  nowMs={nowMs}
                  defaultSnoozeMinutes={effectiveSettings.snoozeDefaultMinutes}
                  browserPermission={browserPermission}
                  notificationsEnabled={effectiveSettings.enabled}
                  onEnableNotifications={handleEnableBrowserNotifications}
                  onOpenSettings={() => navigateTo('settings')}
                  onOpenNewReminder={handleOpenNewReminder}
                  onEditReminder={handleEditReminder}
                  onCompleteReminder={handleCompleteReminder}
                  onSnoozeReminder={handleSnoozeReminder}
                  onDeleteReminder={handleDeleteReminder}
                  onDuplicateReminder={handleDuplicateReminder}
                />
              )}

              {activeSection === 'tasks' && (
                <TasksView
                  tasks={tasks}
                  reminders={reminders}
                  timezone={effectiveTimezone}
                  defaultReminderTime={effectiveSettings.defaultTime}
                  onOpenNewTask={() => {
                    setEditingTask(null);
                    setTaskDefaultDate(undefined);
                    setTaskModalOpen(true);
                  }}
                  onEditTask={(task) => {
                    setEditingTask(task);
                    setTaskModalOpen(true);
                  }}
                  onUpdateTaskStatus={handleUpdateTaskStatus}
                  onDeleteTask={handleDeleteTask}
                  onOpenNewReminder={handleOpenNewReminder}
                  onEditReminder={handleEditReminder}
                />
              )}

              {activeSection === 'calendar' && (
                <CalendarView
                  reminders={reminders}
                  tasks={tasks}
                  timezone={effectiveTimezone}
                  onSelectReminder={handleEditReminder}
                  onSelectTask={(task) => {
                    setEditingTask(task);
                    setTaskModalOpen(true);
                  }}
                  onOpenNewReminder={handleOpenNewReminder}
                  onOpenNewTaskForDate={(date) => {
                    setEditingTask(null);
                    setTaskDefaultDate(date);
                    setTaskModalOpen(true);
                  }}
                />
              )}

              {activeSection === 'analytics' && (
                <AnalyticsView reminders={reminders} tasks={tasks} timezone={effectiveTimezone} />
              )}

              {activeSection === 'assistant' && (
                <AssistantView
                  messages={aiMessages}
                  tasks={tasks}
                  reminders={reminders}
                  userName={effectiveDisplayName}
                  timezone={effectiveTimezone}
                  onSaveMessage={handleSaveAiMessage}
                  onClearMessages={handleClearAiMessages}
                  onCreateTask={async (input) => handleSaveTask(input)}
                  onCreateReminder={async (input) => handleSaveReminder(input)}
                  onNavigate={navigateTo}
                />
              )}

              {activeSection === 'profile' && profile && (
                <ProfileView
                  user={user}
                  profile={profile}
                  tasks={tasks}
                  reminders={reminders}
                  onUpdateProfile={handleUpdateProfile}
                  onNavigate={navigateTo}
                />
              )}

              {activeSection === 'settings' && profile && (
                <SettingsView
                  user={user}
                  profile={profile}
                  onUpdateProfile={handleUpdateProfile}
                  onPermissionSync={() =>
                    setBrowserPermission(getNotificationCapability().permission)
                  }
                />
              )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>

      {/* Live In-App Reminder Notification Banner */}
      <NotificationBanner
        alerts={activeAlerts}
        defaultSnoozeMinutes={effectiveSettings.snoozeDefaultMinutes}
        onComplete={async (rem, alertId) => {
          dismissAlert(alertId);
          dismissAlertsForReminder(rem.reminderId);
          await handleCompleteReminder(rem);
        }}
        onSnooze={async (rem, minutes, alertId) => {
          dismissAlert(alertId);
          dismissAlertsForReminder(rem.reminderId);
          await handleSnoozeReminder(rem, minutes);
        }}
        onDismiss={dismissAlert}
        onInspect={handleEditReminder}
      />

      {/* Action Feedback Toast */}
      <AnimatePresence>
        {toastMessage && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            transition={{ duration: 0.18 }}
            role="status"
            className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-md z-40 bg-[#140e26] dark:bg-[#f5f3ff] text-white dark:text-[#120b24] border border-violet-500/25 text-xs font-medium px-4 py-3 rounded-xl shadow-2xl flex items-center gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 text-violet-400 dark:text-violet-600 shrink-0" />
            <span className="break-words">{toastMessage}</span>
          </motion.div>
        )}
      </AnimatePresence>

      {/* Reminder Create / Edit Modal */}
      <ReminderModal
        isOpen={reminderModalOpen}
        onClose={() => setReminderModalOpen(false)}
        editingReminder={editingReminder}
        defaultDate={reminderPrefill.date}
        defaultTime={reminderPrefill.time || effectiveSettings.defaultTime}
        defaultTimezone={reminderPrefill.timezone || effectiveTimezone}
        defaultTaskId={reminderPrefill.taskId}
        defaultCategory={reminderPrefill.category}
        defaultTitle={reminderPrefill.title}
        tasks={tasks}
        onSave={handleSaveReminder}
        onComplete={async (rem) => {
          dismissAlertsForReminder(rem.reminderId);
          await handleCompleteReminder(rem);
        }}
        onSnooze={async (rem, minutes) => {
          dismissAlertsForReminder(rem.reminderId);
          await handleSnoozeReminder(rem, minutes);
        }}
        onDelete={handleDeleteReminder}
        onDuplicate={handleDuplicateReminder}
      />

      {/* Task Create / Edit Modal */}
      <TaskModal
        isOpen={taskModalOpen}
        onClose={() => setTaskModalOpen(false)}
        editingTask={editingTask}
        defaultDate={taskDefaultDate}
        timezone={effectiveTimezone}
        onSave={handleSaveTask}
        onDelete={handleDeleteTask}
        onCreateReminderForTask={(task) =>
          handleOpenNewReminder({
            title: task.title,
            date: task.dueDate,
            time: task.dueTime || effectiveSettings.defaultTime,
            category: task.category,
            taskId: task.taskId,
          })
        }
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <FocusAIApp />
    </ErrorBoundary>
  );
}
