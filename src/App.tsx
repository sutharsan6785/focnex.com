import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart3,
  Bell,
  Calendar as CalendarIcon,
  CheckCircle2,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  CloudUpload,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquare,
  Plus,
  Settings as SettingsIcon,
  Timer,
  X,
} from 'lucide-react';
import { AnalyticsView } from './components/AnalyticsView';
import { AssistantView } from './components/AssistantView';
import { AuthScreen, EmailVerificationGate } from './components/AuthScreen';
import { CalendarView } from './components/CalendarView';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { FocusView } from './components/FocusView';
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
  ensureFreshVerifiedIdToken,
  ensureUserProfile,
  markReminderMissed,
  recordReminderNotified,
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
import { migrateGuestWorkspaceToAccount } from './services/guestMigration';
import {
  clearGuestWorkspaceData,
  guestAddAiMessage,
  guestClearAiMessages,
  guestCompleteReminder,
  guestCreateReminder,
  guestCreateTask,
  guestDeleteReminder,
  guestDeleteTask,
  guestSeedSampleSchedule,
  guestSnoozeReminder,
  guestUpdateProfile,
  guestUpdateReminder,
  guestUpdateTask,
  GuestWorkspaceData,
  hasSavedGuestWorkspace,
  isGuestSessionActive,
  loadFocusSessions,
  loadGuestWorkspace,
  saveFocusSession,
  setGuestSessionActive,
} from './services/guestStorage';
import {
  getNotificationCapability,
  requestBrowserNotificationPermission,
} from './services/pushArchitecture';
import {
  AiMessageItem,
  AppTheme,
  BrowserPermissionState,
  FocusModeType,
  FocusSessionItem,
  FocusTimerControls,
  FocusTimerSnapshot,
  NavSection,
  NotificationSettings,
  ReminderFormInput,
  ReminderItem,
  TaskFormInput,
  TaskItem,
  TaskStatus,
  UserMode,
  UserProfile,
} from './types';
import { detectBrowserTimezone, getEffectiveReminderEpochMs } from './utils/datetime';
import { playNotificationSound } from './utils/sound';

const NAV_ITEMS: Array<{ id: NavSection; label: string; icon: typeof LayoutDashboard }> = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'tasks', label: 'My Tasks', icon: CheckSquare },
  { id: 'calendar', label: 'Calendar', icon: CalendarIcon },
  { id: 'reminders', label: 'Reminders', icon: Bell },
  { id: 'focus', label: 'Focus Mode', icon: Timer },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'assistant', label: 'Focnex AI', icon: MessageSquare },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

const SECTION_LABELS: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  tasks: 'My Tasks',
  calendar: 'Calendar',
  reminders: 'Reminders',
  focus: 'Focus Mode',
  analytics: 'Analytics',
  assistant: 'Focnex AI',
  profile: 'Profile',
  settings: 'Settings',
};

const HASH_TO_SECTION: Record<string, NavSection> = {
  home: 'dashboard',
  dashboard: 'dashboard',
  tasks: 'tasks',
  reminders: 'reminders',
  calendar: 'calendar',
  focus: 'focus',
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
  focus: '#/focus',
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

  // Guest Mode local state (isolated per browser in localStorage)
  const [guestActive, setGuestActive] = useState<boolean>(() => isGuestSessionActive());
  const [guestWorkspace, setGuestWorkspace] = useState<GuestWorkspaceData>(() =>
    loadGuestWorkspace()
  );
  const [upgradingFromGuest, setUpgradingFromGuest] = useState(false);
  const [migratingGuest, setMigratingGuest] = useState(false);

  // Refs for synchronous access during sequential async operations & migration guards
  const guestWorkspaceRef = useRef<GuestWorkspaceData>(guestWorkspace);
  const guestActiveRef = useRef<boolean>(guestActive);
  const upgradingFromGuestRef = useRef<boolean>(upgradingFromGuest);
  const migratingRef = useRef<boolean>(false);

  useEffect(() => {
    guestActiveRef.current = guestActive;
  }, [guestActive]);

  useEffect(() => {
    upgradingFromGuestRef.current = upgradingFromGuest;
  }, [upgradingFromGuest]);

  const commitGuestWorkspace = useCallback((next: GuestWorkspaceData) => {
    guestWorkspaceRef.current = next;
    setGuestWorkspace(next);
  }, []);

  // Registered user Firestore state
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [aiMessages, setAiMessages] = useState<AiMessageItem[]>([]);
  const [dataLoading, setDataLoading] = useState(false);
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
    }, 3800);
  }, []);

  // Safely migrate local guest workspace when upgrading from Guest Mode into a verified account
  const runGuestMigrationIfNeeded = useCallback(
    async (targetUser: User) => {
      if (migratingRef.current) return;
      const shouldMigrate = upgradingFromGuestRef.current || guestActiveRef.current;
      if (!shouldMigrate) return;

      migratingRef.current = true;
      setMigratingGuest(true);
      try {
        const snapshot = loadGuestWorkspace();
        const result = await migrateGuestWorkspaceToAccount(targetUser, snapshot);
        setGuestSessionActive(false);
        setGuestActive(false);
        setUpgradingFromGuest(false);

        const parts: string[] = [];
        if (result.tasksMigrated > 0) {
          parts.push(`${result.tasksMigrated} task${result.tasksMigrated === 1 ? '' : 's'}`);
        }
        if (result.remindersMigrated > 0) {
          parts.push(
            `${result.remindersMigrated} reminder${result.remindersMigrated === 1 ? '' : 's'}`
          );
        }
        if (result.messagesMigrated > 0) {
          parts.push(
            `${result.messagesMigrated} AI message${result.messagesMigrated === 1 ? '' : 's'}`
          );
        }

        if (parts.length > 0) {
          showToast(`Account connected · Synced ${parts.join(', ')} to your cloud workspace.`);
        } else {
          showToast('Account connected · Your preferences have been synced.');
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to sync guest data.';
        showToast(msg);
      } finally {
        migratingRef.current = false;
        setMigratingGuest(false);
      }
    },
    [showToast]
  );

  // Firebase Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser && nextUser.emailVerified) {
        setDataLoading(true);
        try {
          await ensureFreshVerifiedIdToken(nextUser);
          if (upgradingFromGuestRef.current || guestActiveRef.current) {
            await runGuestMigrationIfNeeded(nextUser);
          } else {
            await ensureUserProfile(nextUser);
          }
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
  }, [runGuestMigrationIfNeeded]);

  // Firestore real-time subscriptions (strictly gated on authReady + verified registered user)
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

  // Dual-mode active workspace selectors
  const userMode: UserMode = user ? 'registered' : 'guest';
  const isGuest = userMode === 'guest';

  const activeProfile = isGuest ? guestWorkspace.profile : profile;
  const activeTasks = isGuest ? guestWorkspace.tasks : tasks;
  const activeReminders = isGuest ? guestWorkspace.reminders : reminders;
  const activeAiMessages = isGuest ? guestWorkspace.aiMessages : aiMessages;
  const isDataLoading = isGuest ? false : dataLoading;

  // Apply light/dark theme class on <html> (defaults to dark luxury theme)
  useEffect(() => {
    const theme: AppTheme = activeProfile?.theme || 'dark';
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [activeProfile?.theme]);

  const effectiveTimezone = activeProfile?.timezone || detectBrowserTimezone();
  const effectiveSettings = useMemo<NotificationSettings>(
    () => activeProfile?.notificationSettings || createDefaultNotificationSettings(),
    [activeProfile?.notificationSettings]
  );

  const effectiveDisplayName = isGuest
    ? activeProfile?.displayName || 'Guest'
    : activeProfile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'User';

  const initials = useMemo(() => {
    const parts = effectiveDisplayName.trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) return isGuest ? 'GU' : 'FA';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  }, [effectiveDisplayName, isGuest]);

  // Guest Mode lifecycle handlers
  const handleContinueAsGuest = useCallback(() => {
    const ws = loadGuestWorkspace();
    commitGuestWorkspace(ws);
    setGuestSessionActive(true);
    setGuestActive(true);
    setUpgradingFromGuest(false);
    setMobileMenuOpen(false);
  }, [commitGuestWorkspace]);

  const handleStartAccountUpgrade = useCallback(() => {
    setUpgradingFromGuest(true);
    setMobileMenuOpen(false);
  }, []);

  const handleExitGuestMode = useCallback(() => {
    setGuestSessionActive(false);
    setGuestActive(false);
    setUpgradingFromGuest(false);
    setMobileMenuOpen(false);
    setActiveSection('dashboard');
    window.location.hash = '#/home';
  }, []);

  const handleClearGuestData = useCallback(() => {
    clearGuestWorkspaceData();
    const fresh = loadGuestWorkspace();
    commitGuestWorkspace(fresh);
    showToast('Local guest data cleared.');
  }, [commitGuestWorkspace, showToast]);

  const handleSignOut = async () => {
    await signOut(auth);
    setGuestSessionActive(false);
    setGuestActive(false);
    setUpgradingFromGuest(false);
    setMobileMenuOpen(false);
    setActiveSection('dashboard');
    window.location.hash = '#/home';
  };

  // Modal & Reminder actions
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
      const taskStillExists = Boolean(
        rem.taskId && activeTasks.some((t) => t.taskId === rem.taskId)
      );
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
    [activeTasks]
  );

  const handleSaveReminder = useCallback(
    async (input: ReminderFormInput, existingId?: string) => {
      if (!user) {
        if (existingId) {
          const next = guestUpdateReminder(guestWorkspaceRef.current, existingId, {
            ...input,
            resetNotificationTracking: true,
          });
          commitGuestWorkspace(next);
          showToast('Reminder updated.');
        } else {
          const { workspace } = guestCreateReminder(guestWorkspaceRef.current, input);
          commitGuestWorkspace(workspace);
          showToast('Reminder scheduled.');
        }
        return;
      }

      if (existingId) {
        await updateReminder(existingId, { ...input, resetNotificationTracking: true });
        showToast('Reminder updated.');
      } else {
        await createReminder(user.uid, input);
        showToast('Reminder scheduled.');
      }
    },
    [user, commitGuestWorkspace, showToast]
  );

  const handleCompleteReminder = useCallback(
    async (rem: ReminderItem) => {
      if (rem.status === 'completed') return;
      if (!user) {
        const res = guestCompleteReminder(guestWorkspaceRef.current, rem);
        commitGuestWorkspace(res.workspace);
        if (res.nextReminderId) {
          showToast(
            `Completed "${rem.title}" · Next ${rem.repeatType.toLowerCase()} occurrence scheduled.`
          );
        } else {
          showToast(`Completed "${rem.title}".`);
        }
        return;
      }

      const result = await completeReminder(rem);
      if (result.nextReminderId) {
        showToast(
          `Completed "${rem.title}" · Next ${rem.repeatType.toLowerCase()} occurrence scheduled.`
        );
      } else {
        showToast(`Completed "${rem.title}".`);
      }
    },
    [user, commitGuestWorkspace, showToast]
  );

  const handleSnoozeReminder = useCallback(
    async (rem: ReminderItem, minutes: number) => {
      if (rem.status === 'completed') return;
      if (!user) {
        const next = guestSnoozeReminder(guestWorkspaceRef.current, rem, minutes);
        commitGuestWorkspace(next);
      } else {
        await snoozeReminder(rem, minutes);
      }
      showToast(
        `Snoozed "${rem.title}" for ${minutes >= 60 ? `${minutes / 60}h` : `${minutes}m`}.`
      );
    },
    [user, commitGuestWorkspace, showToast]
  );

  const handleDeleteReminder = useCallback(
    async (reminderId: string) => {
      if (!user) {
        const next = guestDeleteReminder(guestWorkspaceRef.current, reminderId);
        commitGuestWorkspace(next);
      } else {
        await deleteReminder(reminderId);
      }
      showToast('Reminder deleted.');
    },
    [user, commitGuestWorkspace, showToast]
  );

  const handleMarkReminderMissed = useCallback(
    async (reminderId: string) => {
      if (!user) {
        const next = guestUpdateReminder(guestWorkspaceRef.current, reminderId, {
          status: 'missed',
        });
        commitGuestWorkspace(next);
        return;
      }
      await markReminderMissed(reminderId);
    },
    [user, commitGuestWorkspace]
  );

  const handleRecordReminderNotified = useCallback(
    async (reminderId: string, kind: 'due' | 'lead', isoTimestamp: string) => {
      if (!user) {
        const next = guestUpdateReminder(
          guestWorkspaceRef.current,
          reminderId,
          kind === 'lead'
            ? { lastLeadNotifiedAt: isoTimestamp }
            : { lastNotifiedAt: isoTimestamp }
        );
        commitGuestWorkspace(next);
        return;
      }
      await recordReminderNotified(reminderId, kind, isoTimestamp);
    },
    [user, commitGuestWorkspace]
  );

  // Task actions
  const handleSaveTask = useCallback(
    async (input: TaskFormInput, existingId?: string) => {
      if (!user) {
        if (existingId) {
          const next = guestUpdateTask(guestWorkspaceRef.current, existingId, input);
          commitGuestWorkspace(next);
          showToast('Task updated.');
          return existingId;
        }
        const { workspace, taskId } = guestCreateTask(guestWorkspaceRef.current, input);
        commitGuestWorkspace(workspace);
        showToast('Task created.');
        return taskId;
      }

      if (existingId) {
        await updateTask(existingId, input);
        showToast('Task updated.');
        return existingId;
      }
      const newId = await createTask(user.uid, input);
      showToast('Task created.');
      return newId;
    },
    [user, commitGuestWorkspace, showToast]
  );

  const handlePatchTask = useCallback(
    async (taskId: string, updates: Partial<TaskFormInput>) => {
      if (!user) {
        const next = guestUpdateTask(guestWorkspaceRef.current, taskId, updates);
        commitGuestWorkspace(next);
      } else {
        await updateTask(taskId, updates);
      }
      showToast('Task updated by Focnex AI.');
    },
    [user, commitGuestWorkspace, showToast]
  );

  const handleUpdateTaskStatus = useCallback(
    async (task: TaskItem, status: TaskStatus) => {
      if (task.status === 'completed') return;
      if (!user) {
        const next = guestUpdateTask(guestWorkspaceRef.current, task.taskId, { status });
        commitGuestWorkspace(next);
      } else {
        await updateTask(task.taskId, { status });
      }
      showToast(status === 'completed' ? `Completed task "${task.title}".` : 'Task status updated.');
    },
    [user, commitGuestWorkspace, showToast]
  );

  const handleDeleteTask = useCallback(
    async (task: TaskItem) => {
      if (!user) {
        const next = guestDeleteTask(guestWorkspaceRef.current, task.taskId);
        commitGuestWorkspace(next);
      } else {
        const linked = reminders.filter((r) => r.taskId === task.taskId);
        await deleteTaskAndUnlinkReminders(task.taskId, linked);
      }
      showToast('Task deleted.');
    },
    [user, reminders, commitGuestWorkspace, showToast]
  );

  // Profile & preferences actions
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
      if (!user) {
        const next = guestUpdateProfile(guestWorkspaceRef.current, updates);
        commitGuestWorkspace(next);
        return;
      }
      await updateUserProfile(user.uid, updates);
    },
    [user, commitGuestWorkspace]
  );

  const handleEnableBrowserNotifications = useCallback(async () => {
    const result = await requestBrowserNotificationPermission();
    setBrowserPermission(result);
    const updatedSettings: NotificationSettings = {
      ...effectiveSettings,
      enabled: result === 'granted' ? true : effectiveSettings.enabled,
      permissionStatus: result,
    };

    if (!user) {
      const next = guestUpdateProfile(guestWorkspaceRef.current, {
        notificationSettings: updatedSettings,
      });
      commitGuestWorkspace(next);
    } else {
      await updateUserProfile(user.uid, {
        notificationSettings: updatedSettings,
      });
    }

    if (result === 'granted') {
      showToast('Browser notifications enabled.');
    } else if (result === 'denied') {
      showToast('Browser notifications blocked. See Settings to enable.');
    }
  }, [user, effectiveSettings, commitGuestWorkspace, showToast]);

  // AI Assistant persistence
  const handleSaveAiMessage = useCallback(
    async (role: 'user' | 'assistant', content: string, actionSummary?: string) => {
      if (!user) {
        const next = guestAddAiMessage(
          guestWorkspaceRef.current,
          role,
          content,
          actionSummary || ''
        );
        commitGuestWorkspace(next);
        return;
      }
      await createAiMessage(user.uid, role, content, actionSummary || '');
    },
    [user, commitGuestWorkspace]
  );

  const handleClearAiMessages = useCallback(async () => {
    if (!user) {
      const next = guestClearAiMessages(guestWorkspaceRef.current);
      commitGuestWorkspace(next);
    } else {
      await clearAiMessages(aiMessages);
    }
    showToast('Conversation history cleared.');
  }, [user, aiMessages, commitGuestWorkspace, showToast]);

  const handleSeedSampleSchedule = useCallback(async () => {
    if (!user) {
      const next = guestSeedSampleSchedule(guestWorkspaceRef.current);
      commitGuestWorkspace(next);
      showToast('Sample schedule added to your local workspace.');
      return;
    }
    await seedSampleSchedule(user.uid, effectiveTimezone);
    showToast('Sample schedule created in Firestore.');
  }, [user, effectiveTimezone, commitGuestWorkspace, showToast]);

  const { activeAlerts, nowMs, dismissAlert, dismissAlertsForReminder } = useReminderScheduler({
    reminders: activeReminders,
    settings: activeProfile ? effectiveSettings : null,
    onSelectReminder: handleEditReminder,
    onCompleteReminder: handleCompleteReminder,
    onSnoozeReminder: handleSnoozeReminder,
    onMarkReminderMissed: handleMarkReminderMissed,
    onRecordReminderNotified: handleRecordReminderNotified,
  });

  const overdueCount = useMemo(
    () =>
      activeReminders.filter(
        (r) =>
          r.status !== 'completed' &&
          (r.status === 'missed' || getEffectiveReminderEpochMs(r) < nowMs - 60000)
      ).length,
    [activeReminders, nowMs]
  );

  const [focusSessionsTick, setFocusSessionsTick] = useState(0);
  const focusScopeId = user ? user.uid : guestWorkspace.guestId;
  const focusSessions: FocusSessionItem[] = useMemo(
    () => loadFocusSessions(focusScopeId),
    [focusScopeId, focusSessionsTick]
  );

  // Shared Focus Mode Timer State (ticks globally and is controllable by Focnex AI & FocusView)
  const [focusMinutes, setFocusMinutesState] = useState(25);
  const [shortBreakMinutes, setShortBreakMinutesState] = useState(5);
  const [longBreakMinutes, setLongBreakMinutesState] = useState(15);
  const [timerMode, setTimerMode] = useState<FocusModeType>('focus');
  const [timerSecondsLeft, setTimerSecondsLeft] = useState(25 * 60);
  const [timerRunning, setTimerRunning] = useState(false);
  const [selectedFocusTaskId, setSelectedFocusTaskId] = useState('');
  const [focusSoundOn, setFocusSoundOn] = useState(true);
  const [focusCompletionBanner, setFocusCompletionBanner] = useState('');

  const totalTimerSeconds = useMemo(() => {
    if (timerMode === 'focus') return Math.max(1, focusMinutes) * 60;
    if (timerMode === 'short_break') return Math.max(1, shortBreakMinutes) * 60;
    return Math.max(1, longBreakMinutes) * 60;
  }, [timerMode, focusMinutes, shortBreakMinutes, longBreakMinutes]);

  const selectedFocusTask = useMemo(
    () => activeTasks.find((t) => t.taskId === selectedFocusTaskId && t.status !== 'completed') || null,
    [activeTasks, selectedFocusTaskId]
  );

  useEffect(() => {
    if (!timerRunning) return;
    const modeLabels: Record<FocusModeType, string> = {
      focus: 'Deep Focus',
      short_break: 'Short Break',
      long_break: 'Long Break',
    };
    const timer = window.setInterval(() => {
      setTimerSecondsLeft((prev) => {
        if (prev <= 1) {
          window.clearInterval(timer);
          setTimerRunning(false);
          const mins = Math.round(totalTimerSeconds / 60);
          saveFocusSession(focusScopeId, {
            mode: timerMode,
            durationMinutes: mins,
            taskTitle: selectedFocusTask?.title || '',
            completedAt: new Date().toISOString(),
          });
          setFocusSessionsTick((n) => n + 1);
          const msg = `${modeLabels[timerMode]} complete (${mins}m)${
            selectedFocusTask ? ` · ${selectedFocusTask.title}` : ''
          }`;
          setFocusCompletionBanner(msg);
          showToast(msg);
          if (focusSoundOn && effectiveSettings.soundTone !== 'none') {
            playNotificationSound(effectiveSettings.soundTone);
          }
          window.setTimeout(() => setFocusCompletionBanner(''), 5000);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(timer);
  }, [
    timerRunning,
    timerMode,
    focusScopeId,
    selectedFocusTask,
    focusSoundOn,
    effectiveSettings.soundTone,
    totalTimerSeconds,
    showToast,
  ]);

  const timerState: FocusTimerSnapshot = useMemo(
    () => ({
      mode: timerMode,
      running: timerRunning,
      secondsLeft: timerSecondsLeft,
      totalSeconds: totalTimerSeconds,
      focusMinutes,
      shortBreakMinutes,
      longBreakMinutes,
      selectedTaskId: selectedFocusTaskId,
      soundOn: focusSoundOn,
      completionBanner: focusCompletionBanner,
    }),
    [
      timerMode,
      timerRunning,
      timerSecondsLeft,
      totalTimerSeconds,
      focusMinutes,
      shortBreakMinutes,
      longBreakMinutes,
      selectedFocusTaskId,
      focusSoundOn,
      focusCompletionBanner,
    ]
  );

  const timerControls: FocusTimerControls = useMemo(
    () => ({
      startTimer: (options) => {
        const nextMode = options?.mode || timerMode;
        const defaultMins =
          nextMode === 'focus'
            ? focusMinutes
            : nextMode === 'short_break'
            ? shortBreakMinutes
            : longBreakMinutes;
        const customMins =
          options?.minutes !== undefined
            ? Math.max(1, Math.min(120, Math.round(options.minutes)))
            : undefined;
        const effectiveMins = customMins ?? defaultMins;

        if (customMins !== undefined) {
          if (nextMode === 'focus') setFocusMinutesState(customMins);
          else if (nextMode === 'short_break') setShortBreakMinutesState(Math.min(30, customMins));
          else setLongBreakMinutesState(Math.min(60, Math.max(5, customMins)));
        }

        const modeChanged = nextMode !== timerMode;
        setTimerMode(nextMode);
        if (customMins !== undefined || modeChanged || timerSecondsLeft <= 0) {
          setTimerSecondsLeft(effectiveMins * 60);
        }
        setTimerRunning(true);
        return { mode: nextMode, minutes: effectiveMins };
      },
      pauseTimer: () => {
        setTimerRunning(false);
      },
      toggleTimer: () => {
        if (timerSecondsLeft === 0) {
          setTimerSecondsLeft(totalTimerSeconds);
        }
        setTimerRunning((v) => !v);
      },
      resetTimer: (minutes) => {
        setTimerRunning(false);
        if (minutes !== undefined) {
          const clamped = Math.max(1, Math.min(120, Math.round(minutes)));
          if (timerMode === 'focus') setFocusMinutesState(clamped);
          else if (timerMode === 'short_break') setShortBreakMinutesState(Math.min(30, clamped));
          else setLongBreakMinutesState(Math.min(60, Math.max(5, clamped)));
          setTimerSecondsLeft(clamped * 60);
        } else {
          setTimerSecondsLeft(totalTimerSeconds);
        }
      },
      switchMode: (nextMode) => {
        setTimerRunning(false);
        setTimerMode(nextMode);
        const mins =
          nextMode === 'focus'
            ? focusMinutes
            : nextMode === 'short_break'
            ? shortBreakMinutes
            : longBreakMinutes;
        setTimerSecondsLeft(Math.max(1, mins) * 60);
      },
      setFocusMinutes: (val) => {
        const clamped = Math.max(1, Math.min(120, Math.round(val) || 25));
        setFocusMinutesState(clamped);
        if (timerMode === 'focus' && !timerRunning) setTimerSecondsLeft(clamped * 60);
      },
      setShortBreakMinutes: (val) => {
        const clamped = Math.max(1, Math.min(30, Math.round(val) || 5));
        setShortBreakMinutesState(clamped);
        if (timerMode === 'short_break' && !timerRunning) setTimerSecondsLeft(clamped * 60);
      },
      setLongBreakMinutes: (val) => {
        const clamped = Math.max(5, Math.min(60, Math.round(val) || 15));
        setLongBreakMinutesState(clamped);
        if (timerMode === 'long_break' && !timerRunning) setTimerSecondsLeft(clamped * 60);
      },
      setSelectedTaskId: setSelectedFocusTaskId,
      setSoundOn: setFocusSoundOn,
    }),
    [
      timerMode,
      timerRunning,
      timerSecondsLeft,
      totalTimerSeconds,
      focusMinutes,
      shortBreakMinutes,
      longBreakMinutes,
    ]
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

  // Animated Loading Splash (skipped if visitor already has an active local Guest session)
  if ((!authReady && !guestActive) || migratingGuest) {
    return (
      <div className="min-h-screen editorial-canvas flex flex-col items-center justify-center p-6">
        <motion.div
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.25 }}
          className="flex flex-col items-center gap-4"
        >
          <div className="w-12 h-12 rounded-xl bg-[#252821] dark:bg-[#1D2330] border border-[#9B8054]/40 dark:border-[#C6A66B]/40 flex items-center justify-center text-[#F5F1E8] dark:text-[#C6A66B] font-editorial text-xl">
            F
          </div>
          <div className="flex items-center gap-2.5 text-sm font-medium text-[#77786F] dark:text-[#A7A9B1]">
            <span className="w-4 h-4 rounded-full border-2 border-[#9B8054]/30 dark:border-[#C6A66B]/30 border-t-[#9B8054] dark:border-t-[#C6A66B] animate-spin" />
            {migratingGuest ? 'Syncing your guest workspace...' : 'Preparing FocusAI...'}
          </div>
        </motion.div>
      </div>
    );
  }

  // Email verification gate for newly signed-up Email/Password accounts
  if (user && !user.emailVerified) {
    return (
      <EmailVerificationGate
        user={user}
        onVerified={async () => {
          const verifiedUser = auth.currentUser || user;
          setDataLoading(true);
          try {
            await ensureFreshVerifiedIdToken(verifiedUser);
            if (upgradingFromGuestRef.current || guestActiveRef.current) {
              await runGuestMigrationIfNeeded(verifiedUser);
            } else {
              await ensureUserProfile(verifiedUser);
            }
            setUser(verifiedUser);
            setVerifiedTick((t) => t + 1);
          } catch (err) {
            setDataLoading(false);
            throw err;
          }
        }}
      />
    );
  }

  // Optional Guest -> Account upgrade screen
  if (!user && upgradingFromGuest) {
    return (
      <AuthScreen
        initialMode="signup"
        isUpgradeFromGuest
        hasExistingGuestData={hasSavedGuestWorkspace()}
        onContinueAsGuest={() => setUpgradingFromGuest(false)}
        onCancelUpgrade={() => setUpgradingFromGuest(false)}
      />
    );
  }

  // Public Welcome Screen (Continue as Guest is the primary option — no login required)
  if (!user && !guestActive) {
    return (
      <AuthScreen
        initialMode="welcome"
        hasExistingGuestData={hasSavedGuestWorkspace()}
        onContinueAsGuest={handleContinueAsGuest}
      />
    );
  }

  return (
    <div className="min-h-screen w-full overflow-x-clip editorial-canvas flex">
      {/* Desktop Collapsible Editorial Sidebar */}
      <motion.aside
        animate={{ width: sidebarCollapsed ? 76 : 256 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="hidden md:flex md:flex-col shrink-0 bg-[#ECE8DF] dark:bg-[#171B24] border-r border-[#E4DED3] dark:border-[#303541] sticky top-0 h-screen z-30"
      >
        {/* Brand Row */}
        <div
          className={`h-16 flex items-center border-b border-[#E4DED3] dark:border-[#303541] ${
            sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-5'
          }`}
        >
          <button
            type="button"
            onClick={() => navigateTo('dashboard')}
            className="flex items-center gap-3 min-w-0 focus:outline-none group"
            title="FocusAI Dashboard"
          >
            <span className="w-8 h-8 rounded-lg bg-[#252821] dark:bg-[#1D2330] border border-[#9B8054]/35 dark:border-[#C6A66B]/35 flex items-center justify-center text-[#F5F1E8] dark:text-[#C6A66B] font-editorial text-base shrink-0">
              F
            </span>
            {!sidebarCollapsed && (
              <span className="text-lg font-medium tracking-tight font-editorial text-[#252821] dark:text-[#F5F1E8] whitespace-nowrap">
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
              className="p-1.5 text-[#77786F] hover:text-[#252821] dark:text-[#A7A9B1] dark:hover:text-[#F5F1E8] hover:bg-[#E4DED3]/60 dark:hover:bg-[#1D2330] rounded-lg transition-colors shrink-0"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Navigation Links */}
        <nav
          className="flex-1 px-3 py-5 space-y-1 overflow-y-auto"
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
                } py-2.5 text-[13.5px] font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'text-[#252821] dark:text-[#F5F1E8]'
                    : 'text-[#77786F] dark:text-[#A7A9B1] hover:text-[#252821] dark:hover:text-[#F5F1E8] hover:bg-[#E4DED3]/45 dark:hover:bg-[#1D2330]/65'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="active-nav-indicator"
                    transition={{ type: 'spring', stiffness: 420, damping: 36 }}
                    className="absolute inset-0 rounded-lg bg-[#FFFEFA] dark:bg-[#1D2330] border border-[#E4DED3] dark:border-[#303541] shadow-2xs"
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10 flex items-center gap-3 min-w-0">
                  <Icon
                    className={`w-4 h-4 shrink-0 transition-colors ${
                      active
                        ? 'text-[#9B8054] dark:text-[#C6A66B]'
                        : 'text-[#77786F] dark:text-[#A7A9B1]'
                    }`}
                  />
                  {!sidebarCollapsed && <span className="truncate">{item.label}</span>}
                </span>
                {!sidebarCollapsed && item.id === 'reminders' && overdueCount > 0 && (
                  <span className="relative z-10 text-xs font-mono-tabular font-semibold text-[#B94A48] dark:text-[#E07A73]">
                    {overdueCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        {/* Expand button when collapsed */}
        {sidebarCollapsed && (
          <div className="px-3 pb-2 flex justify-center">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Expand sidebar"
              title="Expand sidebar"
              className="p-2 text-[#77786F] hover:text-[#252821] dark:text-[#A7A9B1] dark:hover:text-[#F5F1E8] hover:bg-[#E4DED3]/60 dark:hover:bg-[#1D2330] rounded-lg transition-colors"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Account / Guest Footer */}
        <div className="p-3 border-t border-[#E4DED3] dark:border-[#303541] space-y-2.5">
          {isGuest && !sidebarCollapsed && (
            <button
              type="button"
              onClick={handleStartAccountUpgrade}
              className="w-full flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-[#252821] dark:text-[#F5F1E8] bg-[#FFFEFA] dark:bg-[#1D2330] hover:border-[#9B8054] dark:hover:border-[#C6A66B] border border-[#E4DED3] dark:border-[#303541] rounded-lg transition-colors whitespace-nowrap"
            >
              <CloudUpload className="w-3.5 h-3.5 text-[#9B8054] dark:text-[#C6A66B] shrink-0" />
              <span>Save & Sync Account</span>
            </button>
          )}

          <div
            className={`flex items-center ${
              sidebarCollapsed ? 'flex-col gap-2' : 'justify-between gap-2'
            }`}
          >
            <button
              type="button"
              onClick={() => navigateTo('profile')}
              title={isGuest ? `${effectiveDisplayName} (Guest Mode)` : effectiveDisplayName}
              className={`flex items-center gap-2.5 min-w-0 text-left rounded-lg p-1.5 transition-colors ${
                activeSection === 'profile'
                  ? 'bg-[#FFFEFA] dark:bg-[#1D2330]'
                  : 'hover:bg-[#E4DED3]/50 dark:hover:bg-[#1D2330]/70'
              }`}
            >
              {user?.photoURL ? (
                <img
                  src={user.photoURL}
                  alt={effectiveDisplayName}
                  referrerPolicy="no-referrer"
                  className="w-8 h-8 rounded-full object-cover border border-[#E4DED3] dark:border-[#303541] shrink-0"
                />
              ) : (
                <span className="w-8 h-8 rounded-full bg-[#FFFEFA] dark:bg-[#1D2330] border border-[#E4DED3] dark:border-[#303541] text-[#9B8054] dark:text-[#C6A66B] text-xs font-semibold flex items-center justify-center shrink-0">
                  {initials}
                </span>
              )}
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <p className="text-xs font-semibold text-[#252821] dark:text-[#F5F1E8] truncate">
                    {effectiveDisplayName}
                  </p>
                  <p className="text-[11px] text-[#77786F] dark:text-[#A7A9B1] truncate">
                    {isGuest ? 'Guest Mode' : effectiveTimezone}
                  </p>
                </div>
              )}
            </button>

            <button
              type="button"
              onClick={() => (isGuest ? handleExitGuestMode() : void handleSignOut())}
              title={isGuest ? 'Exit Guest Mode' : 'Sign out'}
              aria-label={isGuest ? 'Exit Guest Mode' : 'Sign out'}
              className="p-2 text-[#77786F] hover:text-[#B94A48] dark:text-[#A7A9B1] dark:hover:text-[#E07A73] hover:bg-[#E4DED3]/50 dark:hover:bg-[#1D2330] rounded-lg transition-colors shrink-0"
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
              className="fixed inset-0 bg-[#10131A]/65 backdrop-blur-xs"
              onClick={() => setMobileMenuOpen(false)}
            />
            <motion.div
              initial={{ x: '-100%' }}
              animate={{ x: 0 }}
              exit={{ x: '-100%' }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="relative w-72 max-w-[85vw] bg-[#F5F2EC] dark:bg-[#171B24] border-r border-[#E4DED3] dark:border-[#303541] flex flex-col h-full z-50 shadow-2xl"
            >
              <div className="h-14 px-4 flex items-center justify-between border-b border-[#E4DED3] dark:border-[#303541] shrink-0">
                <div className="flex items-center gap-2.5">
                  <span className="w-7 h-7 rounded-lg bg-[#252821] dark:bg-[#1D2330] border border-[#9B8054]/35 dark:border-[#C6A66B]/35 flex items-center justify-center text-[#F5F1E8] dark:text-[#C6A66B] font-editorial text-sm">
                    F
                  </span>
                  <span className="text-base font-medium font-editorial text-[#252821] dark:text-[#F5F1E8]">
                    FocusAI
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Close navigation"
                  onClick={() => setMobileMenuOpen(false)}
                  className="min-h-[44px] min-w-[44px] -mr-2 flex items-center justify-center text-[#77786F] hover:text-[#252821] dark:text-[#A7A9B1] dark:hover:text-[#F5F1E8] rounded-lg"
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
                      className={`w-full min-h-[44px] flex items-center justify-between px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors ${
                        active
                          ? 'bg-[#FFFEFA] dark:bg-[#1D2330] text-[#252821] dark:text-[#F5F1E8] border border-[#E4DED3] dark:border-[#303541]'
                          : 'text-[#77786F] dark:text-[#A7A9B1] hover:bg-[#ECE8DF] dark:hover:bg-[#1D2330]/60'
                      }`}
                    >
                      <span className="flex items-center gap-3">
                        <Icon
                          className={`w-4 h-4 shrink-0 ${
                            active
                              ? 'text-[#9B8054] dark:text-[#C6A66B]'
                              : 'text-[#77786F] dark:text-[#A7A9B1]'
                          }`}
                        />
                        <span>{item.label}</span>
                      </span>
                      {item.id === 'reminders' && overdueCount > 0 && (
                        <span className="text-xs font-mono-tabular font-semibold text-[#B94A48] dark:text-[#E07A73]">
                          {overdueCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </nav>

              <div className="p-4 border-t border-[#E4DED3] dark:border-[#303541] space-y-3 shrink-0">
                <button
                  type="button"
                  onClick={() => navigateTo('profile')}
                  className="w-full flex items-center gap-2.5 min-w-0 px-1.5 py-1 text-left rounded-lg hover:bg-[#ECE8DF] dark:hover:bg-[#1D2330]"
                >
                  <span className="w-8 h-8 rounded-full bg-[#FFFEFA] dark:bg-[#1D2330] border border-[#E4DED3] dark:border-[#303541] text-[#9B8054] dark:text-[#C6A66B] text-xs font-semibold flex items-center justify-center shrink-0">
                    {initials}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-[#252821] dark:text-[#F5F1E8] truncate">
                      {effectiveDisplayName}
                    </p>
                    <p className="text-xs text-[#77786F] dark:text-[#A7A9B1] truncate">
                      {isGuest ? 'Guest Mode · Local browser storage' : effectiveTimezone}
                    </p>
                  </div>
                </button>

                {isGuest && (
                  <button
                    type="button"
                    onClick={handleStartAccountUpgrade}
                    className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3.5 py-2.5 text-sm font-medium btn-editorial-primary rounded-lg"
                  >
                    <CloudUpload className="w-4 h-4 shrink-0" />
                    Create Account & Sync
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => (isGuest ? handleExitGuestMode() : void handleSignOut())}
                  className="w-full min-h-[44px] flex items-center justify-center gap-2 px-3.5 py-2.5 text-sm font-medium btn-editorial-secondary rounded-lg"
                >
                  <LogOut className="w-4 h-4 shrink-0" />
                  {isGuest ? 'Exit Guest Mode' : 'Sign Out'}
                </button>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb left, 1 Primary CTA right */}
        <header className="h-14 sm:h-16 px-4 sm:px-6 lg:px-10 bg-[#F5F2EC]/90 dark:bg-[#10131A]/90 backdrop-blur-md border-b border-[#E4DED3] dark:border-[#303541] flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-2.5 sm:gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden min-h-[44px] min-w-[44px] -ml-1.5 flex items-center justify-center text-[#77786F] dark:text-[#A7A9B1] hover:bg-[#ECE8DF] dark:hover:bg-[#1D2330] rounded-lg shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-[#77786F] dark:text-[#A7A9B1] hidden sm:inline whitespace-nowrap font-editorial">
                FocusAI
              </span>
              <span
                className="text-[#D4CEC2] dark:text-[#303541] hidden sm:inline"
                aria-hidden="true"
              >
                /
              </span>
              <h1 className="text-[15px] font-semibold tracking-tight text-[#252821] dark:text-[#F5F1E8] truncate">
                {SECTION_LABELS[activeSection]}
              </h1>
              {isGuest && (
                <span className="text-xs font-medium text-[#9B8054] dark:text-[#C6A66B] whitespace-nowrap shrink-0">
                  · Guest Mode
                </span>
              )}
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
                className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[40px] sm:min-h-[36px] py-2 text-xs font-semibold btn-editorial-primary rounded-lg whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>New Task</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => handleOpenNewReminder()}
                className="inline-flex items-center justify-center gap-1.5 px-4 min-h-[40px] sm:min-h-[36px] py-2 text-xs font-semibold btn-editorial-primary rounded-lg whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>New Reminder</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 w-full min-w-0 px-4 py-5 sm:px-6 sm:py-8 lg:px-10 lg:py-9 max-w-[1320px] mx-auto">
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
                  dailyGoal={activeProfile?.dailyGoal || 5}
                  reminders={activeReminders}
                  tasks={activeTasks}
                  focusSessions={focusSessions}
                  timezone={effectiveTimezone}
                  defaultReminderTime={effectiveSettings.defaultTime}
                  defaultSnoozeMinutes={effectiveSettings.snoozeDefaultMinutes}
                  nowMs={nowMs}
                  loading={isDataLoading}
                  onQuickCreateReminder={async (input) => {
                    await handleSaveReminder(input);
                  }}
                  onQuickCreateTask={async (input) => {
                    await handleSaveTask(input);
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
                  onSeedSampleSchedule={handleSeedSampleSchedule}
                />
              )}

              {activeSection === 'reminders' && (
                <RemindersView
                  reminders={activeReminders}
                  tasks={activeTasks}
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
                  tasks={activeTasks}
                  reminders={activeReminders}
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
                  reminders={activeReminders}
                  tasks={activeTasks}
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

              {activeSection === 'focus' && (
                <FocusView
                  tasks={activeTasks}
                  sessions={focusSessions}
                  timerState={timerState}
                  timerControls={timerControls}
                  onCompleteTask={(t) => handleUpdateTaskStatus(t, 'completed')}
                />
              )}

              {activeSection === 'analytics' && (
                <AnalyticsView
                  reminders={activeReminders}
                  tasks={activeTasks}
                  focusSessions={focusSessions}
                  dailyGoal={activeProfile?.dailyGoal || 5}
                  timezone={effectiveTimezone}
                />
              )}

              {activeSection === 'assistant' && (
                <AssistantView
                  userMode={userMode}
                  messages={activeAiMessages}
                  tasks={activeTasks}
                  reminders={activeReminders}
                  userName={effectiveDisplayName}
                  roleTitle={activeProfile?.roleTitle}
                  dailyGoal={activeProfile?.dailyGoal}
                  focusNote={activeProfile?.bio || ''}
                  timezone={effectiveTimezone}
                  browserPermission={browserPermission}
                  timerState={timerState}
                  timerControls={timerControls}
                  onSaveMessage={handleSaveAiMessage}
                  onClearMessages={handleClearAiMessages}
                  onCreateTask={async (input) => handleSaveTask(input)}
                  onUpdateTask={handlePatchTask}
                  onCompleteTask={(t) => handleUpdateTaskStatus(t, 'completed')}
                  onDeleteTask={handleDeleteTask}
                  onCreateReminder={async (input) => handleSaveReminder(input)}
                  onCompleteReminder={handleCompleteReminder}
                  onSnoozeReminder={handleSnoozeReminder}
                  onUpdateFocusNote={async (bio) => handleUpdateProfile({ bio })}
                  onNavigate={navigateTo}
                />
              )}

              {activeSection === 'profile' && activeProfile && (
                <ProfileView
                  userMode={userMode}
                  user={user}
                  profile={activeProfile}
                  tasks={activeTasks}
                  reminders={activeReminders}
                  onUpdateProfile={handleUpdateProfile}
                  onNavigate={navigateTo}
                  onStartAccountUpgrade={handleStartAccountUpgrade}
                  onExitGuestMode={handleExitGuestMode}
                  onClearGuestData={handleClearGuestData}
                />
              )}

              {activeSection === 'settings' && activeProfile && (
                <SettingsView
                  userMode={userMode}
                  user={user}
                  profile={activeProfile}
                  onUpdateProfile={handleUpdateProfile}
                  onPermissionSync={() =>
                    setBrowserPermission(getNotificationCapability().permission)
                  }
                  onStartAccountUpgrade={handleStartAccountUpgrade}
                  onExitGuestMode={handleExitGuestMode}
                  onClearGuestData={handleClearGuestData}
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
            className="fixed bottom-4 left-4 right-4 sm:left-auto sm:right-5 sm:max-w-md z-40 bg-[#252821] dark:bg-[#1D2330] text-[#FFFEFA] dark:text-[#F5F1E8] border border-[#303541] text-xs font-medium px-4 py-3 rounded-lg shadow-xl flex items-center gap-2.5"
          >
            <CheckCircle2 className="w-4 h-4 text-[#C6A66B] shrink-0" />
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
        tasks={activeTasks}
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
