import { dayName, inSentence, onDay, scheduleWords } from './inWords';
import { groupByDay, inOneList } from './listGroups';
import { computeNextOccurrence } from './occurrence';
import { hasActiveSchedule, toIsoDate } from './schedule';
import type { ReminderItem, ReminderSchedule } from './types';

/**
 * What the quiet line at the bottom says after a change. A day is only named when the reminder
 * really stands there now: one for every Monday that is moved to tomorrow still comes on Monday.
 */

function dayOf(reminder: ReminderItem, now: Date): string | null {
  return inOneList(groupByDay([reminder], now))[0]?.day ?? null;
}

/** How often it comes, without the day it begins on. */
function rhythm(schedule: ReminderSchedule | null | undefined): string {
  const { repeat = 'none', weeklyDays = [], customEvery = 1, customUnit = 'days' } = schedule ?? {};
  return JSON.stringify([repeat, weeklyDays, customEvery, customUnit]);
}

/** "Tomorrow, 5:00 PM", with the day it really stands on. */
function newPlace(reminder: ReminderItem, now: Date): string {
  const { schedule } = reminder;
  const day = dayOf(reminder, now);
  if (schedule && hasActiveSchedule(schedule)) return scheduleWords({ ...schedule, date: day }, now);
  return day ? dayName(day, now) : 'Any day';
}

/**
 * "Moved to tomorrow" when only the day is another one, "Set for Friday, 3:00 PM" for more than
 * that, or null when nothing about when is different.
 */
export function movedWords(before: ReminderItem, after: ReminderItem, now: Date): string | null {
  const was = before.schedule ?? null;
  const is = after.schedule ?? null;
  const sameDay = (was?.date || null) === (is?.date || null);
  const sameTime = (was?.time || null) === (is?.time || null);
  const sameRhythm = rhythm(was) === rhythm(is);
  if (sameDay && sameTime && sameRhythm) return null;
  if (!hasActiveSchedule(is)) return 'Any day is fine now';

  const day = dayOf(after, now);
  const isAnyTimeToday = is?.repeat === 'none' && !is.time && day === toIsoDate(now);
  if (sameDay && sameRhythm && isAnyTimeToday) return 'Any time today is fine';
  // Moving to today drops a time that is over. That is still only another day.
  const onlyTheDay = !sameDay && sameRhythm && (sameTime || (!is?.time && day === toIsoDate(now)));
  if (day && onlyTheDay) return `Moved to ${inSentence(dayName(day, now))}`;
  return `Set for ${inSentence(newPlace(after, now))}`;
}

/** The same for several at once: "Both moved to tomorrow", "All 4 moved to tomorrow". */
export function movedTogetherWords(after: readonly ReminderItem[], now: Date): string {
  const days = new Set(after.map((reminder) => dayOf(reminder, now)));
  const [day] = days;
  const place = days.size === 1 && day ? ` to ${inSentence(dayName(day, now))}` : '';
  if (after.length === 1) return `Moved${place}`;
  return `${after.length === 2 ? 'Both' : `All ${after.length}`} moved${place}`;
}

/** Offered after one late reminder was moved. */
export function moveOthersWords(count: number): string {
  return count === 1 ? 'Move the other late one too' : `Move the other ${count} late ones too`;
}

/** "Added for tomorrow, 5:00 PM", "Added for any day". */
export function addedWords(added: ReminderItem, now: Date): string {
  return `Added for ${inSentence(newPlace(added, now))}`;
}

/** For a repeating one that was ticked at `doneAt`: "tomorrow" or "on Friday", or null if it is over. */
export function comesBackWords(reminder: ReminderItem, doneAt: number, now: Date): string | null {
  const { schedule } = reminder;
  if (!schedule || schedule.repeat === 'none') return null;
  const next = computeNextOccurrence(schedule, now, doneAt);
  return next?.date ? onDay(next.date, now) : null;
}
