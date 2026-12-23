import type { ReminderItem, ReminderSchedule } from './types';
import { toIsoDate } from './schedule';

export type OverdueTarget = 'today' | 'tomorrow' | 'weekend';

export interface RescheduleSnapshotEntry {
  id: string;
  schedule: ReminderSchedule | null;
  postponeCount?: number;
  lastPostponedAt?: number;
  updatedAt?: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_24_RE = /^(\d{2}):(\d{2})$/;

/** Minutes after midnight for a saved "HH:MM" time (540 is 9:00 AM), or null without a usable time. */
export function parseTimeMinutes(time24: string | null | undefined): number | null {
  if (!time24) return null;
  const match = TIME_24_RE.exec(time24);
  if (!match) return null;
  const h = parseInt(match[1], 10);
  const m = parseInt(match[2], 10);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/**
 * Returns true if an active (incomplete) reminder is past its scheduled date or time.
 * Safe against missing or malformed schedule values.
 */
export function isReminderOverdue(reminder: ReminderItem, now: Date = new Date()): boolean {
  if (reminder.completed) return false;
  const sched = reminder.schedule;
  if (!sched || !sched.date || !ISO_DATE_RE.test(sched.date)) return false;

  const todayIso = toIsoDate(now);
  if (sched.date < todayIso) return true;
  if (sched.date > todayIso) return false;

  // Scheduled for today: only overdue once an explicit time has passed.
  const slotMinutes = parseTimeMinutes(sched.time);
  if (slotMinutes === null) return false;
  const nowMinutes = now.getHours() * 60 + now.getMinutes();
  return slotMinutes < nowMinutes;
}

export function getOverdueReminders(
  reminders: ReminderItem[],
  now: Date = new Date()
): ReminderItem[] {
  return reminders.filter((rem) => isReminderOverdue(rem, now));
}

/**
 * Resolves a triage destination to a concrete future/current ISO date string (YYYY-MM-DD).
 * Always advances weekend forward (Mon-Fri -> Sat, Sat -> Sun, Sun -> next Sat).
 */
export function resolveOverdueTargetDate(
  target: OverdueTarget,
  now: Date = new Date()
): string {
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (target === 'today') {
    return toIsoDate(base);
  }
  if (target === 'tomorrow') {
    base.setDate(base.getDate() + 1);
    return toIsoDate(base);
  }
  const dow = base.getDay();
  const daysToAdd = dow === 6 ? 1 : dow === 0 ? 6 : 6 - dow;
  base.setDate(base.getDate() + daysToAdd);
  return toIsoDate(base);
}

/**
 * Reschedules a reminder to `targetDateIso`, increments `postponeCount` & `lastPostponedAt`,
 * and clears an already-passed time if moving to Today so the task stops being immediately overdue.
 */
export function applyPostponeToReminder(
  reminder: ReminderItem,
  targetDateIso: string,
  now: Date = new Date()
): ReminderItem {
  const prev = reminder.schedule;
  const todayIso = toIsoDate(now);
  const nowMinutes = now.getHours() * 60 + now.getMinutes();

  let nextTime = prev?.time ?? null;
  if (targetDateIso === todayIso && nextTime) {
    const slotMinutes = parseTimeMinutes(nextTime);
    if (slotMinutes !== null && slotMinutes <= nowMinutes) {
      nextTime = null;
    }
  }

  const nextSchedule: ReminderSchedule = {
    ...(prev ?? { date: targetDateIso, time: null, repeat: 'none' }),
    date: targetDateIso,
    time: nextTime
  };

  const nowMs = now.getTime();
  return {
    ...reminder,
    schedule: nextSchedule,
    postponeCount: (reminder.postponeCount ?? 0) + 1,
    lastPostponedAt: nowMs,
    updatedAt: nowMs
  };
}

/** True when a schedule change moved an existing dated reminder to a strictly later date. */
export function isSchedulePostponed(
  prevSchedule: ReminderSchedule | null | undefined,
  nextSchedule: ReminderSchedule | null | undefined
): boolean {
  if (!prevSchedule?.date || !nextSchedule?.date) return false;
  if (!ISO_DATE_RE.test(prevSchedule.date) || !ISO_DATE_RE.test(nextSchedule.date)) return false;
  return nextSchedule.date > prevSchedule.date;
}

export function formatShortCompletedDate(timestampMs: number, now: Date = new Date()): string {
  const dt = new Date(timestampMs);
  if (!Number.isFinite(dt.getTime())) return '';
  if (toIsoDate(dt) === toIsoDate(now)) return 'Done today';
  const yest = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (toIsoDate(dt) === toIsoDate(yest)) return 'Done yesterday';
  return `Done ${dt.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`;
}
