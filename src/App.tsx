import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import {
  BarChart3,
  Bell,
  Calendar as CalendarIcon,
  CheckCircle2,
  CheckSquare,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Settings as SettingsIcon,
  X,
} from 'lucide-react';
import { AnalyticsView } from './components/AnalyticsView';
import { CalendarView } from './components/CalendarView';
import { DashboardView } from './components/DashboardView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { NotificationBanner } from './components/NotificationBanner';
import { ReminderModal } from './components/ReminderModal';
import { RemindersView } from './components/RemindersView';
import { SettingsView } from './components/SettingsView';
import { TaskModal } from './components/TaskModal';
import { TasksView } from './components/TasksView';
import { auth, googleProvider } from './firebase';
import { useReminderScheduler } from './hooks/useReminderScheduler';
import {
  completeReminder,
  createDefaultNotificationSettings,
  createReminder,
  createTask,
  deleteReminder,
  deleteTaskAndUnlinkReminders,
  ensureUserProfile,
  seedSampleSchedule,
  snoozeReminder,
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
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'reminders', label: 'Reminders', icon: Bell },
  { id: 'tasks', label: 'Tasks', icon: CheckSquare },
  { id: 'calendar', label: 'Calendar', icon: CalendarIcon },
  { id: 'analytics', label: 'Analytics', icon: BarChart3 },
  { id: 'settings', label: 'Settings', icon: SettingsIcon },
];

const SECTION_LABELS: Record<NavSection, string> = {
  dashboard: 'Dashboard',
  reminders: 'Reminders',
  tasks: 'Tasks',
  calendar: 'Calendar',
  analytics: 'Analytics',
  settings: 'Settings',
};

function FocusAIApp() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authError, setAuthError] = useState('');
  const [signingIn, setSigningIn] = useState(false);

  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [reminders, setReminders] = useState<ReminderItem[]>([]);
  const [dataLoading, setDataLoading] = useState(true);
  const [firestoreError, setFirestoreError] = useState<Error | null>(null);

  const [activeSection, setActiveSection] = useState<NavSection>('dashboard');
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

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.setTimeout(() => {
      setToastMessage((curr) => (curr === msg ? '' : curr));
    }, 3500);
  }, []);

  // Auth listener
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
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
        setDataLoading(false);
      }
    });
    return unsub;
  }, []);

  // Firestore real-time subscriptions (strictly auth-gated)
  useEffect(() => {
    if (!authReady || !user) return;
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

    return () => {
      unsubProfile();
      unsubTasks();
      unsubReminders();
    };
  }, [authReady, user]);

  // Apply light/dark theme class on <html>
  useEffect(() => {
    const theme = profile?.theme || 'light';
    document.documentElement.classList.toggle('dark', theme === 'dark');
  }, [profile?.theme]);

  const effectiveTimezone = profile?.timezone || detectBrowserTimezone();
  const effectiveSettings = useMemo<NotificationSettings>(
    () => profile?.notificationSettings || createDefaultNotificationSettings(),
    [profile?.notificationSettings]
  );

  // Handlers
  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError('');
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to complete Google sign-in. Please try again.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    await signOut(auth);
    setActiveSection('dashboard');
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
        showToast(`Completed "${rem.title}" · Next ${rem.repeatType.toLowerCase()} occurrence scheduled.`);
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
      showToast(`Snoozed "${rem.title}" for ${minutes >= 60 ? `${minutes / 60}h` : `${minutes}m`}.`);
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

  const { activeAlerts, nowMs, dismissAlert, dismissAlertsForReminder } = useReminderScheduler({
    reminders,
    settings: profile ? effectiveSettings : null,
    onSelectReminder: handleEditReminder,
    onCompleteReminder: handleCompleteReminder,
    onSnoozeReminder: handleSnoozeReminder,
  });

  // Count overdue/active reminders for subtle numeric navigation metadata (unboxed text, no pills)
  const overdueCount = useMemo(
    () =>
      reminders.filter(
        (r) =>
          r.status !== 'completed' &&
          (r.status === 'missed' || getEffectiveReminderEpochMs(r) < nowMs - 60000)
      ).length,
    [reminders, nowMs]
  );

  // Loading auth splash
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex items-center justify-center">
        <div className="text-sm font-medium text-slate-500 dark:text-slate-400">
          Loading FocusAI...
        </div>
      </div>
    );
  }

  // Unauthenticated Sign-In Screen
  if (!user) {
    return (
      <div className="min-h-screen bg-slate-50 dark:bg-slate-950 flex flex-col justify-between p-6">
        <header className="max-w-5xl w-full mx-auto flex items-center justify-between py-2">
          <span className="text-lg font-bold tracking-tight text-slate-900 dark:text-slate-100 font-display whitespace-nowrap shrink-0">
            FocusAI
          </span>
        </header>

        <main className="max-w-md w-full mx-auto my-auto py-12">
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-8">
            <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
              Sign in to FocusAI
            </h1>
            <p className="mt-2 text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              Manage your reminders, linked tasks, calendar schedule, and browser notification
              preferences with private Firestore sync.
            </p>

            {authError && (
              <div className="mt-4 p-3 text-xs text-red-700 dark:text-red-300 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg">
                {authError}
              </div>
            )}

            <button
              type="button"
              disabled={signingIn}
              onClick={() => void handleSignIn()}
              className="mt-6 w-full inline-flex items-center justify-center gap-2.5 px-4 py-2.5 text-sm font-medium text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-60 rounded-lg transition-colors"
            >
              {signingIn ? 'Signing in...' : 'Continue with Google'}
            </button>

            <div className="mt-6 pt-5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-500 dark:text-slate-400 space-y-1.5">
              <p>Each account accesses only its own Firestore reminders, tasks, and profile.</p>
              <p>Timezone-accurate scheduling with snooze, recurring rules, and desktop alerts.</p>
            </div>
          </div>
        </main>

        <footer className="max-w-5xl w-full mx-auto text-center text-xs text-slate-400 py-2">
          FocusAI Workspace
        </footer>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex">
      {/* Desktop Sidebar */}
      <aside className="hidden md:flex md:flex-col w-64 shrink-0 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 sticky top-0 h-screen">
        <div className="h-16 px-6 flex items-center border-b border-slate-200 dark:border-slate-800">
          <span className="text-lg font-bold tracking-tight font-display text-slate-900 dark:text-slate-100 whitespace-nowrap shrink-0">
            FocusAI
          </span>
        </div>

        <nav className="flex-1 px-3 py-4 space-y-1 overflow-y-auto" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveSection(item.id)}
                className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 hover:bg-slate-100/80 dark:hover:bg-slate-800/60'
                }`}
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </span>
                {item.id === 'reminders' && overdueCount > 0 && (
                  <span className="text-xs font-mono-tabular font-semibold text-red-600 dark:text-red-400">
                    {overdueCount}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                {profile?.displayName || user.displayName || 'User'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {effectiveTimezone}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void handleSignOut()}
              title="Sign out"
              aria-label="Sign out"
              className="p-2 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg transition-colors shrink-0"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-40 md:hidden flex">
          <div
            className="fixed inset-0 bg-slate-950/50"
            onClick={() => setMobileMenuOpen(false)}
          />
          <div className="relative w-64 max-w-[80vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex flex-col h-full z-50">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200 dark:border-slate-800">
              <span className="text-base font-bold font-display">FocusAI</span>
              <button
                type="button"
                aria-label="Close navigation"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 text-slate-500 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = activeSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center justify-between px-3 py-2.5 text-sm font-medium rounded-lg ${
                      active
                        ? 'bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <span className="flex items-center gap-3">
                      <Icon className="w-4 h-4" />
                      {item.label}
                    </span>
                    {item.id === 'reminders' && overdueCount > 0 && (
                      <span className="text-xs font-mono-tabular font-semibold text-red-600 dark:text-red-400">
                        {overdueCount}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200 dark:border-slate-800">
              <button
                type="button"
                onClick={() => void handleSignOut()}
                className="w-full flex items-center gap-2 px-3 py-2 text-sm font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
              >
                <LogOut className="w-4 h-4" />
                Sign Out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Top Bar Contract: Breadcrumb left, 1 Primary CTA right */}
        <header className="h-16 px-4 sm:px-8 bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-4 sticky top-0 z-20">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              aria-label="Open menu"
              onClick={() => setMobileMenuOpen(true)}
              className="md:hidden p-2 -ml-2 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-lg"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 dark:text-slate-500 hidden sm:inline whitespace-nowrap">
                FocusAI
              </span>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">
                /
              </span>
              <h1 className="text-base font-semibold text-slate-900 dark:text-slate-100 truncate">
                {SECTION_LABELS[activeSection]}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => handleOpenNewReminder()}
              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-white bg-blue-600 hover:bg-blue-700 rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              New Reminder
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          {activeSection === 'dashboard' && (
            <DashboardView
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
              onNavigate={setActiveSection}
              onOpenNewTask={() => {
                setEditingTask(null);
                setTaskDefaultDate(undefined);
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
              onOpenSettings={() => setActiveSection('settings')}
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

          {activeSection === 'settings' && profile && (
            <SettingsView
              profile={profile}
              onUpdateProfile={handleUpdateProfile}
              onPermissionSync={() =>
                setBrowserPermission(getNotificationCapability().permission)
              }
            />
          )}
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
      {toastMessage && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-40 bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium px-4 py-2.5 rounded-lg shadow-lg flex items-center gap-2"
        >
          <CheckCircle2 className="w-4 h-4 text-emerald-400 dark:text-emerald-600 shrink-0" />
          <span>{toastMessage}</span>
        </div>
      )}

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
