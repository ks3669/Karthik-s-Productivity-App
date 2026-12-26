import type { ReminderItem } from '../../../domain/reminders/types';
import { occursOnDate, scheduleOf } from '../../../domain/reminders/occurrence';
import { formatScheduleSummary, toIsoDate } from '../../../domain/reminders/schedule';

const DEFAULT_TIMELESS_HOUR = 9;
const DEFAULT_TIMELESS_MINUTE = 0;

export interface DueOccurrence {
  occurrenceKey: string;
  reminder: ReminderItem;
}

/**
 * Returns a unique occurrence key if the reminder is due now (including catching up
 * if the Mac was shut down or asleep when the scheduled time passed today), or null.
 */
export function getDueOccurrence(reminder: ReminderItem, now: Date): DueOccurrence | null {
  const sched = scheduleOf(reminder);
  if (reminder.completed || !sched) return null;

  if (!sched.date && sched.repeat === 'none') return null;

  if (!occursOnDate(sched, now)) return null;

  let targetHour = DEFAULT_TIMELESS_HOUR;
  let targetMin = DEFAULT_TIMELESS_MINUTE;
  if (sched.time) {
    const [hStr = '', mStr = ''] = sched.time.split(':');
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
    lines.push('Reminder due now. Click to open.');
  }

  return {
    title,
    body: lines.join('\n')
  };
}
