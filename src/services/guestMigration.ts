import { User } from 'firebase/auth';
import { collection, getDocs, query, where } from 'firebase/firestore';
import { db } from '../firebase';
import { ReminderItem, TaskItem } from '../types';
import {
  createAiMessage,
  createReminder,
  createTask,
  ensureUserProfile,
  updateUserProfile,
} from './firestoreService';
import {
  clearGuestWorkspaceData,
  GuestWorkspaceData,
  setGuestSessionActive,
} from './guestStorage';

export interface GuestMigrationResult {
  tasksMigrated: number;
  remindersMigrated: number;
  messagesMigrated: number;
  skippedDuplicates: number;
}

/**
 * Safely migrates a visitor's local Guest workspace into a verified Firebase user's
 * private Firestore account while preserving task-to-reminder links and skipping duplicates.
 */
export async function migrateGuestWorkspaceToAccount(
  user: User,
  guestWorkspace: GuestWorkspaceData
): Promise<GuestMigrationResult> {
  if (!user.emailVerified) {
    throw new Error('Please verify your email address before syncing your guest workspace.');
  }

  // Ensure target profile document exists first
  await ensureUserProfile(user);

  // Merge non-default guest preferences cleanly
  const prefUpdates: Parameters<typeof updateUserProfile>[1] = {
    theme: guestWorkspace.profile.theme,
    timezone: guestWorkspace.profile.timezone,
    notificationSettings: guestWorkspace.profile.notificationSettings,
  };
  if (guestWorkspace.profile.displayName && guestWorkspace.profile.displayName !== 'Guest') {
    prefUpdates.displayName = guestWorkspace.profile.displayName;
  }
  if (guestWorkspace.profile.roleTitle && guestWorkspace.profile.roleTitle !== 'Guest Mode') {
    prefUpdates.roleTitle = guestWorkspace.profile.roleTitle;
  }
  if (guestWorkspace.profile.bio) {
    prefUpdates.bio = guestWorkspace.profile.bio;
  }
  if (guestWorkspace.profile.dailyGoal) {
    prefUpdates.dailyGoal = guestWorkspace.profile.dailyGoal;
  }

  await updateUserProfile(user.uid, prefUpdates);

  // Fetch existing tasks and reminders to prevent duplicate records
  const [existingTasksSnap, existingRemSnap] = await Promise.all([
    getDocs(query(collection(db, 'tasks'), where('userId', '==', user.uid))),
    getDocs(query(collection(db, 'reminders'), where('userId', '==', user.uid))),
  ]);

  const existingTaskFingerprints = new Map<string, string>();
  for (const docSnap of existingTasksSnap.docs) {
    const t = docSnap.data() as TaskItem;
    const key = `${t.title.trim().toLowerCase()}|${t.dueDate}|${t.dueTime || ''}`;
    existingTaskFingerprints.set(key, t.taskId);
  }

  const existingRemFingerprints = new Set<string>();
  for (const docSnap of existingRemSnap.docs) {
    const r = docSnap.data() as ReminderItem;
    existingRemFingerprints.add(`${r.title.trim().toLowerCase()}|${r.date}|${r.time}`);
  }

  let tasksMigrated = 0;
  let remindersMigrated = 0;
  let messagesMigrated = 0;
  let skippedDuplicates = 0;

  // Map old guest taskId -> new Firestore taskId so linked reminders preserve their relationship
  const taskIdMap = new Map<string, string>();

  for (const task of guestWorkspace.tasks) {
    const fp = `${task.title.trim().toLowerCase()}|${task.dueDate}|${task.dueTime || ''}`;
    const existingId = existingTaskFingerprints.get(fp);
    if (existingId) {
      taskIdMap.set(task.taskId, existingId);
      skippedDuplicates++;
      continue;
    }

    const newTaskId = await createTask(user.uid, {
      title: task.title,
      description: task.description,
      dueDate: task.dueDate,
      dueTime: task.dueTime,
      category: task.category,
      priority: task.priority,
      status: task.status,
    });
    taskIdMap.set(task.taskId, newTaskId);
    existingTaskFingerprints.set(fp, newTaskId);
    tasksMigrated++;
  }

  for (const rem of guestWorkspace.reminders) {
    const fp = `${rem.title.trim().toLowerCase()}|${rem.date}|${rem.time}`;
    if (existingRemFingerprints.has(fp)) {
      skippedDuplicates++;
      continue;
    }

    const mappedTaskId = rem.taskId ? taskIdMap.get(rem.taskId) || '' : '';
    await createReminder(user.uid, {
      title: rem.title,
      description: rem.description,
      date: rem.date,
      time: rem.time,
      timezone: rem.timezone || guestWorkspace.profile.timezone,
      taskId: mappedTaskId,
      category: rem.category,
      repeatType: rem.repeatType,
      notificationType: rem.notificationType,
      status: rem.status,
      notificationEnabled: rem.notificationEnabled,
    });
    existingRemFingerprints.add(fp);
    remindersMigrated++;
  }

  // Migrate recent AI conversation history (up to last 20 messages to stay responsive)
  const recentMessages = guestWorkspace.aiMessages.slice(-20);
  for (const msg of recentMessages) {
    if (!msg.content.trim()) continue;
    await createAiMessage(user.uid, msg.role, msg.content, msg.actionSummary || '');
    messagesMigrated++;
  }

  // Clear local guest data after successful sync to prevent re-migration
  clearGuestWorkspaceData();
  setGuestSessionActive(false);

  return {
    tasksMigrated,
    remindersMigrated,
    messagesMigrated,
    skippedDuplicates,
  };
}
