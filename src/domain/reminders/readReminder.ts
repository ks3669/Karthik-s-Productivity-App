import { titleFrom } from '../notes/title';
import { takeOut, urgentAt } from './findWhen';
import { parseReminderDraft } from './parseReminder';
import { toIsoDate } from './schedule';
import type { ReminderSchedule, RepeatFrequency } from './types';

export interface ReadReminder {
  title: string;
  date: string | null;
  time: string | null;
  tag: 'General' | 'Today' | 'Urgent';
  /** Only there when it comes again, as in "every Monday" or "daily". */
  repeat?: Exclude<RepeatFrequency, 'none'>;
  /** The weekdays it comes on, 0 (Sun) to 6 (Sat), when they were named. */
  weeklyDays?: number[];
}

/** "Pay rent, urgent" is shown with the mark "Urgent", so the title does not have to say it as well. */
function withoutMark(title: string): string {
  const mark = urgentAt(title);
  return (mark && takeOut(title, [mark])) || title;
}

/**
 * Typed words as a reminder, read like a line on the Reminders page. Nothing is lost: a word is either
 * in the title, or it says when or how urgent it is, and then the reminder shows that.
 */
export function readReminder(words: string, now = new Date()): ReadReminder {
  const { title, tag, schedule } = parseReminderDraft(words, now);
  const once = { title: titleFrom(withoutMark(title)), date: schedule?.date ?? null, time: schedule?.time ?? null, tag };
  if (!schedule || schedule.repeat === 'none') return once;
  return { ...once, repeat: schedule.repeat, ...(schedule.weeklyDays && { weeklyDays: schedule.weeklyDays }) };
}

/** When it will come, to say so before it is saved. Without a day or a rhythm it counts for today. */
export function heardSchedule({ date, time, repeat, weeklyDays }: ReadReminder, now: Date): ReminderSchedule {
  return {
    date: date ?? (repeat ? null : toIsoDate(now)),
    time,
    repeat: repeat ?? 'none',
    ...(weeklyDays && { weeklyDays })
  };
}

/** Whether the words also said when, so that they are more than a name. */
export const saysWhen = ({ date, time, repeat }: ReadReminder) => Boolean(date || time || repeat);
