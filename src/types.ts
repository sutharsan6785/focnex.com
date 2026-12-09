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

export type UserMode = 'guest' | 'registered';

export type NavSection =
  | 'dashboard'
  | 'analytics'
  | 'tasks'
  | 'reminders'
  | 'calendar'
  | 'focus'
  | 'assistant'
  | 'profile'
  | 'settings';

export interface FocusSessionItem {
  sessionId: string;
  mode: 'focus' | 'short_break' | 'long_break';
  durationMinutes: number;
  taskTitle: string;
  completedAt: string; // ISO string
}

// Synchronized verbatim with firebase-blueprint.json & firestore.rules
export const VALIDATION_LIMITS = {
  idMaxLength: 128,
  idPattern: /^[a-zA-Z0-9_\-]+$/,
  displayNameMaxLength: 100,
  emailMaxLength: 254,
  roleTitleMaxLength: 80,
  bioMaxLength: 300,
  dailyGoalMin: 1,
  dailyGoalMax: 50,
  timezoneMaxLength: 64,
  timezonePattern: /^[A-Za-z0-9_/+\-]+$/,
  titleMinLength: 1,
  titleMaxLength: 140,
  descriptionMaxLength: 1000,
  datePattern: /^\d{4}-\d{2}-\d{2}$/,
  timePattern: /^([01]\d|2[0-3]):[0-5]\d$/,
  fcmTokenMaxLength: 512,
  isoMaxLength: 40,
  aiContentMaxLength: 8000,
  aiActionSummaryMaxLength: 500,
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
  roleTitle?: string;
  bio?: string;
  dailyGoal?: number;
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

export interface AiMessageItem {
  messageId: string;
  userId: string;
  role: 'user' | 'assistant';
  content: string;
  actionSummary: string;
  createdAt?: Timestamp;
}

export type AiConnectionMode = 'ONLINE' | 'OFFLINE' | 'CONNECTING';

export type FocusModeType = 'focus' | 'short_break' | 'long_break';

export interface FocusTimerSnapshot {
  mode: FocusModeType;
  running: boolean;
  secondsLeft: number;
  totalSeconds: number;
  focusMinutes: number;
  shortBreakMinutes: number;
  longBreakMinutes: number;
  selectedTaskId: string;
  soundOn: boolean;
  completionBanner: string;
}

export interface FocusTimerControls {
  startTimer: (options?: { minutes?: number; mode?: FocusModeType }) => {
    mode: FocusModeType;
    minutes: number;
  };
  pauseTimer: () => void;
  toggleTimer: () => void;
  resetTimer: (minutes?: number) => void;
  switchMode: (mode: FocusModeType) => void;
  setFocusMinutes: (minutes: number) => void;
  setShortBreakMinutes: (minutes: number) => void;
  setLongBreakMinutes: (minutes: number) => void;
  setSelectedTaskId: (taskId: string) => void;
  setSoundOn: (enabled: boolean) => void;
}

export type AiProposedAction =
  | {
      type: 'create_task';
      payload: {
        title: string;
        description: string;
        dueDate: string;
        dueTime: string;
        category: Category;
        priority: TaskPriority;
        status: 'todo';
      };
    }
  | {
      type: 'update_task';
      payload: {
        taskId: string;
        originalTitle: string;
        updates: {
          title?: string;
          description?: string;
          dueDate?: string;
          dueTime?: string;
          category?: Category;
          priority?: TaskPriority;
          status?: TaskStatus;
        };
      };
    }
  | {
      type: 'complete_task';
      payload: {
        taskId: string;
        title: string;
      };
    }
  | {
      type: 'delete_task_confirmation';
      payload: {
        taskId: string;
        title: string;
        dueDate: string;
        category: Category;
        reason: string;
      };
    }
  | {
      type: 'create_reminder';
      payload: {
        title: string;
        description: string;
        date: string;
        time: string;
        category: Category;
        repeatType: RepeatType;
      };
    }
  | {
      type: 'control_timer';
      payload: {
        command: 'start' | 'pause' | 'reset' | 'status';
        mode?: FocusModeType;
        minutes?: number;
      };
    }
  | {
      type: 'navigate_page';
      payload: {
        section: NavSection;
      };
    };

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
