import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { formatScheduleSummary, parseIsoDate, toIsoDate } from '../../../domain/reminders/schedule';

const DEFAULT_TIMELESS_HOUR = 9;
const DEFAULT_TIMELESS_MINUTE = 0;

function diffDays(a: Date, b: Date): number {
  const utcA = Date.UTC(a.getFullYear(), a.getMonth(), a.getDate());
  const utcB = Date.UTC(b.getFullYear(), b.getMonth(), b.getDate());
  return Math.round((utcA - utcB) / (24 * 60 * 60 * 1000));
}

/**
 * Checks whether a reminder schedule occurs on a given calendar date (`targetDate`).
 */
export function doesScheduleOccurOnDate(schedule: ReminderSchedule, targetDate: Date): boolean {
  const targetIso = toIsoDate(targetDate);
  const anchorDate = schedule.date ? parseIsoDate(schedule.date) : null;

  if (anchorDate && diffDays(targetDate, anchorDate) < 0) {
    return false;
  }

  if (schedule.repeat === 'none') {
    return schedule.date ? schedule.date === targetIso : false;
  }

  if (schedule.repeat === 'daily') {
    return true;
  }

  if (schedule.repeat === 'weekdays') {
    const day = targetDate.getDay();
    return day >= 1 && day <= 5;
  }

  if (schedule.repeat === 'weekly') {
    const days = schedule.weeklyDays ?? [];
    if (days.length > 0) {
      return days.includes(targetDate.getDay());
    }
    return anchorDate ? targetDate.getDay() === anchorDate.getDay() : false;
  }

  if (schedule.repeat === 'monthly') {
    return anchorDate ? targetDate.getDate() === anchorDate.getDate() : targetDate.getDate() === 1;
  }

  if (schedule.repeat === 'yearly') {
    if (!anchorDate) return false;
    return (
      targetDate.getMonth() === anchorDate.getMonth() &&
      targetDate.getDate() === anchorDate.getDate()
    );
  }

  if (schedule.repeat === 'custom') {
    if (!anchorDate) return false;
    const every = Math.max(1, schedule.customEvery || 1);
    const unit = schedule.customUnit || 'days';
    if (unit === 'days') {
      return diffDays(targetDate, anchorDate) % every === 0;
    }
    if (unit === 'weeks') {
      const days = diffDays(targetDate, anchorDate);
      return days % (every * 7) === 0;
    }
    if (unit === 'months') {
      if (targetDate.getDate() !== anchorDate.getDate()) return false;
      const monthDiff =
        (targetDate.getFullYear() - anchorDate.getFullYear()) * 12 +
        (targetDate.getMonth() - anchorDate.getMonth());
      return monthDiff >= 0 && monthDiff % every === 0;
    }
    if (unit === 'years') {
      if (
        targetDate.getMonth() !== anchorDate.getMonth() ||
        targetDate.getDate() !== anchorDate.getDate()
      ) {
        return false;
      }
      const yearDiff = targetDate.getFullYear() - anchorDate.getFullYear();
      return yearDiff >= 0 && yearDiff % every === 0;
    }
  }

  return false;
}

export interface DueOccurrence {
  occurrenceKey: string;
  reminder: ReminderItem;
}

/**
 * Returns a unique occurrence key if the reminder is due now (including catching up
 * if the Mac was shut down or asleep when the scheduled time passed today), or null.
 */
export function getDueOccurrence(reminder: ReminderItem, now: Date): DueOccurrence | null {
  if (reminder.completed || !reminder.schedule) return null;
  const sched = reminder.schedule;

  if (!sched.date && sched.repeat === 'none') return null;

  if (!doesScheduleOccurOnDate(sched, now)) return null;

  let targetHour = DEFAULT_TIMELESS_HOUR;
  let targetMin = DEFAULT_TIMELESS_MINUTE;
  if (sched.time) {
    const [hStr, mStr] = sched.time.split(':');
    const h = parseInt(hStr, 10);
    const m = parseInt(mStr, 10);
    if (Number.isFinite(h) && Number.isFinite(m)) {
      targetHour = h;
      targetMin = m;
    }
  }

  const dueAt = new Date(
    now.getFullYear(),
    now.getMonth(),
    now.getDate(),
    targetHour,
    targetMin,
    0,
    0
  );

  if (now.getTime() < dueAt.getTime()) {
    return null;
  }

  // Avoid firing retroactively if the user created/rescheduled a reminder for a time already past today
  // (allowing a 60s margin for picking the current minute).
  if (reminder.createdAt && reminder.createdAt > dueAt.getTime() + 60_000) {
    return null;
  }

  const timeTag = sched.time ?? `${String(targetHour).padStart(2, '0')}:${String(targetMin).padStart(2, '0')}`;
  const occurrenceKey = `${reminder.id}:${toIsoDate(now)}:${timeTag}`;
  return { occurrenceKey, reminder };
}

export function buildNotificationPayload(reminder: ReminderItem): {
  title: string;
  body: string;
} {
  const prefix = reminder.tag === 'Urgent' ? '🚨' : '🔔';
  const title = `${prefix} ${reminder.title}`;

  const lines: string[] = [];
  const schedText = formatScheduleSummary(reminder.schedule);
  if (schedText) {
    lines.push(`Scheduled: ${schedText}`);
  } else if (reminder.tag && reminder.tag !== 'General') {
    lines.push(`Priority: ${reminder.tag}`);
  }

  const pendingSubs = reminder.subReminders.filter((s) => !s.completed);
  if (pendingSubs.length > 0) {
    const shown = pendingSubs.slice(0, 3);
    lines.push(`Sub-reminders (${pendingSubs.length}):`);
    shown.forEach((sub) => {
      lines.push(`• ${sub.title}`);
    });
    if (pendingSubs.length > 3) {
      lines.push(`+${pendingSubs.length - 3} more`);
    }
  } else if (reminder.subReminders.length > 0) {
    lines.push(`All ${reminder.subReminders.length} sub-reminders completed`);
  } else if (lines.length === 0) {
    lines.push('Reminder due now — click to open.');
  }

  return {
    title,
    body: lines.join('\n')
  };
}
