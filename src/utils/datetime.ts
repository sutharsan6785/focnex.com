import { addDays, addMonths, addWeeks, format, parseISO } from 'date-fns';
import { ReminderItem, RepeatType } from '../types';

export const COMMON_TIMEZONES: string[] = [
  'UTC',
  'America/Los_Angeles',
  'America/Denver',
  'America/Chicago',
  'America/New_York',
  'America/Toronto',
  'America/Sao_Paulo',
  'Europe/London',
  'Europe/Paris',
  'Europe/Berlin',
  'Asia/Dubai',
  'Asia/Kolkata',
  'Asia/Singapore',
  'Asia/Tokyo',
  'Asia/Seoul',
  'Australia/Sydney',
  'Pacific/Auckland',
];

export function detectBrowserTimezone(): string {
  try {
    const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (tz && /^[A-Za-z0-9_/+\-]+$/.test(tz) && tz.length <= 64) {
      return tz;
    }
  } catch {
    // Fallback below
  }
  return 'UTC';
}

export function getTimezoneOptions(currentTz?: string): string[] {
  const detected = detectBrowserTimezone();
  const set = new Set<string>([detected, ...(currentTz ? [currentTz] : []), ...COMMON_TIMEZONES]);
  return Array.from(set);
}

/**
 * Returns YYYY-MM-DD and HH:mm for a given epoch ms in the specified IANA timezone.
 */
export function epochMsToDateTimeInTimezone(
  epochMs: number,
  timezone: string
): { date: string; time: string } {
  try {
    const formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    const parts = formatter.formatToParts(new Date(epochMs));
    const lookup: Record<string, string> = {};
    for (const p of parts) {
      lookup[p.type] = p.value;
    }
    const hour = lookup.hour === '24' ? '00' : lookup.hour || '00';
    return {
      date: `${lookup.year}-${lookup.month}-${lookup.day}`,
      time: `${hour}:${lookup.minute || '00'}`,
    };
  } catch {
    const d = new Date(epochMs);
    return {
      date: format(d, 'yyyy-MM-dd'),
      time: format(d, 'HH:mm'),
    };
  }
}

export function getTodayInTimezone(timezone: string): string {
  return epochMsToDateTimeInTimezone(Date.now(), timezone).date;
}

export function getCurrentTimeInTimezone(timezone: string): string {
  return epochMsToDateTimeInTimezone(Date.now(), timezone).time;
}

/**
 * Computes timezone offset in milliseconds for a specific UTC instant in an IANA timezone.
 * Positive means timezone is ahead of UTC (e.g., +05:30).
 */
function getTimezoneOffsetMs(utcMs: number, timezone: string): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const parts = formatter.formatToParts(new Date(utcMs));
  const m: Record<string, number> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      m[p.type] = Number(p.value);
    }
  }
  const h = m.hour === 24 ? 0 : m.hour;
  const asUtc = Date.UTC(m.year, (m.month || 1) - 1, m.day || 1, h || 0, m.minute || 0, m.second || 0);
  return asUtc - utcMs;
}

/**
 * Converts wall-clock date (YYYY-MM-DD) + time (HH:mm) in a given IANA timezone
 * into an exact UTC epoch timestamp in milliseconds. Handles DST via two-pass offset resolution.
 */
export function reminderDateTimeToEpochMs(date: string, time: string, timezone: string): number {
  const [y, mo, d] = date.split('-').map(Number);
  const [hh, mm] = time.split(':').map(Number);
  if (!y || !mo || !d || Number.isNaN(hh) || Number.isNaN(mm)) {
    return Date.now();
  }
  const naiveUtc = Date.UTC(y, mo - 1, d, hh, mm, 0, 0);
  try {
    const offset1 = getTimezoneOffsetMs(naiveUtc, timezone);
    const guess1 = naiveUtc - offset1;
    const offset2 = getTimezoneOffsetMs(guess1, timezone);
    return naiveUtc - offset2;
  } catch {
    return new Date(`${date}T${time}:00`).getTime();
  }
}

/**
 * Returns the effective scheduled epoch ms for a reminder (honoring snoozedUntil if active).
 */
export function getEffectiveReminderEpochMs(reminder: ReminderItem): number {
  if (reminder.status === 'snoozed' && reminder.snoozedUntil) {
    const parsed = Date.parse(reminder.snoozedUntil);
    if (!Number.isNaN(parsed)) {
      return parsed;
    }
  }
  return reminderDateTimeToEpochMs(reminder.date, reminder.time, reminder.timezone || 'UTC');
}

/**
 * Computes the next YYYY-MM-DD occurrence date for recurring reminders.
 */
export function computeNextRecurringDate(dateStr: string, repeatType: RepeatType): string {
  const base = parseISO(dateStr);
  switch (repeatType) {
    case 'Daily':
      return format(addDays(base, 1), 'yyyy-MM-dd');
    case 'Weekly':
      return format(addWeeks(base, 1), 'yyyy-MM-dd');
    case 'Monthly':
      return format(addMonths(base, 1), 'yyyy-MM-dd');
    default:
      return dateStr;
  }
}

export function formatDisplayTime(time24: string): string {
  if (!time24 || !time24.includes(':')) return '';
  const [hStr, mStr] = time24.split(':');
  const h = Number(hStr);
  if (Number.isNaN(h)) return time24;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${mStr} ${suffix}`;
}

export function formatDisplayDate(dateStr: string, todayStr: string): string {
  if (!dateStr) return '';
  if (dateStr === todayStr) return 'Today';
  const tomorrow = format(addDays(parseISO(todayStr), 1), 'yyyy-MM-dd');
  if (dateStr === tomorrow) return 'Tomorrow';
  const yesterday = format(addDays(parseISO(todayStr), -1), 'yyyy-MM-dd');
  if (dateStr === yesterday) return 'Yesterday';
  try {
    return format(parseISO(dateStr), 'EEE, MMM d');
  } catch {
    return dateStr;
  }
}

export function formatCountdown(targetMs: number, nowMs: number): string {
  const diffMs = targetMs - nowMs;
  const absMin = Math.floor(Math.abs(diffMs) / 60000);
  const absHrs = Math.floor(absMin / 60);
  const absDays = Math.floor(absHrs / 24);

  if (Math.abs(diffMs) < 60000) {
    return diffMs >= 0 ? 'Due now' : 'Just passed';
  }

  let span = '';
  if (absDays > 0) {
    const remHrs = absHrs % 24;
    span = remHrs > 0 ? `${absDays}d ${remHrs}h` : `${absDays}d`;
  } else if (absHrs > 0) {
    const remMin = absMin % 60;
    span = remMin > 0 ? `${absHrs}h ${remMin}m` : `${absHrs}h`;
  } else {
    span = `${absMin}m`;
  }

  return diffMs >= 0 ? `in ${span}` : `${span} overdue`;
}

export function getDefaultNextHourTime(timezone: string): { date: string; time: string } {
  const nextMs = Date.now() + 60 * 60 * 1000;
  const { date, time } = epochMsToDateTimeInTimezone(nextMs, timezone);
  const [h] = time.split(':');
  return { date, time: `${h}:00` };
}
