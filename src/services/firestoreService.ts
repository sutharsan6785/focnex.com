import { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../firebase';
import {
  AiMessageItem,
  AppTheme,
  NotificationSettings,
  ReminderFormInput,
  ReminderItem,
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
import { getNotificationCapability } from './pushArchitecture';

function generateSafeId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

function clampString(value: string, maxLen: number): string {
  return value.trim().slice(0, maxLen);
}

const VALID_PERMISSION_STATES = new Set(['default', 'granted', 'denied', 'unsupported']);

export async function ensureFreshVerifiedIdToken(user: User): Promise<void> {
  if (!user.emailVerified) return;
  try {
    const tokenResult = await user.getIdTokenResult();
    if (tokenResult.claims.email_verified !== true) {
      await user.getIdToken(true);
    }
  } catch {
    // Fallback to forcing a token refresh if reading cached token result fails
    try {
      await user.getIdToken(true);
    } catch {
      // Let subsequent Firestore operation surface any auth error
    }
  }
}

export function createDefaultNotificationSettings(): NotificationSettings {
  const cap = getNotificationCapability();
  const safePermission = VALID_PERMISSION_STATES.has(cap.permission)
    ? cap.permission
    : 'unsupported';
  return {
    enabled: false,
    permissionStatus: safePermission,
    defaultTime: '09:00',
    soundEnabled: true,
    soundTone: 'chime',
    upcomingAlertsEnabled: true,
    upcomingLeadMinutes: 15,
    notifyOnDue: true,
    notifyOnOverdue: true,
    snoozeDefaultMinutes: 15,
    backgroundPushEnabled: false,
    fcmToken: '',
  };
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    // Ensure the JWT sent to Firestore carries email_verified: true after email verification
    await ensureFreshVerifiedIdToken(user);

    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }

    const timezone = detectBrowserTimezone();
    const displayName = clampString(
      user.displayName || user.email?.split('@')[0] || 'FocusAI User',
      VALIDATION_LIMITS.displayNameMaxLength
    );
    const email = clampString(user.email || 'user@focusai.app', VALIDATION_LIMITS.emailMaxLength);
    const newProfile: Omit<UserProfile, 'createdAt' | 'updatedAt'> & {
      createdAt: ReturnType<typeof serverTimestamp>;
      updatedAt: ReturnType<typeof serverTimestamp>;
    } = {
      userId: user.uid,
      displayName: displayName || 'FocusAI User',
      email,
      roleTitle: 'Productivity Workspace',
      bio: '',
      dailyGoal: 5,
      timezone,
      theme: 'dark',
      notificationSettings: createDefaultNotificationSettings(),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    try {
      await setDoc(ref, newProfile);
    } catch (writeErr) {
      const code = (writeErr as { code?: string })?.code || '';
      const msg = writeErr instanceof Error ? writeErr.message : String(writeErr);
      if (
        user.emailVerified &&
        (code === 'permission-denied' || msg.includes('Missing or insufficient permissions'))
      ) {
        // Force a fresh ID token once in case Firestore's stream still held a pre-verification token
        await user.getIdToken(true);
        await setDoc(ref, newProfile);
      } else {
        throw writeErr;
      }
    }

    return {
      userId: newProfile.userId,
      displayName: newProfile.displayName,
      email: newProfile.email,
      roleTitle: newProfile.roleTitle,
      bio: newProfile.bio,
      dailyGoal: newProfile.dailyGoal,
      timezone: newProfile.timezone,
      theme: newProfile.theme,
      notificationSettings: newProfile.notificationSettings,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserProfile(
  userId: string,
  onData: (profile: UserProfile | null) => void,
  onError?: (err: Error) => void
) {
  const path = `users/${userId}`;
  return onSnapshot(
    doc(db, 'users', userId),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function updateUserProfile(
  userId: string,
  updates: {
    displayName?: string;
    roleTitle?: string;
    bio?: string;
    dailyGoal?: number;
    timezone?: string;
    theme?: AppTheme;
    notificationSettings?: NotificationSettings;
  }
): Promise<void> {
  const path = `users/${userId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.displayName !== undefined) {
    const clean = clampString(updates.displayName, VALIDATION_LIMITS.displayNameMaxLength);
    if (clean.length < 1) throw new Error('Display name cannot be empty.');
    payload.displayName = clean;
  }
  if (updates.roleTitle !== undefined) {
    payload.roleTitle = clampString(updates.roleTitle, VALIDATION_LIMITS.roleTitleMaxLength);
  }
  if (updates.bio !== undefined) {
    payload.bio = clampString(updates.bio, VALIDATION_LIMITS.bioMaxLength);
  }
  if (updates.dailyGoal !== undefined) {
    const goal = Math.round(Number(updates.dailyGoal));
    payload.dailyGoal = Math.max(
      VALIDATION_LIMITS.dailyGoalMin,
      Math.min(VALIDATION_LIMITS.dailyGoalMax, Number.isFinite(goal) ? goal : 5)
    );
  }
  if (updates.timezone !== undefined) {
    const tz = clampString(updates.timezone, VALIDATION_LIMITS.timezoneMaxLength);
    if (!VALIDATION_LIMITS.timezonePattern.test(tz)) {
      throw new Error('Invalid timezone identifier.');
    }
    payload.timezone = tz;
  }
  if (updates.theme !== undefined) {
    payload.theme = updates.theme;
  }
  if (updates.notificationSettings !== undefined) {
    const ns = updates.notificationSettings;
    payload.notificationSettings = {
      enabled: Boolean(ns.enabled),
      permissionStatus: ns.permissionStatus,
      defaultTime: VALIDATION_LIMITS.timePattern.test(ns.defaultTime) ? ns.defaultTime : '09:00',
      soundEnabled: Boolean(ns.soundEnabled),
      soundTone: ns.soundTone,
      upcomingAlertsEnabled: Boolean(ns.upcomingAlertsEnabled),
      upcomingLeadMinutes: Math.max(1, Math.min(120, Math.round(Number(ns.upcomingLeadMinutes) || 15))),
      notifyOnDue: Boolean(ns.notifyOnDue),
      notifyOnOverdue: Boolean(ns.notifyOnOverdue),
      snoozeDefaultMinutes: Math.max(1, Math.min(1440, Math.round(Number(ns.snoozeDefaultMinutes) || 15))),
      backgroundPushEnabled: Boolean(ns.backgroundPushEnabled),
      fcmToken: clampString(ns.fcmToken || '', VALIDATION_LIMITS.fcmTokenMaxLength),
    };
  }

  try {
    await updateDoc(doc(db, 'users', userId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// -----------------------------------------------------------------------------
// Tasks CRUD
// -----------------------------------------------------------------------------

export function subscribeTasks(
  userId: string,
  onData: (tasks: TaskItem[]) => void,
  onError?: (err: Error) => void
) {
  const path = 'tasks';
  const q = query(collection(db, 'tasks'), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as TaskItem);
      items.sort((a, b) => {
        const aKey = `${a.dueDate} ${a.dueTime || '23:59'}`;
        const bKey = `${b.dueDate} ${b.dueTime || '23:59'}`;
        return aKey.localeCompare(bKey);
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function createTask(userId: string, input: TaskFormInput): Promise<string> {
  const taskId = generateSafeId('task');
  const path = `tasks/${taskId}`;

  const title = clampString(input.title, VALIDATION_LIMITS.titleMaxLength);
  if (!title) throw new Error('Task title is required.');
  if (!VALIDATION_LIMITS.datePattern.test(input.dueDate)) {
    throw new Error('Due date must be in YYYY-MM-DD format.');
  }
  const dueTime = input.dueTime && VALIDATION_LIMITS.timePattern.test(input.dueTime) ? input.dueTime : '';

  const docData = {
    taskId,
    userId,
    title,
    description: clampString(input.description || '', VALIDATION_LIMITS.descriptionMaxLength),
    dueDate: input.dueDate,
    dueTime,
    category: input.category,
    priority: input.priority,
    status: input.status,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'tasks', taskId), docData);
    return taskId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateTask(
  taskId: string,
  updates: Partial<TaskFormInput>
): Promise<void> {
  const path = `tasks/${taskId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.title !== undefined) {
    const clean = clampString(updates.title, VALIDATION_LIMITS.titleMaxLength);
    if (!clean) throw new Error('Task title is required.');
    payload.title = clean;
  }
  if (updates.description !== undefined) {
    payload.description = clampString(updates.description, VALIDATION_LIMITS.descriptionMaxLength);
  }
  if (updates.dueDate !== undefined) {
    if (!VALIDATION_LIMITS.datePattern.test(updates.dueDate)) {
      throw new Error('Invalid date format.');
    }
    payload.dueDate = updates.dueDate;
  }
  if (updates.dueTime !== undefined) {
    payload.dueTime =
      updates.dueTime && VALIDATION_LIMITS.timePattern.test(updates.dueTime) ? updates.dueTime : '';
  }
  if (updates.category !== undefined) payload.category = updates.category;
  if (updates.priority !== undefined) payload.priority = updates.priority;
  if (updates.status !== undefined) payload.status = updates.status;

  try {
    await updateDoc(doc(db, 'tasks', taskId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteTaskAndUnlinkReminders(
  taskId: string,
  linkedActiveReminders: ReminderItem[]
): Promise<void> {
  const path = `tasks/${taskId}`;
  try {
    const batch = writeBatch(db);
    for (const rem of linkedActiveReminders) {
      if (rem.status !== 'completed') {
        batch.update(doc(db, 'reminders', rem.reminderId), {
          taskId: '',
          updatedAt: serverTimestamp(),
        });
      }
    }
    batch.delete(doc(db, 'tasks', taskId));
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// Reminders CRUD & Lifecycle
// -----------------------------------------------------------------------------

export function subscribeReminders(
  userId: string,
  onData: (reminders: ReminderItem[]) => void,
  onError?: (err: Error) => void
) {
  const path = 'reminders';
  const q = query(collection(db, 'reminders'), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as ReminderItem);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function createReminder(
  userId: string,
  input: ReminderFormInput
): Promise<string> {
  const reminderId = generateSafeId('rem');
  const path = `reminders/${reminderId}`;

  const title = clampString(input.title, VALIDATION_LIMITS.titleMaxLength);
  if (!title) throw new Error('Reminder title is required.');
  if (!VALIDATION_LIMITS.datePattern.test(input.date)) {
    throw new Error('Reminder date must be YYYY-MM-DD.');
  }
  if (!VALIDATION_LIMITS.timePattern.test(input.time)) {
    throw new Error('Reminder time must be HH:mm.');
  }
  const timezone = clampString(input.timezone || detectBrowserTimezone(), VALIDATION_LIMITS.timezoneMaxLength);
  const taskId = input.taskId && VALIDATION_LIMITS.idPattern.test(input.taskId) ? input.taskId : '';

  const completedAt = input.status === 'completed' ? new Date().toISOString() : '';

  const docData = {
    reminderId,
    userId,
    title,
    description: clampString(input.description || '', VALIDATION_LIMITS.descriptionMaxLength),
    date: input.date,
    time: input.time,
    timezone,
    taskId,
    category: input.category,
    repeatType: input.repeatType,
    notificationType: input.notificationType,
    status: input.status,
    notificationEnabled: Boolean(input.notificationEnabled),
    snoozedUntil: '',
    lastNotifiedAt: '',
    lastLeadNotifiedAt: '',
    completedAt,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'reminders', reminderId), docData);
    return reminderId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateReminder(
  reminderId: string,
  updates: Partial<ReminderFormInput> & { resetNotificationTracking?: boolean }
): Promise<void> {
  const path = `reminders/${reminderId}`;
  const payload: Record<string, unknown> = {
    updatedAt: serverTimestamp(),
  };

  if (updates.title !== undefined) {
    const clean = clampString(updates.title, VALIDATION_LIMITS.titleMaxLength);
    if (!clean) throw new Error('Reminder title is required.');
    payload.title = clean;
  }
  if (updates.description !== undefined) {
    payload.description = clampString(updates.description, VALIDATION_LIMITS.descriptionMaxLength);
  }
  if (updates.date !== undefined) {
    if (!VALIDATION_LIMITS.datePattern.test(updates.date)) {
      throw new Error('Invalid date.');
    }
    payload.date = updates.date;
  }
  if (updates.time !== undefined) {
    if (!VALIDATION_LIMITS.timePattern.test(updates.time)) {
      throw new Error('Invalid time.');
    }
    payload.time = updates.time;
  }
  if (updates.timezone !== undefined) {
    payload.timezone = clampString(updates.timezone, VALIDATION_LIMITS.timezoneMaxLength);
  }
  if (updates.taskId !== undefined) {
    payload.taskId =
      updates.taskId && VALIDATION_LIMITS.idPattern.test(updates.taskId) ? updates.taskId : '';
  }
  if (updates.category !== undefined) payload.category = updates.category;
  if (updates.repeatType !== undefined) payload.repeatType = updates.repeatType;
  if (updates.notificationType !== undefined) payload.notificationType = updates.notificationType;
  if (updates.notificationEnabled !== undefined) {
    payload.notificationEnabled = Boolean(updates.notificationEnabled);
  }
  if (updates.status !== undefined && updates.status !== 'completed') {
    payload.status = updates.status;
    if (updates.status === 'scheduled') {
      payload.snoozedUntil = '';
    }
  }
  if (updates.resetNotificationTracking) {
    payload.lastNotifiedAt = '';
    payload.lastLeadNotifiedAt = '';
    payload.snoozedUntil = '';
  }

  try {
    await updateDoc(doc(db, 'reminders', reminderId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function snoozeReminder(
  reminder: ReminderItem,
  minutes: number
): Promise<void> {
  const path = `reminders/${reminder.reminderId}`;
  const targetMs = Date.now() + minutes * 60 * 1000;
  const targetIso = new Date(targetMs).toISOString();
  const tz = reminder.timezone || detectBrowserTimezone();
  const { date, time } = epochMsToDateTimeInTimezone(targetMs, tz);

  try {
    await updateDoc(doc(db, 'reminders', reminder.reminderId), {
      status: 'snoozed',
      snoozedUntil: targetIso,
      date,
      time,
      lastNotifiedAt: '',
      lastLeadNotifiedAt: '',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function completeReminder(reminder: ReminderItem): Promise<{ nextReminderId?: string }> {
  const path = `reminders/${reminder.reminderId}`;
  const nowIso = new Date().toISOString();

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'reminders', reminder.reminderId), {
      status: 'completed',
      completedAt: nowIso,
      snoozedUntil: '',
      updatedAt: serverTimestamp(),
    });

    let nextReminderId: string | undefined;
    if (reminder.repeatType !== 'Never') {
      nextReminderId = generateSafeId('rem');
      const nextDate = computeNextRecurringDate(reminder.date, reminder.repeatType);
      batch.set(doc(db, 'reminders', nextReminderId), {
        reminderId: nextReminderId,
        userId: reminder.userId,
        title: reminder.title,
        description: reminder.description,
        date: nextDate,
        time: reminder.time,
        timezone: reminder.timezone,
        taskId: reminder.taskId,
        category: reminder.category,
        repeatType: reminder.repeatType,
        notificationType: reminder.notificationType,
        status: 'scheduled',
        notificationEnabled: reminder.notificationEnabled,
        snoozedUntil: '',
        lastNotifiedAt: '',
        lastLeadNotifiedAt: '',
        completedAt: '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    await batch.commit();
    return { nextReminderId };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function markReminderMissed(reminderId: string): Promise<void> {
  const path = `reminders/${reminderId}`;
  try {
    await updateDoc(doc(db, 'reminders', reminderId), {
      status: 'missed',
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function recordReminderNotified(
  reminderId: string,
  kind: 'due' | 'lead',
  isoTimestamp: string
): Promise<void> {
  const path = `reminders/${reminderId}`;
  const payload =
    kind === 'due'
      ? { lastNotifiedAt: isoTimestamp, updatedAt: serverTimestamp() }
      : { lastLeadNotifiedAt: isoTimestamp, updatedAt: serverTimestamp() };

  try {
    await updateDoc(doc(db, 'reminders', reminderId), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteReminder(reminderId: string): Promise<void> {
  const path = `reminders/${reminderId}`;
  try {
    await deleteDoc(doc(db, 'reminders', reminderId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// -----------------------------------------------------------------------------
// AI Assistant Chat History CRUD (/aiMessages)
// -----------------------------------------------------------------------------

export function subscribeAiMessages(
  userId: string,
  onData: (messages: AiMessageItem[]) => void,
  onError?: (err: Error) => void
) {
  const path = 'aiMessages';
  const q = query(collection(db, 'aiMessages'), where('userId', '==', userId));
  return onSnapshot(
    q,
    (snapshot) => {
      const items = snapshot.docs.map((d) => d.data() as AiMessageItem);
      items.sort((a, b) => {
        const aMs = a.createdAt?.toMillis?.() ?? 0;
        const bMs = b.createdAt?.toMillis?.() ?? 0;
        if (aMs !== bMs) return aMs - bMs;
        return a.messageId.localeCompare(b.messageId);
      });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped as Error);
      }
    }
  );
}

export async function createAiMessage(
  userId: string,
  role: 'user' | 'assistant',
  content: string,
  actionSummary = ''
): Promise<string> {
  const messageId = generateSafeId('msg');
  const path = `aiMessages/${messageId}`;
  const cleanContent = clampString(content, VALIDATION_LIMITS.aiContentMaxLength);
  if (!cleanContent) throw new Error('Message content cannot be empty.');

  const docData = {
    messageId,
    userId,
    role,
    content: cleanContent,
    actionSummary: clampString(actionSummary, VALIDATION_LIMITS.aiActionSummaryMaxLength),
    createdAt: serverTimestamp(),
  };

  try {
    await setDoc(doc(db, 'aiMessages', messageId), docData);
    return messageId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function clearAiMessages(messages: AiMessageItem[]): Promise<void> {
  if (messages.length === 0) return;
  const path = 'aiMessages';
  try {
    // Batch delete in chunks of 400 to stay safely within Firestore batch limits
    for (let i = 0; i < messages.length; i += 400) {
      const batch = writeBatch(db);
      const slice = messages.slice(i, i + 400);
      for (const m of slice) {
        batch.delete(doc(db, 'aiMessages', m.messageId));
      }
      await batch.commit();
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

/**
 * Optional one-click starter data loader for an empty workspace.
 * Creates real Firestore tasks and linked reminders in the user's own timezone.
 */
export async function seedSampleSchedule(userId: string, timezone: string): Promise<void> {
  const today = getTodayInTimezone(timezone);
  const in10Min = epochMsToDateTimeInTimezone(Date.now() + 10 * 60 * 1000, timezone);
  const in2Hrs = epochMsToDateTimeInTimezone(Date.now() + 2 * 60 * 60 * 1000, timezone);
  const tomorrow = computeNextRecurringDate(today, 'Daily');
  const nextWeek = computeNextRecurringDate(today, 'Weekly');

  const task1Id = await createTask(userId, {
    title: 'Finalize Distributed Systems Lab Report',
    description: 'Complete benchmark charts and verify consensus edge cases before submission.',
    dueDate: today,
    dueTime: in2Hrs.time,
    category: 'College',
    priority: 'high',
    status: 'in_progress',
  });

  const task2Id = await createTask(userId, {
    title: 'Prepare FocusAI Sprint Architecture Review',
    description: 'Document Firestore security rules and FCM notification scheduler plan.',
    dueDate: tomorrow,
    dueTime: '10:30',
    category: 'Project',
    priority: 'medium',
    status: 'todo',
  });

  await createReminder(userId, {
    title: 'Submit Distributed Systems Lab Report',
    description: 'Double-check PDF formatting and upload to the course portal.',
    date: in10Min.date,
    time: in10Min.time,
    timezone,
    taskId: task1Id,
    category: 'College',
    repeatType: 'Never',
    notificationType: 'Both',
    status: 'scheduled',
    notificationEnabled: true,
  });

  await createReminder(userId, {
    title: 'Daily Algorithms Study Block',
    description: '45 minutes of dynamic programming and graph traversal practice.',
    date: tomorrow,
    time: '09:00',
    timezone,
    taskId: '',
    category: 'Study',
    repeatType: 'Daily',
    notificationType: 'Both',
    status: 'scheduled',
    notificationEnabled: true,
  });

  await createReminder(userId, {
    title: 'Sprint Architecture Walkthrough',
    description: 'Review Firestore indexes, rules, and push notification checklist.',
    date: tomorrow,
    time: '10:15',
    timezone,
    taskId: task2Id,
    category: 'Project',
    repeatType: 'Weekly',
    notificationType: 'Both',
    status: 'scheduled',
    notificationEnabled: true,
  });

  await createReminder(userId, {
    title: 'Weekly Personal Planning & Inbox Reset',
    description: 'Clear overdue tasks, organize study goals, and set weekly priorities.',
    date: nextWeek,
    time: '18:00',
    timezone,
    taskId: '',
    category: 'Personal',
    repeatType: 'Weekly',
    notificationType: 'In-App',
    status: 'scheduled',
    notificationEnabled: true,
  });
}
