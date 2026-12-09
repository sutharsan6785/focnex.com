import {
  AiMessageItem,
  AppTheme,
  CATEGORIES,
  FocusSessionItem,
  NOTIFICATION_TYPES,
  NotificationSettings,
  ReminderFormInput,
  ReminderItem,
  REPEAT_OPTIONS,
  TaskFormInput,
  TaskItem,
  UserProfile,
  VALIDATION_LIMITS,
} from '../types';
import {
  computeNextRecurringDate,
  detectBrowserTimezone,
  epochMsToDateTimeInTimezone,
  getTodayInTimezone,
} from '../utils/datetime';
import { createDefaultNotificationSettings } from './firestoreService';

const GUEST_WORKSPACE_KEY = 'focusai_guest_workspace_v1';
const GUEST_ACTIVE_KEY = 'focusai_guest_active_v1';
const FOCUS_SESSIONS_PREFIX = 'focusai_focus_sessions_v1_';

export interface GuestWorkspaceData {
  version: 1;
  guestId: string;
  profile: UserProfile;
  tasks: TaskItem[];
  reminders: ReminderItem[];
  aiMessages: AiMessageItem[];
  createdAtIso: string;
  updatedAtIso: string;
}

function generateLocalId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

function clampStr(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

export function createDefaultGuestProfile(guestId: string): UserProfile {
  return {
    userId: guestId,
    displayName: 'Guest',
    email: '',
    roleTitle: 'Guest Mode',
    bio: '',
    dailyGoal: 5,
    timezone: detectBrowserTimezone(),
    theme: 'dark',
    notificationSettings: createDefaultNotificationSettings(),
  };
}

function createFreshGuestWorkspace(): GuestWorkspaceData {
  const nowIso = new Date().toISOString();
  const guestId = generateLocalId('guest');
  return {
    version: 1,
    guestId,
    profile: createDefaultGuestProfile(guestId),
    tasks: [],
    reminders: [],
    aiMessages: [],
    createdAtIso: nowIso,
    updatedAtIso: nowIso,
  };
}

function sanitizeNotificationSettings(raw: unknown): NotificationSettings {
  const defaults = createDefaultNotificationSettings();
  if (!raw || typeof raw !== 'object') return defaults;
  const obj = raw as Partial<NotificationSettings>;
  return {
    enabled: Boolean(obj.enabled),
    permissionStatus:
      obj.permissionStatus === 'granted' ||
      obj.permissionStatus === 'denied' ||
      obj.permissionStatus === 'unsupported' ||
      obj.permissionStatus === 'default'
        ? obj.permissionStatus
        : defaults.permissionStatus,
    defaultTime:
      typeof obj.defaultTime === 'string' && VALIDATION_LIMITS.timePattern.test(obj.defaultTime)
        ? obj.defaultTime
        : defaults.defaultTime,
    soundEnabled: obj.soundEnabled !== undefined ? Boolean(obj.soundEnabled) : defaults.soundEnabled,
    soundTone:
      obj.soundTone === 'chime' ||
      obj.soundTone === 'bell' ||
      obj.soundTone === 'soft' ||
      obj.soundTone === 'none'
        ? obj.soundTone
        : defaults.soundTone,
    upcomingAlertsEnabled:
      obj.upcomingAlertsEnabled !== undefined
        ? Boolean(obj.upcomingAlertsEnabled)
        : defaults.upcomingAlertsEnabled,
    upcomingLeadMinutes: Math.max(
      1,
      Math.min(120, Math.round(Number(obj.upcomingLeadMinutes) || defaults.upcomingLeadMinutes))
    ),
    notifyOnDue: obj.notifyOnDue !== undefined ? Boolean(obj.notifyOnDue) : defaults.notifyOnDue,
    notifyOnOverdue:
      obj.notifyOnOverdue !== undefined ? Boolean(obj.notifyOnOverdue) : defaults.notifyOnOverdue,
    snoozeDefaultMinutes: Math.max(
      1,
      Math.min(1440, Math.round(Number(obj.snoozeDefaultMinutes) || defaults.snoozeDefaultMinutes))
    ),
    backgroundPushEnabled: false,
    fcmToken: '',
  };
}

function sanitizeWorkspace(raw: unknown): GuestWorkspaceData {
  if (!raw || typeof raw !== 'object') return createFreshGuestWorkspace();
  const obj = raw as Partial<GuestWorkspaceData>;
  const guestId =
    typeof obj.guestId === 'string' && VALIDATION_LIMITS.idPattern.test(obj.guestId)
      ? obj.guestId.slice(0, 64)
      : generateLocalId('guest');
  const defaultProfile = createDefaultGuestProfile(guestId);
  const rawProf = (obj.profile || {}) as Partial<UserProfile>;

  const profile: UserProfile = {
    userId: guestId,
    displayName: clampStr(rawProf.displayName, VALIDATION_LIMITS.displayNameMaxLength, 'Guest') || 'Guest',
    email: '',
    roleTitle: clampStr(rawProf.roleTitle, VALIDATION_LIMITS.roleTitleMaxLength, 'Guest Mode'),
    bio: clampStr(rawProf.bio, VALIDATION_LIMITS.bioMaxLength, ''),
    dailyGoal: Math.max(
      VALIDATION_LIMITS.dailyGoalMin,
      Math.min(VALIDATION_LIMITS.dailyGoalMax, Math.round(Number(rawProf.dailyGoal) || 5))
    ),
    timezone:
      typeof rawProf.timezone === 'string' && VALIDATION_LIMITS.timezonePattern.test(rawProf.timezone)
        ? rawProf.timezone.slice(0, VALIDATION_LIMITS.timezoneMaxLength)
        : defaultProfile.timezone,
    theme: rawProf.theme === 'light' || rawProf.theme === 'dark' ? rawProf.theme : 'dark',
    notificationSettings: sanitizeNotificationSettings(rawProf.notificationSettings),
  };

  const tasks: TaskItem[] = Array.isArray(obj.tasks)
    ? obj.tasks
        .filter((t): t is TaskItem => Boolean(t && typeof t === 'object' && typeof t.title === 'string'))
        .slice(0, 500)
        .map((t) => ({
          taskId:
            typeof t.taskId === 'string' && VALIDATION_LIMITS.idPattern.test(t.taskId)
              ? t.taskId
              : generateLocalId('gtask'),
          userId: guestId,
          title: clampStr(t.title, VALIDATION_LIMITS.titleMaxLength, 'Untitled Task'),
          description: clampStr(t.description, VALIDATION_LIMITS.descriptionMaxLength, ''),
          dueDate:
            typeof t.dueDate === 'string' && VALIDATION_LIMITS.datePattern.test(t.dueDate)
              ? t.dueDate
              : getTodayInTimezone(profile.timezone),
          dueTime:
            typeof t.dueTime === 'string' && VALIDATION_LIMITS.timePattern.test(t.dueTime)
              ? t.dueTime
              : '',
          category: CATEGORIES.includes(t.category) ? t.category : 'General',
          priority:
            t.priority === 'low' || t.priority === 'medium' || t.priority === 'high'
              ? t.priority
              : 'medium',
          status:
            t.status === 'todo' || t.status === 'in_progress' || t.status === 'completed'
              ? t.status
              : 'todo',
        }))
    : [];

  const reminders: ReminderItem[] = Array.isArray(obj.reminders)
    ? obj.reminders
        .filter(
          (r): r is ReminderItem => Boolean(r && typeof r === 'object' && typeof r.title === 'string')
        )
        .slice(0, 500)
        .map((r) => ({
          reminderId:
            typeof r.reminderId === 'string' && VALIDATION_LIMITS.idPattern.test(r.reminderId)
              ? r.reminderId
              : generateLocalId('grem'),
          userId: guestId,
          title: clampStr(r.title, VALIDATION_LIMITS.titleMaxLength, 'Reminder'),
          description: clampStr(r.description, VALIDATION_LIMITS.descriptionMaxLength, ''),
          date:
            typeof r.date === 'string' && VALIDATION_LIMITS.datePattern.test(r.date)
              ? r.date
              : getTodayInTimezone(profile.timezone),
          time:
            typeof r.time === 'string' && VALIDATION_LIMITS.timePattern.test(r.time)
              ? r.time
              : '09:00',
          timezone:
            typeof r.timezone === 'string' && VALIDATION_LIMITS.timezonePattern.test(r.timezone)
              ? r.timezone
              : profile.timezone,
          taskId:
            typeof r.taskId === 'string' && VALIDATION_LIMITS.idPattern.test(r.taskId)
              ? r.taskId
              : '',
          category: CATEGORIES.includes(r.category) ? r.category : 'General',
          repeatType: REPEAT_OPTIONS.includes(r.repeatType) ? r.repeatType : 'Never',
          notificationType: NOTIFICATION_TYPES.includes(r.notificationType)
            ? r.notificationType
            : 'Both',
          status:
            r.status === 'scheduled' ||
            r.status === 'snoozed' ||
            r.status === 'completed' ||
            r.status === 'missed'
              ? r.status
              : 'scheduled',
          notificationEnabled: r.notificationEnabled !== undefined ? Boolean(r.notificationEnabled) : true,
          snoozedUntil: clampStr(r.snoozedUntil, VALIDATION_LIMITS.isoMaxLength, ''),
          lastNotifiedAt: clampStr(r.lastNotifiedAt, VALIDATION_LIMITS.isoMaxLength, ''),
          lastLeadNotifiedAt: clampStr(r.lastLeadNotifiedAt, VALIDATION_LIMITS.isoMaxLength, ''),
          completedAt: clampStr(r.completedAt, VALIDATION_LIMITS.isoMaxLength, ''),
        }))
    : [];

  const aiMessages: AiMessageItem[] = Array.isArray(obj.aiMessages)
    ? obj.aiMessages
        .filter(
          (m): m is AiMessageItem =>
            Boolean(m && typeof m === 'object' && typeof m.content === 'string')
        )
        .slice(-200)
        .map((m) => ({
          messageId:
            typeof m.messageId === 'string' && VALIDATION_LIMITS.idPattern.test(m.messageId)
              ? m.messageId
              : generateLocalId('gmsg'),
          userId: guestId,
          role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
          content: clampStr(m.content, VALIDATION_LIMITS.aiContentMaxLength, ''),
          actionSummary: clampStr(m.actionSummary, VALIDATION_LIMITS.aiActionSummaryMaxLength, ''),
        }))
        .filter((m) => m.content.length > 0)
    : [];

  return {
    version: 1,
    guestId,
    profile,
    tasks,
    reminders,
    aiMessages,
    createdAtIso: typeof obj.createdAtIso === 'string' ? obj.createdAtIso : new Date().toISOString(),
    updatedAtIso: typeof obj.updatedAtIso === 'string' ? obj.updatedAtIso : new Date().toISOString(),
  };
}

export function isGuestSessionActive(): boolean {
  try {
    return window.localStorage.getItem(GUEST_ACTIVE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setGuestSessionActive(active: boolean): void {
  try {
    if (active) {
      window.localStorage.setItem(GUEST_ACTIVE_KEY, '1');
    } else {
      window.localStorage.removeItem(GUEST_ACTIVE_KEY);
    }
  } catch {
    // Ignore storage quota / private-browsing exceptions
  }
}

export function hasSavedGuestWorkspace(): boolean {
  try {
    const raw = window.localStorage.getItem(GUEST_WORKSPACE_KEY);
    if (!raw) return false;
    const parsed = sanitizeWorkspace(JSON.parse(raw));
    return (
      parsed.tasks.length > 0 ||
      parsed.reminders.length > 0 ||
      parsed.aiMessages.length > 0 ||
      parsed.profile.displayName !== 'Guest'
    );
  } catch {
    return false;
  }
}

export function loadGuestWorkspace(): GuestWorkspaceData {
  try {
    const raw = window.localStorage.getItem(GUEST_WORKSPACE_KEY);
    if (!raw) {
      const fresh = createFreshGuestWorkspace();
      saveGuestWorkspace(fresh);
      return fresh;
    }
    return sanitizeWorkspace(JSON.parse(raw));
  } catch {
    const fresh = createFreshGuestWorkspace();
    saveGuestWorkspace(fresh);
    return fresh;
  }
}

export function saveGuestWorkspace(data: GuestWorkspaceData): void {
  try {
    const next: GuestWorkspaceData = {
      ...data,
      updatedAtIso: new Date().toISOString(),
    };
    window.localStorage.setItem(GUEST_WORKSPACE_KEY, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
}

export function clearGuestWorkspaceData(): void {
  try {
    const existing = loadGuestWorkspace();
    window.localStorage.removeItem(GUEST_WORKSPACE_KEY);
    window.localStorage.removeItem(`${FOCUS_SESSIONS_PREFIX}${existing.guestId}`);
  } catch {
    // Ignore storage errors
  }
}

// -----------------------------------------------------------------------------
// Guest Mutations (Mirror Firestore Service Semantics)
// -----------------------------------------------------------------------------

export function guestUpdateProfile(
  ws: GuestWorkspaceData,
  updates: {
    displayName?: string;
    roleTitle?: string;
    bio?: string;
    dailyGoal?: number;
    timezone?: string;
    theme?: AppTheme;
    notificationSettings?: NotificationSettings;
  }
): GuestWorkspaceData {
  const nextProfile: UserProfile = {
    ...ws.profile,
    ...(updates.displayName !== undefined
      ? {
          displayName:
            clampStr(updates.displayName, VALIDATION_LIMITS.displayNameMaxLength, 'Guest') ||
            'Guest',
        }
      : {}),
    ...(updates.roleTitle !== undefined
      ? { roleTitle: clampStr(updates.roleTitle, VALIDATION_LIMITS.roleTitleMaxLength) }
      : {}),
    ...(updates.bio !== undefined
      ? { bio: clampStr(updates.bio, VALIDATION_LIMITS.bioMaxLength) }
      : {}),
    ...(updates.dailyGoal !== undefined
      ? {
          dailyGoal: Math.max(
            VALIDATION_LIMITS.dailyGoalMin,
            Math.min(VALIDATION_LIMITS.dailyGoalMax, Math.round(Number(updates.dailyGoal) || 5))
          ),
        }
      : {}),
    ...(updates.timezone !== undefined ? { timezone: updates.timezone } : {}),
    ...(updates.theme !== undefined ? { theme: updates.theme } : {}),
    ...(updates.notificationSettings !== undefined
      ? { notificationSettings: sanitizeNotificationSettings(updates.notificationSettings) }
      : {}),
  };

  const next = { ...ws, profile: nextProfile };
  saveGuestWorkspace(next);
  return next;
}

export function guestCreateTask(
  ws: GuestWorkspaceData,
  input: TaskFormInput
): { workspace: GuestWorkspaceData; taskId: string } {
  const taskId = generateLocalId('gtask');
  const title = clampStr(input.title, VALIDATION_LIMITS.titleMaxLength);
  if (!title) throw new Error('Task title is required.');

  const task: TaskItem = {
    taskId,
    userId: ws.guestId,
    title,
    description: clampStr(input.description, VALIDATION_LIMITS.descriptionMaxLength),
    dueDate: VALIDATION_LIMITS.datePattern.test(input.dueDate)
      ? input.dueDate
      : getTodayInTimezone(ws.profile.timezone),
    dueTime: input.dueTime && VALIDATION_LIMITS.timePattern.test(input.dueTime) ? input.dueTime : '',
    category: input.category,
    priority: input.priority,
    status: input.status,
  };

  const tasks = [...ws.tasks, task].sort((a, b) =>
    `${a.dueDate} ${a.dueTime || '23:59'}`.localeCompare(`${b.dueDate} ${b.dueTime || '23:59'}`)
  );
  const next = { ...ws, tasks };
  saveGuestWorkspace(next);
  return { workspace: next, taskId };
}

export function guestUpdateTask(
  ws: GuestWorkspaceData,
  taskId: string,
  updates: Partial<TaskFormInput>
): GuestWorkspaceData {
  const tasks = ws.tasks
    .map((t) => {
      if (t.taskId !== taskId) return t;
      return {
        ...t,
        ...(updates.title !== undefined
          ? { title: clampStr(updates.title, VALIDATION_LIMITS.titleMaxLength, t.title) || t.title }
          : {}),
        ...(updates.description !== undefined
          ? { description: clampStr(updates.description, VALIDATION_LIMITS.descriptionMaxLength) }
          : {}),
        ...(updates.dueDate !== undefined && VALIDATION_LIMITS.datePattern.test(updates.dueDate)
          ? { dueDate: updates.dueDate }
          : {}),
        ...(updates.dueTime !== undefined
          ? {
              dueTime:
                updates.dueTime && VALIDATION_LIMITS.timePattern.test(updates.dueTime)
                  ? updates.dueTime
                  : '',
            }
          : {}),
        ...(updates.category !== undefined ? { category: updates.category } : {}),
        ...(updates.priority !== undefined ? { priority: updates.priority } : {}),
        ...(updates.status !== undefined ? { status: updates.status } : {}),
      };
    })
    .sort((a, b) =>
      `${a.dueDate} ${a.dueTime || '23:59'}`.localeCompare(`${b.dueDate} ${b.dueTime || '23:59'}`)
    );

  const next = { ...ws, tasks };
  saveGuestWorkspace(next);
  return next;
}

export function guestDeleteTask(ws: GuestWorkspaceData, taskId: string): GuestWorkspaceData {
  const tasks = ws.tasks.filter((t) => t.taskId !== taskId);
  const reminders = ws.reminders.map((r) =>
    r.taskId === taskId && r.status !== 'completed' ? { ...r, taskId: '' } : r
  );
  const next = { ...ws, tasks, reminders };
  saveGuestWorkspace(next);
  return next;
}

export function guestCreateReminder(
  ws: GuestWorkspaceData,
  input: ReminderFormInput
): { workspace: GuestWorkspaceData; reminderId: string } {
  const reminderId = generateLocalId('grem');
  const title = clampStr(input.title, VALIDATION_LIMITS.titleMaxLength);
  if (!title) throw new Error('Reminder title is required.');

  const rem: ReminderItem = {
    reminderId,
    userId: ws.guestId,
    title,
    description: clampStr(input.description, VALIDATION_LIMITS.descriptionMaxLength),
    date: VALIDATION_LIMITS.datePattern.test(input.date)
      ? input.date
      : getTodayInTimezone(ws.profile.timezone),
    time: VALIDATION_LIMITS.timePattern.test(input.time) ? input.time : '09:00',
    timezone: input.timezone || ws.profile.timezone,
    taskId: input.taskId || '',
    category: input.category,
    repeatType: input.repeatType,
    notificationType: input.notificationType,
    status: input.status,
    notificationEnabled: Boolean(input.notificationEnabled),
    snoozedUntil: '',
    lastNotifiedAt: '',
    lastLeadNotifiedAt: '',
    completedAt: input.status === 'completed' ? new Date().toISOString() : '',
  };

  const next = { ...ws, reminders: [...ws.reminders, rem] };
  saveGuestWorkspace(next);
  return { workspace: next, reminderId };
}

export function guestUpdateReminder(
  ws: GuestWorkspaceData,
  reminderId: string,
  updates: Partial<ReminderFormInput> & {
    resetNotificationTracking?: boolean;
    lastNotifiedAt?: string;
    lastLeadNotifiedAt?: string;
    snoozedUntil?: string;
  }
): GuestWorkspaceData {
  const reminders = ws.reminders.map((r) => {
    if (r.reminderId !== reminderId) return r;
    const updated: ReminderItem = {
      ...r,
      ...(updates.title !== undefined
        ? { title: clampStr(updates.title, VALIDATION_LIMITS.titleMaxLength, r.title) || r.title }
        : {}),
      ...(updates.description !== undefined
        ? { description: clampStr(updates.description, VALIDATION_LIMITS.descriptionMaxLength) }
        : {}),
      ...(updates.date !== undefined ? { date: updates.date } : {}),
      ...(updates.time !== undefined ? { time: updates.time } : {}),
      ...(updates.timezone !== undefined ? { timezone: updates.timezone } : {}),
      ...(updates.taskId !== undefined ? { taskId: updates.taskId } : {}),
      ...(updates.category !== undefined ? { category: updates.category } : {}),
      ...(updates.repeatType !== undefined ? { repeatType: updates.repeatType } : {}),
      ...(updates.notificationType !== undefined
        ? { notificationType: updates.notificationType }
        : {}),
      ...(updates.notificationEnabled !== undefined
        ? { notificationEnabled: Boolean(updates.notificationEnabled) }
        : {}),
      ...(updates.status !== undefined ? { status: updates.status } : {}),
      ...(updates.lastNotifiedAt !== undefined ? { lastNotifiedAt: updates.lastNotifiedAt } : {}),
      ...(updates.lastLeadNotifiedAt !== undefined
        ? { lastLeadNotifiedAt: updates.lastLeadNotifiedAt }
        : {}),
      ...(updates.snoozedUntil !== undefined ? { snoozedUntil: updates.snoozedUntil } : {}),
    };
    if (updates.resetNotificationTracking) {
      updated.lastNotifiedAt = '';
      updated.lastLeadNotifiedAt = '';
      updated.snoozedUntil = '';
    }
    return updated;
  });

  const next = { ...ws, reminders };
  saveGuestWorkspace(next);
  return next;
}

export function guestSnoozeReminder(
  ws: GuestWorkspaceData,
  reminder: ReminderItem,
  minutes: number
): GuestWorkspaceData {
  const targetMs = Date.now() + minutes * 60 * 1000;
  const targetIso = new Date(targetMs).toISOString();
  const tz = reminder.timezone || ws.profile.timezone;
  const { date, time } = epochMsToDateTimeInTimezone(targetMs, tz);

  return guestUpdateReminder(ws, reminder.reminderId, {
    status: 'snoozed',
    snoozedUntil: targetIso,
    date,
    time,
    lastNotifiedAt: '',
    lastLeadNotifiedAt: '',
  });
}

export function guestCompleteReminder(
  ws: GuestWorkspaceData,
  reminder: ReminderItem
): { workspace: GuestWorkspaceData; nextReminderId?: string } {
  const nowIso = new Date().toISOString();
  const reminders = ws.reminders.map((r) =>
    r.reminderId === reminder.reminderId
      ? { ...r, status: 'completed' as const, completedAt: nowIso, snoozedUntil: '' }
      : r
  );

  let nextReminderId: string | undefined;
  if (reminder.repeatType !== 'Never') {
    nextReminderId = generateLocalId('grem');
    const nextDate = computeNextRecurringDate(reminder.date, reminder.repeatType);
    reminders.push({
      ...reminder,
      reminderId: nextReminderId,
      date: nextDate,
      status: 'scheduled',
      snoozedUntil: '',
      lastNotifiedAt: '',
      lastLeadNotifiedAt: '',
      completedAt: '',
    });
  }

  const next = { ...ws, reminders };
  saveGuestWorkspace(next);
  return { workspace: next, nextReminderId };
}

export function guestDeleteReminder(ws: GuestWorkspaceData, reminderId: string): GuestWorkspaceData {
  const next = {
    ...ws,
    reminders: ws.reminders.filter((r) => r.reminderId !== reminderId),
  };
  saveGuestWorkspace(next);
  return next;
}

export function guestAddAiMessage(
  ws: GuestWorkspaceData,
  role: 'user' | 'assistant',
  content: string,
  actionSummary = ''
): GuestWorkspaceData {
  const clean = clampStr(content, VALIDATION_LIMITS.aiContentMaxLength);
  if (!clean) return ws;
  const msg: AiMessageItem = {
    messageId: generateLocalId('gmsg'),
    userId: ws.guestId,
    role,
    content: clean,
    actionSummary: clampStr(actionSummary, VALIDATION_LIMITS.aiActionSummaryMaxLength),
  };
  const next = { ...ws, aiMessages: [...ws.aiMessages, msg].slice(-200) };
  saveGuestWorkspace(next);
  return next;
}

export function guestClearAiMessages(ws: GuestWorkspaceData): GuestWorkspaceData {
  const next = { ...ws, aiMessages: [] };
  saveGuestWorkspace(next);
  return next;
}

export function guestSeedSampleSchedule(ws: GuestWorkspaceData): GuestWorkspaceData {
  const tz = ws.profile.timezone;
  const today = getTodayInTimezone(tz);
  const in10Min = epochMsToDateTimeInTimezone(Date.now() + 10 * 60 * 1000, tz);
  const in2Hrs = epochMsToDateTimeInTimezone(Date.now() + 2 * 60 * 60 * 1000, tz);
  const tomorrow = computeNextRecurringDate(today, 'Daily');
  const nextWeek = computeNextRecurringDate(today, 'Weekly');

  let curr = ws;
  const t1 = guestCreateTask(curr, {
    title: 'Finalize Distributed Systems Lab Report',
    description: 'Complete benchmark charts and verify consensus edge cases before submission.',
    dueDate: today,
    dueTime: in2Hrs.time,
    category: 'College',
    priority: 'high',
    status: 'in_progress',
  });
  curr = t1.workspace;

  const t2 = guestCreateTask(curr, {
    title: 'Prepare Weekly Project Sprint Review',
    description: 'Review milestones, unblock pending deliverables, and organize next week priorities.',
    dueDate: tomorrow,
    dueTime: '10:30',
    category: 'Project',
    priority: 'medium',
    status: 'todo',
  });
  curr = t2.workspace;

  curr = guestCreateReminder(curr, {
    title: 'Submit Distributed Systems Lab Report',
    description: 'Double-check PDF formatting and upload to the course portal.',
    date: in10Min.date,
    time: in10Min.time,
    timezone: tz,
    taskId: t1.taskId,
    category: 'College',
    repeatType: 'Never',
    notificationType: 'Both',
    status: 'scheduled',
    notificationEnabled: true,
  }).workspace;

  curr = guestCreateReminder(curr, {
    title: 'Daily Deep-Focus Study Block',
    description: '45 minutes of uninterrupted practice and active recall.',
    date: tomorrow,
    time: '09:00',
    timezone: tz,
    taskId: '',
    category: 'Study',
    repeatType: 'Daily',
    notificationType: 'Both',
    status: 'scheduled',
    notificationEnabled: true,
  }).workspace;

  curr = guestCreateReminder(curr, {
    title: 'Weekly Personal Planning & Reset',
    description: 'Clear overdue tasks, review goals, and schedule reminders.',
    date: nextWeek,
    time: '18:00',
    timezone: tz,
    taskId: '',
    category: 'Personal',
    repeatType: 'Weekly',
    notificationType: 'In-App',
    status: 'scheduled',
    notificationEnabled: true,
  }).workspace;

  return curr;
}

// -----------------------------------------------------------------------------
// Focus Mode Session History (Per-user local browser store — isolated by scopeId)
// -----------------------------------------------------------------------------

export function loadFocusSessions(scopeId: string): FocusSessionItem[] {
  try {
    const raw = window.localStorage.getItem(`${FOCUS_SESSIONS_PREFIX}${scopeId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.slice(0, 100) as FocusSessionItem[];
  } catch {
    return [];
  }
}

export function saveFocusSession(
  scopeId: string,
  session: Omit<FocusSessionItem, 'sessionId'>
): FocusSessionItem[] {
  const existing = loadFocusSessions(scopeId);
  const item: FocusSessionItem = {
    ...session,
    sessionId: generateLocalId('foc'),
  };
  const next = [item, ...existing].slice(0, 100);
  try {
    window.localStorage.setItem(`${FOCUS_SESSIONS_PREFIX}${scopeId}`, JSON.stringify(next));
  } catch {
    // Ignore storage errors
  }
  return next;
}
