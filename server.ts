import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { Content, FunctionCall, FunctionDeclaration, Part } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';
const GEMINI_MODEL = 'gemini-4-hydrogen';

// Load Firebase Web API key from firebase-applet-config.json for server-side ID token verification
interface FirebaseAppletConfig {
  projectId: string;
  apiKey: string;
}

function loadFirebaseConfig(): FirebaseAppletConfig | null {
  try {
    const raw = fs.readFileSync(path.resolve(__dirname, 'firebase-applet-config.json'), 'utf8');
    const parsed = JSON.parse(raw) as Partial<FirebaseAppletConfig>;
    if (typeof parsed.apiKey === 'string' && typeof parsed.projectId === 'string') {
      return { apiKey: parsed.apiKey, projectId: parsed.projectId };
    }
    return null;
  } catch {
    return null;
  }
}

const firebaseConfig = loadFirebaseConfig();

interface VerifiedAuthUser {
  uid: string;
  email: string;
  emailVerified: boolean;
}

/**
 * Cryptographically verifies a Firebase Auth ID token using Firebase Identity Toolkit.
 * Requires no IAM / service-account credentials and works across all Firebase tiers.
 */
async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedAuthUser | null> {
  if (!firebaseConfig || !idToken || idToken.length > 4096) return null;
  try {
    const resp = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseConfig.apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    if (!resp.ok) return null;
    const data = (await resp.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
      }>;
    };
    const u = data.users?.[0];
    if (!u || !u.localId) return null;
    return {
      uid: u.localId,
      email: u.email || '',
      emailVerified: Boolean(u.emailVerified),
    };
  } catch {
    return null;
  }
}

// Gemini client factory (server-side only, never exposed to browser)
function getGeminiClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

const VALID_CATEGORIES = ['Study', 'College', 'Project', 'Personal', 'Work', 'General'] as const;
const VALID_PRIORITIES = ['low', 'medium', 'high'] as const;
const VALID_STATUSES = ['todo', 'in_progress', 'completed'] as const;
const VALID_REPEATS = ['Never', 'Daily', 'Weekly', 'Monthly'] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

type ValidCategory = (typeof VALID_CATEGORIES)[number];
type ValidPriority = (typeof VALID_PRIORITIES)[number];
type ValidStatus = (typeof VALID_STATUSES)[number];
type ValidRepeat = (typeof VALID_REPEATS)[number];

interface SanitizedTask {
  taskId: string;
  title: string;
  description: string;
  status: ValidStatus;
  priority: ValidPriority;
  category: ValidCategory;
  dueDate: string;
  dueTime: string;
}

interface SanitizedReminder {
  reminderId: string;
  title: string;
  description: string;
  status: string;
  category: ValidCategory;
  date: string;
  time: string;
  repeatType: ValidRepeat;
}

type ProposedAction =
  | {
      type: 'create_task';
      payload: {
        title: string;
        description: string;
        dueDate: string;
        dueTime: string;
        category: ValidCategory;
        priority: ValidPriority;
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
          category?: ValidCategory;
          priority?: ValidPriority;
          status?: ValidStatus;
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
        category: ValidCategory;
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
        category: ValidCategory;
        repeatType: ValidRepeat;
      };
    }
  | {
      type: 'control_timer';
      payload: {
        command: 'start' | 'pause' | 'reset' | 'status';
        mode?: 'focus' | 'short_break' | 'long_break';
        minutes?: number;
      };
    }
  | {
      type: 'navigate_page';
      payload: {
        section:
          | 'dashboard'
          | 'tasks'
          | 'calendar'
          | 'reminders'
          | 'focus'
          | 'analytics'
          | 'assistant'
          | 'profile'
          | 'settings';
      };
    };

// -----------------------------------------------------------------------------
// Gemini Function Declarations (Real Structured Workspace Tools)
// -----------------------------------------------------------------------------

const FOCUS_AI_TOOLS: FunctionDeclaration[] = [
  {
    name: 'create_task',
    description:
      'Create a new task in the user workspace whenever the user asks to add, create, schedule, or log a task or to-do item.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Concise actionable task title (max 140 characters).',
        },
        description: {
          type: Type.STRING,
          description: 'Optional helpful notes or deliverables for the task.',
        },
        dueDate: {
          type: Type.STRING,
          description: 'Due date in YYYY-MM-DD format.',
        },
        dueTime: {
          type: Type.STRING,
          description: 'Optional due time in 24-hour HH:mm format, or empty string if unspecified.',
        },
        category: {
          type: Type.STRING,
          description: 'One of: Study, College, Project, Personal, Work, General.',
        },
        priority: {
          type: Type.STRING,
          description: 'One of: low, medium, high.',
        },
      },
      required: ['title', 'dueDate', 'category', 'priority'],
    },
  },
  {
    name: 'update_task',
    description:
      'Edit an existing task in the user workspace (title, description, due date, due time, priority, category, or status). Must use an exact taskId from the user task list.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: {
          type: Type.STRING,
          description: 'Exact taskId of the existing task to edit.',
        },
        title: {
          type: Type.STRING,
          description: 'Optional updated task title.',
        },
        description: {
          type: Type.STRING,
          description: 'Optional updated description.',
        },
        dueDate: {
          type: Type.STRING,
          description: 'Optional updated due date in YYYY-MM-DD format.',
        },
        dueTime: {
          type: Type.STRING,
          description: 'Optional updated due time in 24-hour HH:mm format, or empty string.',
        },
        category: {
          type: Type.STRING,
          description: 'Optional updated category: Study, College, Project, Personal, Work, General.',
        },
        priority: {
          type: Type.STRING,
          description: 'Optional updated priority: low, medium, high.',
        },
        status: {
          type: Type.STRING,
          description: 'Optional updated status: todo, in_progress, completed.',
        },
      },
      required: ['taskId'],
    },
  },
  {
    name: 'complete_task',
    description:
      'Mark an existing task as completed using its exact taskId from the user task list.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: {
          type: Type.STRING,
          description: 'Exact taskId of the task to mark as completed.',
        },
      },
      required: ['taskId'],
    },
  },
  {
    name: 'request_delete_task',
    description:
      'Request user confirmation before deleting a task. Never claim the task is already deleted; calling this presents an inline Confirm Delete card to the user.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        taskId: {
          type: Type.STRING,
          description: 'Exact taskId of the task the user asked to delete.',
        },
        reason: {
          type: Type.STRING,
          description: 'Short explanation of why deletion was requested.',
        },
      },
      required: ['taskId'],
    },
  },
  {
    name: 'search_tasks',
    description:
      'Search and filter the user real tasks by keyword, priority, category, status, or due date.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Optional keyword to match in title or description.',
        },
        priority: {
          type: Type.STRING,
          description: 'Optional filter: low, medium, high.',
        },
        category: {
          type: Type.STRING,
          description: 'Optional filter: Study, College, Project, Personal, Work, General.',
        },
        status: {
          type: Type.STRING,
          description: 'Optional filter: todo, in_progress, completed, or pending (todo + in_progress).',
        },
        dueDate: {
          type: Type.STRING,
          description: 'Optional exact YYYY-MM-DD due date filter, or "overdue".',
        },
      },
    },
  },
  {
    name: 'create_reminder',
    description:
      'Schedule a timed reminder notification when the user explicitly asks to be reminded at a specific date and time.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: {
          type: Type.STRING,
          description: 'Reminder title (max 140 characters).',
        },
        description: {
          type: Type.STRING,
          description: 'Optional reminder notes.',
        },
        date: {
          type: Type.STRING,
          description: 'Reminder date in YYYY-MM-DD format.',
        },
        time: {
          type: Type.STRING,
          description: 'Reminder time in 24-hour HH:mm format (e.g., 09:00 or 14:30).',
        },
        category: {
          type: Type.STRING,
          description: 'One of: Study, College, Project, Personal, Work, General.',
        },
        repeatType: {
          type: Type.STRING,
          description: 'One of: Never, Daily, Weekly, Monthly.',
        },
      },
      required: ['title', 'date', 'time', 'category'],
    },
  },
  {
    name: 'get_calendar_events',
    description:
      'Read scheduled tasks and reminders from the user calendar for a date or date range (YYYY-MM-DD).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        startDate: {
          type: Type.STRING,
          description: 'Start date in YYYY-MM-DD format (inclusive).',
        },
        endDate: {
          type: Type.STRING,
          description: 'End date in YYYY-MM-DD format (inclusive). Defaults to startDate if omitted.',
        },
      },
      required: ['startDate'],
    },
  },
  {
    name: 'analyze_productivity',
    description:
      'Compute accurate productivity metrics from the user real tasks and reminders, including completion rate, overdue items, priority breakdown, category distribution, and progress against their daily goal.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        focusArea: {
          type: Type.STRING,
          description: 'Optional focus area such as "today", "overview", "priorities", or "overdue".',
        },
      },
    },
  },
  {
    name: 'control_timer',
    description:
      'Start, pause/stop, reset, or check the user Focus Mode timer directly in the workspace.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        command: {
          type: Type.STRING,
          description: 'One of: start, pause, reset, status.',
        },
        mode: {
          type: Type.STRING,
          description: 'Optional timer mode: focus, short_break, or long_break.',
        },
        minutes: {
          type: Type.NUMBER,
          description: 'Optional custom duration in minutes (1 to 120).',
        },
      },
      required: ['command'],
    },
  },
  {
    name: 'navigate_page',
    description:
      'Navigate the user to another section of the Focnex website when they ask to open a page.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        section: {
          type: Type.STRING,
          description:
            'One of: dashboard, tasks, calendar, reminders, focus, analytics, profile, settings.',
        },
      },
      required: ['section'],
    },
  },
];

function sanitizeCategory(raw: unknown): ValidCategory {
  if (typeof raw === 'string') {
    const match = VALID_CATEGORIES.find((c) => c.toLowerCase() === raw.trim().toLowerCase());
    if (match) return match;
  }
  return 'General';
}

function sanitizePriority(raw: unknown): ValidPriority {
  if (typeof raw === 'string') {
    const match = VALID_PRIORITIES.find((p) => p === raw.trim().toLowerCase());
    if (match) return match;
  }
  return 'medium';
}

function sanitizeStatus(raw: unknown): ValidStatus {
  if (typeof raw === 'string') {
    const match = VALID_STATUSES.find((s) => s === raw.trim().toLowerCase());
    if (match) return match;
  }
  return 'todo';
}

function sanitizeRepeat(raw: unknown): ValidRepeat {
  if (typeof raw === 'string') {
    const match = VALID_REPEATS.find((r) => r.toLowerCase() === raw.trim().toLowerCase());
    if (match) return match;
  }
  return 'Never';
}

function executeToolCalls(
  functionCalls: FunctionCall[],
  ctx: {
    today: string;
    dailyGoal: number;
    tasks: SanitizedTask[];
    reminders: SanitizedReminder[];
  }
): { actions: ProposedAction[]; functionResponseParts: Part[] } {
  const actions: ProposedAction[] = [];
  const functionResponseParts: Part[] = [];
  const taskById = new Map(ctx.tasks.map((t) => [t.taskId, t]));

  for (const call of functionCalls) {
    const args = (call.args || {}) as Record<string, unknown>;
    const name = call.name || '';

    if (name === 'create_task') {
      const title = String(args.title || '').trim().slice(0, 140);
      const description = String(args.description || '').trim().slice(0, 1000);
      const dueDate =
        typeof args.dueDate === 'string' && DATE_RE.test(args.dueDate) ? args.dueDate : ctx.today;
      const dueTime =
        typeof args.dueTime === 'string' && TIME_RE.test(args.dueTime) ? args.dueTime : '';
      const category = sanitizeCategory(args.category);
      const priority = sanitizePriority(args.priority);

      if (!title) {
        functionResponseParts.push({
          functionResponse: {
            id: call.id,
            name,
            response: { status: 'error', reason: 'Task title cannot be empty.' },
          },
        });
        continue;
      }

      const payload = {
        title,
        description,
        dueDate,
        dueTime,
        category,
        priority,
        status: 'todo' as const,
      };
      actions.push({ type: 'create_task', payload });
      functionResponseParts.push({
        functionResponse: {
          id: call.id,
          name,
          response: { status: 'created', task: payload },
        },
      });
    } else if (name === 'update_task') {
      const taskId = String(args.taskId || '').trim();
      const target = taskById.get(taskId);
      if (!target) {
        functionResponseParts.push({
          functionResponse: {
            id: call.id,
            name,
            response: {
              status: 'not_found',
              reason: `No task with ID "${taskId}" exists in the user workspace.`,
            },
          },
        });
        continue;
      }

      const updates: {
        title?: string;
        description?: string;
        dueDate?: string;
        dueTime?: string;
        category?: ValidCategory;
        priority?: ValidPriority;
        status?: ValidStatus;
      } = {};

      if (typeof args.title === 'string' && args.title.trim()) {
        updates.title = args.title.trim().slice(0, 140);
      }
      if (typeof args.description === 'string') {
        updates.description = args.description.trim().slice(0, 1000);
      }
      if (typeof args.dueDate === 'string' && DATE_RE.test(args.dueDate)) {
        updates.dueDate = args.dueDate;
      }
      if (typeof args.dueTime === 'string') {
        updates.dueTime = TIME_RE.test(args.dueTime) ? args.dueTime : '';
      }
      if (typeof args.category === 'string' && args.category.trim()) {
        updates.category = sanitizeCategory(args.category);
      }
      if (typeof args.priority === 'string' && args.priority.trim()) {
        updates.priority = sanitizePriority(args.priority);
      }
      if (typeof args.status === 'string' && args.status.trim()) {
        updates.status = sanitizeStatus(args.status);
      }

      actions.push({
        type: 'update_task',
        payload: {
          taskId: target.taskId,
          originalTitle: target.title,
          updates,
        },
      });
      functionResponseParts.push({
        functionResponse: {
          id: call.id,
          name,
          response: {
            status: 'updated',
            taskId: target.taskId,
            previousTitle: target.title,
            appliedUpdates: updates,
          },
        },
      });
    } else if (name === 'complete_task') {
      const taskId = String(args.taskId || '').trim();
      const target = taskById.get(taskId);
      if (!target) {
        functionResponseParts.push({
          functionResponse: {
            id: call.id,
            name,
            response: {
              status: 'not_found',
              reason: `No task with ID "${taskId}" exists in the user workspace.`,
            },
          },
        });
        continue;
      }
      if (target.status === 'completed') {
        functionResponseParts.push({
          functionResponse: {
            id: call.id,
            name,
            response: {
              status: 'already_completed',
              taskId: target.taskId,
              title: target.title,
            },
          },
        });
        continue;
      }
      actions.push({
        type: 'complete_task',
        payload: { taskId: target.taskId, title: target.title },
      });
      functionResponseParts.push({
        functionResponse: {
          id: call.id,
          name,
          response: { status: 'completed', taskId: target.taskId, title: target.title },
        },
      });
    } else if (name === 'request_delete_task') {
      const taskId = String(args.taskId || '').trim();
      const target = taskById.get(taskId);
      if (!target) {
        functionResponseParts.push({
          functionResponse: {
            id: call.id,
            name,
            response: {
              status: 'not_found',
              reason: `No task with ID "${taskId}" exists in the user workspace.`,
            },
          },
        });
        continue;
      }
      const reason = String(args.reason || 'User requested deletion').trim().slice(0, 200);
      actions.push({
        type: 'delete_task_confirmation',
        payload: {
          taskId: target.taskId,
          title: target.title,
          dueDate: target.dueDate,
          category: target.category,
          reason,
        },
      });
      functionResponseParts.push({
        functionResponse: {
          id: call.id,
          name,
          response: {
            status: 'confirmation_required',
            taskId: target.taskId,
            title: target.title,
            instruction:
              'A confirmation card has been displayed to the user. Ask them to click Confirm Delete to permanently remove this task.',
          },
        },
      });
    } else if (name === 'search_tasks') {
      const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
      const prio =
        typeof args.priority === 'string' && args.priority.trim()
          ? args.priority.trim().toLowerCase()
          : '';
      const cat =
        typeof args.category === 'string' && args.category.trim()
          ? args.category.trim().toLowerCase()
          : '';
      const st =
        typeof args.status === 'string' && args.status.trim()
          ? args.status.trim().toLowerCase()
          : '';
      const due =
        typeof args.dueDate === 'string' && args.dueDate.trim()
          ? args.dueDate.trim().toLowerCase()
          : '';

      const matches = ctx.tasks.filter((t) => {
        if (
          q &&
          !`${t.title} ${t.description} ${t.category}`.toLowerCase().includes(q)
        ) {
          return false;
        }
        if (prio && t.priority !== prio) return false;
        if (cat && t.category.toLowerCase() !== cat) return false;
        if (st === 'pending' && t.status === 'completed') return false;
        if (st && st !== 'pending' && t.status !== st) return false;
        if (due === 'overdue' && !(t.dueDate < ctx.today && t.status !== 'completed')) return false;
        if (due && due !== 'overdue' && t.dueDate !== due) return false;
        return true;
      });

      functionResponseParts.push({
        functionResponse: {
          id: call.id,
          name,
          response: {
            matchCount: matches.length,
            tasks: matches.slice(0, 20),
          },
        },
      });
    } else if (name === 'create_reminder') {
      const title = String(args.title || '').trim().slice(0, 140);
      const description = String(args.description || '').trim().slice(0, 1000);
      const date =
        typeof args.date === 'string' && DATE_RE.test(args.date) ? args.date : ctx.today;
      const time =
        typeof args.time === 'string' && TIME_RE.test(args.time) ? args.time : '09:00';
      const category = sanitizeCategory(args.category);
      const repeatType = sanitizeRepeat(args.repeatType);

      if (!title) {
        functionResponseParts.push({
          functionResponse: {
            id: call.id,
            name,
            response: { status: 'error', reason: 'Reminder title cannot be empty.' },
          },
        });
        continue;
      }

      const payload = { title, description, date, time, category, repeatType };
      actions.push({ type: 'create_reminder', payload });
      functionResponseParts.push({
        functionResponse: {
          id: call.id,
          name,
          response: { status: 'created', reminder: payload },
        },
      });
    } else if (name === 'get_calendar_events') {
      const startDate =
        typeof args.startDate === 'string' && DATE_RE.test(args.startDate)
          ? args.startDate
          : ctx.today;
      const endDate =
        typeof args.endDate === 'string' && DATE_RE.test(args.endDate)
          ? args.endDate
          : startDate;

      const matchingTasks = ctx.tasks.filter(
        (t) => t.dueDate >= startDate && t.dueDate <= endDate
      );
      const matchingReminders = ctx.reminders.filter(
        (r) => r.date >= startDate && r.date <= endDate
      );

      functionResponseParts.push({
        functionResponse: {
          id: call.id,
          name,
          response: {
            startDate,
            endDate,
            taskCount: matchingTasks.length,
            reminderCount: matchingReminders.length,
            tasks: matchingTasks,
            reminders: matchingReminders,
          },
        },
      });
    } else if (name === 'analyze_productivity') {
      const totalTasks = ctx.tasks.length;
      const completedTasks = ctx.tasks.filter((t) => t.status === 'completed');
      const pendingTasks = ctx.tasks.filter((t) => t.status !== 'completed');
      const inProgressTasks = ctx.tasks.filter((t) => t.status === 'in_progress');
      const overdueTasks = pendingTasks.filter((t) => t.dueDate < ctx.today);
      const dueTodayTasks = pendingTasks.filter((t) => t.dueDate === ctx.today);
      const highPriorityPending = pendingTasks.filter((t) => t.priority === 'high');

      const totalReminders = ctx.reminders.length;
      const completedReminders = ctx.reminders.filter((r) => r.status === 'completed');
      const missedReminders = ctx.reminders.filter((r) => r.status === 'missed');
      const activeReminders = ctx.reminders.filter((r) => r.status !== 'completed');

      const categoryCounts: Record<string, { total: number; completed: number }> = {};
      for (const t of ctx.tasks) {
        if (!categoryCounts[t.category]) {
          categoryCounts[t.category] = { total: 0, completed: 0 };
        }
        categoryCounts[t.category].total += 1;
        if (t.status === 'completed') categoryCounts[t.category].completed += 1;
      }

      const taskCompletionRate =
        totalTasks > 0 ? Math.round((completedTasks.length / totalTasks) * 100) : 0;
      const overallTotal = totalTasks + totalReminders;
      const overallCompleted = completedTasks.length + completedReminders.length;
      const overallCompletionRate =
        overallTotal > 0 ? Math.round((overallCompleted / overallTotal) * 100) : 0;

      functionResponseParts.push({
        functionResponse: {
          id: call.id,
          name,
          response: {
            today: ctx.today,
            dailyGoal: ctx.dailyGoal,
            tasks: {
              total: totalTasks,
              completed: completedTasks.length,
              pending: pendingTasks.length,
              inProgress: inProgressTasks.length,
              overdue: overdueTasks.length,
              dueToday: dueTodayTasks.length,
              highPriorityPending: highPriorityPending.length,
              completionRatePercent: taskCompletionRate,
              overdueItems: overdueTasks.slice(0, 5).map((t) => ({
                taskId: t.taskId,
                title: t.title,
                dueDate: t.dueDate,
                priority: t.priority,
              })),
            },
            reminders: {
              total: totalReminders,
              completed: completedReminders.length,
              active: activeReminders.length,
              missed: missedReminders.length,
            },
            overallCompletionRatePercent: overallCompletionRate,
            byCategory: categoryCounts,
          },
        },
      });
    } else if (name === 'control_timer') {
      const rawCmd = String(args.command || 'status').trim().toLowerCase();
      const command: 'start' | 'pause' | 'reset' | 'status' =
        rawCmd === 'start' || rawCmd === 'pause' || rawCmd === 'reset' || rawCmd === 'status'
          ? rawCmd
          : rawCmd === 'stop'
          ? 'pause'
          : 'status';
      const rawMode = typeof args.mode === 'string' ? args.mode.trim().toLowerCase() : '';
      const mode: 'focus' | 'short_break' | 'long_break' | undefined =
        rawMode === 'focus' || rawMode === 'short_break' || rawMode === 'long_break'
          ? rawMode
          : undefined;
      const rawMins = Number(args.minutes);
      const minutes =
        Number.isFinite(rawMins) && rawMins >= 1 ? Math.min(120, Math.round(rawMins)) : undefined;

      actions.push({
        type: 'control_timer',
        payload: { command, mode, minutes },
      });
      functionResponseParts.push({
        functionResponse: {
          id: call.id,
          name,
          response: {
            status: 'scheduled_in_ui',
            command,
            mode: mode || 'current',
            minutes: minutes || 'default',
          },
        },
      });
    } else if (name === 'navigate_page') {
      const rawSection = String(args.section || '').trim().toLowerCase();
      const allowedSections = [
        'dashboard',
        'tasks',
        'calendar',
        'reminders',
        'focus',
        'analytics',
        'assistant',
        'profile',
        'settings',
      ] as const;
      const matched = allowedSections.find((s) => s === rawSection);
      if (matched) {
        actions.push({ type: 'navigate_page', payload: { section: matched } });
        functionResponseParts.push({
          functionResponse: {
            id: call.id,
            name,
            response: { status: 'navigated', section: matched },
          },
        });
      } else {
        functionResponseParts.push({
          functionResponse: {
            id: call.id,
            name,
            response: { status: 'invalid_section', section: rawSection },
          },
        });
      }
    }
  }

  return { actions, functionResponseParts };
}

function classifyGeminiError(error: unknown): {
  status: number;
  errorCode: 'RATE_LIMITED' | 'AUTH_ERROR' | 'MODEL_ERROR' | 'NETWORK_ERROR' | 'SERVER_ERROR';
  message: string;
} {
  const msg = error instanceof Error ? error.message : String(error);
  if (msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')) {
    return {
      status: 429,
      errorCode: 'RATE_LIMITED',
      message:
        'Focnex AI reached its temporary Gemini API quota limit. Please wait a moment and try again, or continue using Offline Local Mode commands.',
    };
  }
  if (msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED') || msg.includes('403')) {
    return {
      status: 502,
      errorCode: 'AUTH_ERROR',
      message:
        'Unable to authenticate with Gemini API. Switching to Offline Local Mode until credentials are verified.',
    };
  }
  if (msg.includes('404') || msg.includes('NOT_FOUND')) {
    return {
      status: 502,
      errorCode: 'MODEL_ERROR',
      message: 'Configured Gemini model is temporarily unavailable. Offline Local Mode remains ready.',
    };
  }
  if (
    msg.includes('fetch failed') ||
    msg.includes('ENOTFOUND') ||
    msg.includes('ECONNREFUSED') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('503') ||
    msg.includes('UNAVAILABLE')
  ) {
    return {
      status: 503,
      errorCode: 'NETWORK_ERROR',
      message: 'Gemini API is currently unreachable. Switched to Offline Local Mode.',
    };
  }
  return {
    status: 500,
    errorCode: 'SERVER_ERROR',
    message: 'Focnex AI could not reach Gemini right now. Please try again shortly.',
  };
}

function isRetryableError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error);
  return (
    msg.includes('503') ||
    msg.includes('500') ||
    msg.includes('INTERNAL') ||
    msg.includes('UNAVAILABLE') ||
    msg.includes('ECONNRESET') ||
    msg.includes('ETIMEDOUT') ||
    msg.includes('fetch failed')
  );
}

async function withRetry<T>(fn: () => Promise<T>, maxRetries = 2): Promise<T> {
  let attempt = 0;
  let lastError: unknown;
  while (attempt <= maxRetries) {
    try {
      return await fn();
    } catch (err) {
      lastError = err;
      if (attempt === maxRetries || !isRetryableError(err)) {
        throw err;
      }
      const delayMs = 400 * Math.pow(2, attempt);
      await new Promise((resolve) => setTimeout(resolve, delayMs));
      attempt += 1;
    }
  }
  throw lastError;
}

// Sliding-window in-memory rate limiter (bounded map size)
function createRateLimiter(windowMs: number, maxRequests: number) {
  const buckets = new Map<string, number[]>();
  return function allow(key: string): boolean {
    const now = Date.now();
    const recent = (buckets.get(key) || []).filter((ts) => now - ts < windowMs);
    if (recent.length >= maxRequests) {
      buckets.set(key, recent);
      return false;
    }
    recent.push(now);
    buckets.set(key, recent);
    if (buckets.size > 1000) {
      const oldest = buckets.keys().next().value;
      if (oldest) buckets.delete(oldest);
    }
    return true;
  };
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  const allowGuestRequest = createRateLimiter(10 * 60 * 1000, 30);
  const allowUserRequest = createRateLimiter(10 * 60 * 1000, 60);

  let lastGeminiFailureAt = 0;

  // Lightweight health endpoint (never exposes secrets, never caches stale online status)
  app.get('/api/ai/health', (_req, res) => {
    const key = process.env.GEMINI_API_KEY?.trim();
    const aiConfigured = Boolean(key && key !== 'MY_GEMINI_API_KEY');
    const recentlyFailed = lastGeminiFailureAt > 0 && Date.now() - lastGeminiFailureAt < 20_000;
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.json({
      ok: true,
      aiConfigured,
      geminiReachable: aiConfigured && !recentlyFailed,
      model: GEMINI_MODEL,
      streaming: true,
      timestamp: Date.now(),
    });
  });

  // Safe short-TTL cache for identical read-only queries (prevents duplicate API calls)
  const responseCache = new Map<
    string,
    { reply: string; actions: ProposedAction[]; expiresAt: number }
  >();
  const CACHE_TTL_MS = 45_000;

  // Server-side Focnex AI endpoint powered by official @google/genai SDK
  // Supports verified registered users AND Guest Mode (no guest API key required)
  // Supports Server-Sent Events (SSE) streaming when body.stream === true
  app.post('/api/ai/chat', async (req, res) => {
    const body = (req.body || {}) as {
      message?: unknown;
      history?: unknown;
      stream?: unknown;
      context?: {
        userName?: unknown;
        roleTitle?: unknown;
        dailyGoal?: unknown;
        timezone?: unknown;
        today?: unknown;
        currentTime?: unknown;
        focusNote?: unknown;
        timerSummary?: unknown;
        voiceMode?: unknown;
        userMemory?: unknown;
        tasks?: unknown;
        reminders?: unknown;
      };
    };

    const wantsStream =
      body.stream === true ||
      (typeof req.headers.accept === 'string' &&
        req.headers.accept.includes('text/event-stream'));

    let sseStarted = false;
    const sendSse = (payload: Record<string, unknown>) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };

    try {
      // 1. Authenticate registered user OR validate rate-limited Guest Mode request
      const authHeader = req.headers.authorization || '';
      const isGuestHeader = req.headers['x-focusai-mode'] === 'guest';

      if (authHeader) {
        const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
        const verifiedUser = await verifyFirebaseIdToken(token);
        if (!verifiedUser) {
          res.status(401).json({
            error: 'Authentication required. Please sign in to use Focus AI.',
          });
          return;
        }
        if (!verifiedUser.emailVerified) {
          res.status(403).json({
            error: 'Please verify your email address before using Focus AI.',
          });
          return;
        }
        if (!allowUserRequest(verifiedUser.uid)) {
          res.status(429).json({
            error: 'You have sent too many messages in a short time. Please wait a minute and try again.',
          });
          return;
        }
      } else if (isGuestHeader) {
        const ip =
          (typeof req.headers['x-forwarded-for'] === 'string'
            ? req.headers['x-forwarded-for'].split(',')[0].trim()
            : req.socket.remoteAddress) || 'guest';
        if (!allowGuestRequest(ip)) {
          res.status(429).json({
            error:
              'Guest rate limit reached for this 10-minute window. Please wait a few minutes or sign in for higher limits.',
          });
          return;
        }
      } else {
        res.status(401).json({
          error: 'Authentication required. Please sign in or continue in Guest Mode.',
        });
        return;
      }

      // 2. Verify server-side GEMINI_API_KEY is available
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          errorCode: 'UNCONFIGURED',
          error:
            'Focnex AI Online Mode is not configured on the server yet. Offline Local Mode commands remain available.',
        });
        return;
      }

      // 3. Validate and sanitize payload
      const message = typeof body.message === 'string' ? body.message.trim().slice(0, 4000) : '';
      if (!message) {
        res.status(400).json({ error: 'Message cannot be empty.' });
        return;
      }

      const today =
        typeof body.context?.today === 'string' && DATE_RE.test(body.context.today)
          ? body.context.today
          : new Date().toISOString().slice(0, 10);
      const timezone =
        typeof body.context?.timezone === 'string'
          ? body.context.timezone.slice(0, 64)
          : 'UTC';
      const currentTime =
        typeof body.context?.currentTime === 'string'
          ? body.context.currentTime.slice(0, 32)
          : '';
      const userName =
        typeof body.context?.userName === 'string' && body.context.userName.trim()
          ? body.context.userName.trim().slice(0, 80)
          : 'Guest';
      const roleTitle =
        typeof body.context?.roleTitle === 'string'
          ? body.context.roleTitle.trim().slice(0, 80)
          : '';
      const dailyGoal = Math.max(
        1,
        Math.min(50, Math.round(Number(body.context?.dailyGoal) || 5))
      );

      const rawTasks = Array.isArray(body.context?.tasks) ? body.context.tasks.slice(0, 60) : [];
      const sanitizedTasks: SanitizedTask[] = rawTasks
        .filter((t): t is Record<string, unknown> => Boolean(t && typeof t === 'object'))
        .map((t, idx) => ({
          taskId:
            typeof t.taskId === 'string' && t.taskId.trim()
              ? t.taskId.trim().slice(0, 128)
              : `task_${idx}`,
          title: String(t.title || '').trim().slice(0, 140),
          description: String(t.description || '').trim().slice(0, 300),
          status: sanitizeStatus(t.status),
          priority: sanitizePriority(t.priority),
          category: sanitizeCategory(t.category),
          dueDate:
            typeof t.dueDate === 'string' && DATE_RE.test(t.dueDate) ? t.dueDate : today,
          dueTime:
            typeof t.dueTime === 'string' && TIME_RE.test(t.dueTime) ? t.dueTime : '',
        }))
        .filter((t) => t.title.length > 0);

      const rawReminders = Array.isArray(body.context?.reminders)
        ? body.context.reminders.slice(0, 60)
        : [];
      const sanitizedReminders: SanitizedReminder[] = rawReminders
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === 'object'))
        .map((r, idx) => ({
          reminderId:
            typeof r.reminderId === 'string' && r.reminderId.trim()
              ? r.reminderId.trim().slice(0, 128)
              : `rem_${idx}`,
          title: String(r.title || '').trim().slice(0, 140),
          description: String(r.description || '').trim().slice(0, 300),
          status: String(r.status || 'scheduled').slice(0, 32),
          category: sanitizeCategory(r.category),
          date: typeof r.date === 'string' && DATE_RE.test(r.date) ? r.date : today,
          time: typeof r.time === 'string' && TIME_RE.test(r.time) ? r.time : '09:00',
          repeatType: sanitizeRepeat(r.repeatType),
        }))
        .filter((r) => r.title.length > 0);

      const taskSummaryLines = sanitizedTasks.map(
        (t) =>
          `- [id:${t.taskId}] [${t.status}] (${t.priority}) ${t.title} | ${t.category} | Due: ${t.dueDate}${t.dueTime ? ` ${t.dueTime}` : ''}`
      );
      const reminderSummaryLines = sanitizedReminders.map(
        (r) =>
          `- [id:${r.reminderId}] [${r.status}] ${r.title} | ${r.category} | ${r.date} ${r.time} (Repeat: ${r.repeatType})`
      );

      const focusNote =
        typeof body.context?.focusNote === 'string'
          ? body.context.focusNote.trim().slice(0, 300)
          : '';
      const timerSummary =
        typeof body.context?.timerSummary === 'string'
          ? body.context.timerSummary.trim().slice(0, 120)
          : '';
      const voiceMode = Boolean(body.context?.voiceMode);
      const userMemory: string[] = Array.isArray(body.context?.userMemory)
        ? body.context.userMemory
            .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
            .slice(0, 12)
            .map((item) => item.trim().slice(0, 160))
        : [];

      const systemInstruction = [
        `You are Focnex AI, a capable, natural-sounding personal assistant helping ${userName}${
          roleTitle && roleTitle !== 'Guest Mode' ? ` (${roleTitle})` : ''
        }.`,
        ``,
        `VOICE & CONVERSATION STYLE:`,
        `- Talk like a sharp, approachable human personal assistant — casual yet reliable, warm without being overly talkative.`,
        `- Answer directly. Skip filler openings ("Great question!", "Certainly!", "I'd be happy to help with that!"), never repeat the user's question back to them, and never say "As an AI".`,
        `- Effortlessly understand casual phrasing, incomplete sentences, typos, and everyday expressions without correcting the user unless needed for clarity.`,
        `- Match the user's conversational depth. Avoid heavy headings, robotic templates, or unnecessary bullet lists in casual exchanges.`,
        voiceMode
          ? `- VOICE MODE ACTIVE: Your reply will be spoken aloud. Keep answers crisp, smooth, and natural to hear (typically 1–4 conversational sentences unless the user explicitly asks for a deep dive). Avoid raw Markdown symbols, code syntax, or long tables in spoken prose — summarize cleanly and offer to go deeper if needed.`
          : `- Keep formatting light and clean — use short paragraphs for normal replies and structured steps/lists only when organizing plans, comparisons, or multi-step explanations.`,
        ``,
        `INTELLIGENT EXPLANATION & ADAPTATION:`,
        `- Simple or casual question -> short, direct, natural reply.`,
        `- Technical or coding question -> clear explanation with a concise practical example.`,
        `- Complex topic -> structured step-by-step explanation; use a simple analogy only when it genuinely clarifies.`,
        `- Learning request -> start from core intuition and build up gradually; invite follow-up questions.`,
        `- Troubleshooting -> identify the real root cause first, then give actionable next steps.`,
        `- Comparison -> focus on meaningful trade-offs and recommend a clear option when asked.`,
        `- Planning -> organize realistic, prioritized actions based on their real schedule and daily goal.`,
        `- Creative request -> be imaginative while respecting every constraint the user gave.`,
        ``,
        `CONTEXT, MEMORY & HONESTY:`,
        `- Current date: ${today}. Current local time: ${currentTime || 'unknown'}. Timezone: ${timezone}. Daily task goal: ${dailyGoal} tasks/day.`,
        timerSummary ? `- Current Focus Timer: ${timerSummary}.` : '',
        focusNote ? `- User's Focus Note: "${focusNote}".` : '',
        userMemory.length > 0
          ? `- Saved user preferences (apply naturally without repeating unnecessarily): ${userMemory.join(' | ')}`
          : '',
        `- Maintain continuity across the conversation and avoid asking for details already known.`,
        `- Never invent tasks, reminders, stats, or personal details that are not in the conversation or workspace data below.`,
        ``,
        `ACTION & TOOL EXECUTION RULES:`,
        `- Use create_task, update_task, complete_task, create_reminder, control_timer, and navigate_page when the user asks you to perform workspace actions.`,
        `- Always use the exact taskId shown in [id:...] when editing, completing, or requesting deletion of a task.`,
        `- For destructive actions like deleting a task, ALWAYS call request_delete_task so the user gets a confirmation card. Never claim a task has already been deleted before confirmation.`,
        `- Use search_tasks, get_calendar_events, and analyze_productivity for workspace lookups, schedules, and productivity summaries.`,
        `- Distinguish clearly between completed actions, actions awaiting confirmation, and anything that failed or could not be found.`,
        ``,
        `USER'S REAL TASKS (${taskSummaryLines.length}):`,
        taskSummaryLines.length > 0 ? taskSummaryLines.join('\n') : '(No tasks yet)',
        ``,
        `USER'S REAL REMINDERS (${reminderSummaryLines.length}):`,
        reminderSummaryLines.length > 0 ? reminderSummaryLines.join('\n') : '(No reminders yet)',
      ]
        .filter((line) => line !== undefined)
        .join('\n');

      // Build sanitized multi-turn conversation history (last 18 messages for strong continuity)
      const contents: Content[] = [];
      if (Array.isArray(body.history)) {
        const recent = body.history.slice(-18);
        for (const item of recent) {
          if (
            item &&
            typeof item === 'object' &&
            ((item as { role?: unknown }).role === 'user' ||
              (item as { role?: unknown }).role === 'assistant') &&
            typeof (item as { content?: unknown }).content === 'string'
          ) {
            const text = (item as { content: string }).content.trim().slice(0, 3000);
            if (text) {
              contents.push({
                role: (item as { role: string }).role === 'assistant' ? 'model' : 'user',
                parts: [{ text }],
              });
            }
          }
        }
      }
      contents.push({ role: 'user', parts: [{ text: message }] });

      // Adaptive thinkingLevel: LOW for quick commands/casual chat, MEDIUM for complex explanations/comparisons/debugging
      const needsDeeperReasoning =
        message.length > 140 ||
        /\b(explain|compare|difference between|why does|how does|debug|troubleshoot|architect|step[- ]by[- ]step|teach me|plan my)\b/i.test(
          message
        );
      const thinkingLevel = needsDeeperReasoning ? ThinkingLevel.MEDIUM : ThinkingLevel.LOW;

      // Safe read-only cache lookup (only when short history & clearly non-mutating query)
      const looksMutating =
        /\b(add|create|make|new|edit|update|rename|change|move|reschedule|complete|finish|mark|delete|remove|remind|start|stop|pause|reset|open|go to|navigate)\b/i.test(
          message
        );
      const cacheEligible = contents.length <= 3 && !looksMutating;
      const cacheKey = cacheEligible
        ? `${today}|${voiceMode ? 'v' : 't'}|${sanitizedTasks.length}:${sanitizedReminders.length}|${message.toLowerCase()}`
        : '';

      if (cacheKey) {
        const cached = responseCache.get(cacheKey);
        if (cached && cached.expiresAt > Date.now()) {
          if (wantsStream) {
            res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache, no-transform');
            res.setHeader('Connection', 'keep-alive');
            res.setHeader('X-Accel-Buffering', 'no');
            res.flushHeaders?.();
            sendSse({ type: 'delta', text: cached.reply });
            sendSse({ type: 'done', reply: cached.reply, actions: cached.actions, cached: true });
            res.end();
            return;
          }
          res.json({ reply: cached.reply, actions: cached.actions, cached: true });
          return;
        }
      }

      const saveCacheIfSafe = (reply: string, actions: ProposedAction[]) => {
        if (!cacheKey || actions.length > 0 || !reply) return;
        responseCache.set(cacheKey, {
          reply,
          actions,
          expiresAt: Date.now() + CACHE_TTL_MS,
        });
        if (responseCache.size > 120) {
          const oldest = responseCache.keys().next().value;
          if (oldest) responseCache.delete(oldest);
        }
      };

      const tools = [{ functionDeclarations: FOCUS_AI_TOOLS }];
      const modelConfig = {
        systemInstruction,
        tools,
        thinkingConfig: { thinkingLevel },
      };

      // -----------------------------------------------------------------------
      // Streaming Mode (Server-Sent Events)
      // -----------------------------------------------------------------------
      if (wantsStream) {
        res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache, no-transform');
        res.setHeader('Connection', 'keep-alive');
        res.setHeader('X-Accel-Buffering', 'no');
        res.flushHeaders?.();
        sseStarted = true;

        const stream1 = await withRetry(() =>
          ai.models.generateContentStream({
            model: GEMINI_MODEL,
            contents,
            config: modelConfig,
          })
        );

        const turn1Parts: Part[] = [];
        const collectedFunctionCalls: FunctionCall[] = [];
        let accumulatedText = '';

        for await (const chunk of stream1) {
          const parts = chunk.candidates?.[0]?.content?.parts;
          if (parts && parts.length > 0) {
            for (const p of parts) {
              turn1Parts.push(p);
            }
          }
          if (chunk.functionCalls && chunk.functionCalls.length > 0) {
            collectedFunctionCalls.push(...chunk.functionCalls);
          }
          const delta = chunk.text;
          if (delta) {
            accumulatedText += delta;
            sendSse({ type: 'delta', text: delta });
          }
        }

        let actions: ProposedAction[] = [];

        if (collectedFunctionCalls.length > 0) {
          sendSse({ type: 'status', text: 'Working with your workspace...' });

          const executed = executeToolCalls(collectedFunctionCalls, {
            today,
            dailyGoal,
            tasks: sanitizedTasks,
            reminders: sanitizedReminders,
          });
          actions = executed.actions;

          if (executed.functionResponseParts.length > 0 && turn1Parts.length > 0) {
            if (accumulatedText.trim().length > 0) {
              accumulatedText += '\n\n';
              sendSse({ type: 'delta', text: '\n\n' });
            }

            const stream2 = await withRetry(() =>
              ai.models.generateContentStream({
                model: GEMINI_MODEL,
                contents: [
                  ...contents,
                  { role: 'model', parts: turn1Parts },
                  { role: 'user', parts: executed.functionResponseParts },
                ],
                config: modelConfig,
              })
            );

            for await (const chunk of stream2) {
              const delta = chunk.text;
              if (delta) {
                accumulatedText += delta;
                sendSse({ type: 'delta', text: delta });
              }
            }
          }
        }

        const finalReply =
          accumulatedText.trim() ||
          (actions.length > 0
            ? 'Done — I have updated your Focnex workspace.'
            : 'I could not generate a response for that request. Please try rephrasing.');

        lastGeminiFailureAt = 0;
        saveCacheIfSafe(finalReply, actions);
        sendSse({ type: 'done', reply: finalReply, actions });
        res.end();
        return;
      }

      // -----------------------------------------------------------------------
      // Standard Non-Streaming JSON Mode
      // -----------------------------------------------------------------------
      const response1 = await withRetry(() =>
        ai.models.generateContent({
          model: GEMINI_MODEL,
          contents,
          config: modelConfig,
        })
      );

      const functionCalls = response1.functionCalls || [];
      let actions: ProposedAction[] = [];

      if (functionCalls.length > 0) {
        const executed = executeToolCalls(functionCalls, {
          today,
          dailyGoal,
          tasks: sanitizedTasks,
          reminders: sanitizedReminders,
        });
        actions = executed.actions;

        const previousContent = response1.candidates?.[0]?.content;
        if (previousContent && executed.functionResponseParts.length > 0) {
          const response2 = await withRetry(() =>
            ai.models.generateContent({
              model: GEMINI_MODEL,
              contents: [
                ...contents,
                previousContent,
                {
                  role: 'user',
                  parts: executed.functionResponseParts,
                },
              ],
              config: modelConfig,
            })
          );

          const replyText =
            (response2.text || '').trim() ||
            'Done — I have updated your Focnex workspace.';
          lastGeminiFailureAt = 0;
          res.json({ reply: replyText, actions });
          return;
        }
      }

      const replyText =
        (response1.text || '').trim() ||
        'I could not generate a response for that request. Please try rephrasing.';
      lastGeminiFailureAt = 0;
      saveCacheIfSafe(replyText, actions);
      res.json({ reply: replyText, actions });
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.error('[FocnexAI /api/ai/chat error]:', msg);
      const { status, errorCode, message: friendly } = classifyGeminiError(error);
      if (errorCode === 'NETWORK_ERROR' || errorCode === 'AUTH_ERROR' || errorCode === 'MODEL_ERROR') {
        lastGeminiFailureAt = Date.now();
      }

      if (sseStarted) {
        sendSse({ type: 'error', status, errorCode, error: friendly });
        res.end();
      } else {
        res.status(status).json({ errorCode, error: friendly });
      }
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, allowedHosts: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(
      `FocusAI server listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`
    );
  });
}

void startServer();
