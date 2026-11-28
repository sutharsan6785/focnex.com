import { Timestamp } from 'firebase/firestore';

export type Category = 'Study' | 'College' | 'Project' | 'Personal' | 'Work' | 'General';

export const CATEGORIES: Category[] = [
  'Study',
  'College',
  'Project',
  'Personal',
  'Work',
  'General',
];

export type RepeatType = 'Never' | 'Daily' | 'Weekly' | 'Monthly';

export const REPEAT_OPTIONS: RepeatType[] = ['Never', 'Daily', 'Weekly', 'Monthly'];

export type NotificationType = 'Browser' | 'In-App' | 'Both';

export const NOTIFICATION_TYPES: NotificationType[] = ['Both', 'Browser', 'In-App'];

export type ReminderStatus = 'scheduled' | 'snoozed' | 'completed' | 'missed';

export type TaskStatus = 'todo' | 'in_progress' | 'completed';

export type TaskPriority = 'low' | 'medium' | 'high';

export type SoundTone = 'chime' | 'bell' | 'soft' | 'none';

export type BrowserPermissionState = 'default' | 'granted' | 'denied' | 'unsupported';

export type AppTheme = 'light' | 'dark';

export type NavSection =
  | 'dashboard'
  | 'reminders'
  | 'tasks'
  | 'calendar'
  | 'analytics'
  | 'settings';

// Synchronized verbatim with firebase-blueprint.json & firestore.rules
export const VALIDATION_LIMITS = {
  idMaxLength: 128,
  idPattern: /^[a-zA-Z0-9_\-]+$/,
  displayNameMaxLength: 100,
  emailMaxLength: 254,
  timezoneMaxLength: 64,
  timezonePattern: /^[A-Za-z0-9_/+\-]+$/,
  titleMinLength: 1,
  titleMaxLength: 140,
  descriptionMaxLength: 1000,
  datePattern: /^\d{4}-\d{2}-\d{2}$/,
  timePattern: /^([01]\d|2[0-3]):[0-5]\d$/,
  fcmTokenMaxLength: 512,
  isoMaxLength: 40,
} as const;

export interface NotificationSettings {
  enabled: boolean;
  permissionStatus: BrowserPermissionState;
  defaultTime: string;
  soundEnabled: boolean;
  soundTone: SoundTone;
  upcomingAlertsEnabled: boolean;
  upcomingLeadMinutes: number;
  notifyOnDue: boolean;
  notifyOnOverdue: boolean;
  snoozeDefaultMinutes: number;
  backgroundPushEnabled: boolean;
  fcmToken: string;
}

export interface UserProfile {
  userId: string;
  displayName: string;
  email: string;
  timezone: string;
  theme: AppTheme;
  notificationSettings: NotificationSettings;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface TaskItem {
  taskId: string;
  userId: string;
  title: string;
  description: string;
  dueDate: string; // YYYY-MM-DD
  dueTime: string; // HH:mm or ""
  category: Category;
  priority: TaskPriority;
  status: TaskStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ReminderItem {
  reminderId: string;
  userId: string;
  title: string;
  description: string;
  date: string; // YYYY-MM-DD
  time: string; // HH:mm
  timezone: string; // IANA timezone
  taskId: string; // "" when unlinked
  category: Category;
  repeatType: RepeatType;
  notificationType: NotificationType;
  status: ReminderStatus;
  notificationEnabled: boolean;
  snoozedUntil: string; // ISO string or ""
  lastNotifiedAt: string; // ISO string or ""
  lastLeadNotifiedAt: string; // ISO string or ""
  completedAt: string; // ISO string or ""
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ReminderFormInput {
  title: string;
  description: string;
  date: string;
  time: string;
  timezone: string;
  taskId: string;
  category: Category;
  repeatType: RepeatType;
  notificationType: NotificationType;
  status: ReminderStatus;
  notificationEnabled: boolean;
}

export interface TaskFormInput {
  title: string;
  description: string;
  dueDate: string;
  dueTime: string;
  category: Category;
  priority: TaskPriority;
  status: TaskStatus;
}

export interface ActiveAlert {
  id: string;
  reminderId: string;
  reminder: ReminderItem;
  kind: 'due' | 'upcoming' | 'missed';
  triggeredAt: number;
}
