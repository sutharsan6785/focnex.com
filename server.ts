import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GoogleGenAI, Type } from '@google/genai';
import type { Content, FunctionDeclaration } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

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
const VALID_REPEATS = ['Never', 'Daily', 'Weekly', 'Monthly'] as const;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const createTaskDeclaration: FunctionDeclaration = {
  name: 'create_task',
  description:
    'Create a new task in the user workspace whenever the user asks to add, create, schedule, or log a task or to-do item.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: {
        type: Type.STRING,
        description: 'Concise actionable task title (max 120 characters).',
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
};

const createReminderDeclaration: FunctionDeclaration = {
  name: 'create_reminder',
  description:
    'Schedule a timed reminder notification when the user explicitly asks to be reminded at a specific date and time.',
  parameters: {
    type: Type.OBJECT,
    properties: {
      title: {
        type: Type.STRING,
        description: 'Reminder title (max 120 characters).',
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
};

interface ProposedTaskAction {
  type: 'create_task';
  payload: {
    title: string;
    description: string;
    dueDate: string;
    dueTime: string;
    category: (typeof VALID_CATEGORIES)[number];
    priority: (typeof VALID_PRIORITIES)[number];
    status: 'todo';
  };
}

interface ProposedReminderAction {
  type: 'create_reminder';
  payload: {
    title: string;
    description: string;
    date: string;
    time: string;
    category: (typeof VALID_CATEGORIES)[number];
    repeatType: (typeof VALID_REPEATS)[number];
  };
}

type ProposedAction = ProposedTaskAction | ProposedReminderAction;

function sanitizeCategory(raw: unknown): (typeof VALID_CATEGORIES)[number] {
  if (typeof raw === 'string') {
    const match = VALID_CATEGORIES.find((c) => c.toLowerCase() === raw.trim().toLowerCase());
    if (match) return match;
  }
  return 'General';
}

function sanitizePriority(raw: unknown): (typeof VALID_PRIORITIES)[number] {
  if (typeof raw === 'string') {
    const match = VALID_PRIORITIES.find((p) => p === raw.trim().toLowerCase());
    if (match) return match;
  }
  return 'medium';
}

function sanitizeRepeat(raw: unknown): (typeof VALID_REPEATS)[number] {
  if (typeof raw === 'string') {
    const match = VALID_REPEATS.find((r) => r.toLowerCase() === raw.trim().toLowerCase());
    if (match) return match;
  }
  return 'Never';
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '256kb' }));

  // Lightweight health endpoint (never exposes secrets)
  app.get('/api/ai/health', (_req, res) => {
    const key = process.env.GEMINI_API_KEY?.trim();
    res.json({
      ok: true,
      aiConfigured: Boolean(key && key !== 'MY_GEMINI_API_KEY'),
      model: 'gemini-4-hydrogen',
    });
  });

  // Authenticated server-side Gemini Assistant endpoint
  app.post('/api/ai/chat', async (req, res) => {
    try {
      // 1. Verify Firebase ID Token from Authorization header
      const authHeader = req.headers.authorization || '';
      const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
      const verifiedUser = await verifyFirebaseIdToken(token);
      if (!verifiedUser) {
        res.status(401).json({
          error: 'Authentication required. Please sign in to use the FocusAI Assistant.',
        });
        return;
      }
      if (!verifiedUser.emailVerified) {
        res.status(403).json({
          error: 'Please verify your email address before using the FocusAI Assistant.',
        });
        return;
      }

      // 2. Verify Gemini server key is configured
      const ai = getGeminiClient();
      if (!ai) {
        res.status(503).json({
          error:
            'AI service is not configured on the server yet. Please configure GEMINI_API_KEY in Settings > Secrets.',
        });
        return;
      }

      // 3. Validate request body
      const body = req.body as {
        message?: unknown;
        history?: unknown;
        context?: {
          userName?: unknown;
          timezone?: unknown;
          today?: unknown;
          currentTime?: unknown;
          tasks?: unknown;
          reminders?: unknown;
        };
      };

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
        typeof body.context?.userName === 'string'
          ? body.context.userName.slice(0, 80)
          : 'User';

      const rawTasks = Array.isArray(body.context?.tasks) ? body.context.tasks.slice(0, 40) : [];
      const rawReminders = Array.isArray(body.context?.reminders)
        ? body.context.reminders.slice(0, 40)
        : [];

      const taskSummaryLines = rawTasks.map((t: Record<string, unknown>) => {
        const title = String(t.title || '').slice(0, 100);
        const status = String(t.status || 'todo');
        const priority = String(t.priority || 'medium');
        const category = String(t.category || 'General');
        const dueDate = String(t.dueDate || '');
        const dueTime = t.dueTime ? ` ${String(t.dueTime)}` : '';
        return `- [${status}] (${priority}) ${title} | ${category} | Due: ${dueDate}${dueTime}`;
      });

      const reminderSummaryLines = rawReminders.map((r: Record<string, unknown>) => {
        const title = String(r.title || '').slice(0, 100);
        const status = String(r.status || 'scheduled');
        const category = String(r.category || 'General');
        const date = String(r.date || '');
        const time = String(r.time || '');
        const repeat = String(r.repeatType || 'Never');
        return `- [${status}] ${title} | ${category} | ${date} ${time} (Repeat: ${repeat})`;
      });

      const systemInstruction = [
        `You are FocusAI, a concise, practical personal productivity assistant helping ${userName}.`,
        `Current user date: ${today}. Current local time: ${currentTime || 'unknown'}. Timezone: ${timezone}.`,
        `You can summarize tasks and reminders, design focused daily schedules with realistic time blocks, give actionable productivity suggestions, and create new tasks or reminders using your tools when the user requests it.`,
        `When the user asks to create a task or reminder, call the create_task or create_reminder function with accurate YYYY-MM-DD dates (relative to today ${today}) and 24-hour HH:mm times.`,
        `Keep responses clear, structured, scannable, and grounded strictly in the user's real workspace data below. Never invent fake tasks that aren't listed.`,
        ``,
        `USER'S CURRENT TASKS (${taskSummaryLines.length}):`,
        taskSummaryLines.length > 0 ? taskSummaryLines.join('\n') : '(No tasks yet)',
        ``,
        `USER'S CURRENT REMINDERS (${reminderSummaryLines.length}):`,
        reminderSummaryLines.length > 0 ? reminderSummaryLines.join('\n') : '(No reminders yet)',
      ].join('\n');

      // Build sanitized multi-turn history (last 12 messages)
      const contents: Content[] = [];
      if (Array.isArray(body.history)) {
        const recent = body.history.slice(-12);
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

      const tools = [{ functionDeclarations: [createTaskDeclaration, createReminderDeclaration] }];

      // Turn 1: Ask Gemini (with function calling enabled)
      const response1 = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents,
        config: {
          systemInstruction,
          tools,
        },
      });

      const actions: ProposedAction[] = [];
      const functionCalls = response1.functionCalls || [];

      if (functionCalls.length > 0) {
        const functionResponseParts = [];

        for (const call of functionCalls) {
          const args = (call.args || {}) as Record<string, unknown>;
          if (call.name === 'create_task') {
            const title = String(args.title || '').trim().slice(0, 140);
            const description = String(args.description || '').trim().slice(0, 1000);
            const dueDate =
              typeof args.dueDate === 'string' && DATE_RE.test(args.dueDate) ? args.dueDate : today;
            const dueTime =
              typeof args.dueTime === 'string' && TIME_RE.test(args.dueTime) ? args.dueTime : '';
            const category = sanitizeCategory(args.category);
            const priority = sanitizePriority(args.priority);

            if (title) {
              const action: ProposedTaskAction = {
                type: 'create_task',
                payload: {
                  title,
                  description,
                  dueDate,
                  dueTime,
                  category,
                  priority,
                  status: 'todo',
                },
              };
              actions.push(action);
              functionResponseParts.push({
                functionResponse: {
                  id: call.id,
                  name: call.name,
                  response: {
                    status: 'created',
                    task: action.payload,
                  },
                },
              });
            }
          } else if (call.name === 'create_reminder') {
            const title = String(args.title || '').trim().slice(0, 140);
            const description = String(args.description || '').trim().slice(0, 1000);
            const date =
              typeof args.date === 'string' && DATE_RE.test(args.date) ? args.date : today;
            const time =
              typeof args.time === 'string' && TIME_RE.test(args.time) ? args.time : '09:00';
            const category = sanitizeCategory(args.category);
            const repeatType = sanitizeRepeat(args.repeatType);

            if (title) {
              const action: ProposedReminderAction = {
                type: 'create_reminder',
                payload: {
                  title,
                  description,
                  date,
                  time,
                  category,
                  repeatType,
                },
              };
              actions.push(action);
              functionResponseParts.push({
                functionResponse: {
                  id: call.id,
                  name: call.name,
                  response: {
                    status: 'created',
                    reminder: action.payload,
                  },
                },
              });
            }
          }
        }

        // Turn 2: Let Gemini produce a natural confirmation response summarizing the created items
        const previousContent = response1.candidates?.[0]?.content;
        if (previousContent && functionResponseParts.length > 0) {
          const response2 = await ai.models.generateContent({
            model: 'gemini-4-hydrogen',
            contents: [
              ...contents,
              previousContent,
              {
                role: 'user',
                parts: functionResponseParts,
              },
            ],
            config: {
              systemInstruction,
              tools,
            },
          });

          const replyText =
            (response2.text || '').trim() ||
            'Done — I have added that to your FocusAI workspace.';
          res.json({ reply: replyText, actions });
          return;
        }
      }

      const replyText =
        (response1.text || '').trim() ||
        'I could not generate a response for that request. Please try rephrasing.';
      res.json({ reply: replyText, actions });
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unexpected AI service error.';
      console.error('[FocusAI /api/ai/chat error]:', msg);
      const status =
        msg.includes('429') || msg.includes('RESOURCE_EXHAUSTED')
          ? 429
          : msg.includes('API_KEY_INVALID') || msg.includes('PERMISSION_DENIED')
          ? 502
          : 500;
      res.status(status).json({
        error:
          status === 429
            ? 'AI rate limit reached. Please try again in a moment or check your API quota in Settings > Secrets.'
            : status === 502
            ? 'AI API key verification failed. Please check GEMINI_API_KEY in Settings > Secrets.'
            : 'Unable to reach the AI assistant right now. Please try again.',
      });
    }
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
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
    console.log(`FocusAI server listening on http://0.0.0.0:${PORT} (${IS_PROD ? 'production' : 'development'})`);
  });
}

void startServer();
