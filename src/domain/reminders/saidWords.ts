import { WEEKDAY_NAMES } from './calendarPages';
import { repeats, weekdaysOf } from './choosing';
import { clockTime, dayName, inSentence, onDay, scheduleWords } from './inWords';
import { groupByDay, inOneList } from './listGroups';
import { computeNextOccurrence, scheduleOf } from './occurrence';
import { parseTimeMinutes } from './overdue';
import { MONTH_NAMES, hasActiveSchedule, parseIsoDate, toIsoDate } from './schedule';
import type { CustomRepeatUnit, ReminderItem, ReminderSchedule } from './types';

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

/** "Monday, Wednesday and Friday". */
function listed(names: string[]): string {
  return names.length < 2 ? names.join() : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

const ORDINAL = new Intl.PluralRules('en', { type: 'ordinal' });
const ENDINGS: Record<string, string> = { one: 'st', two: 'nd', few: 'rd' };
const nth = (day: number) => `${day}${ENDINGS[ORDINAL.select(day)] ?? 'th'}`;

/** After how many days, weeks, months or years a rhythm comes again. */
function interval({ repeat, customEvery, customUnit }: ReminderSchedule): [number, CustomRepeatUnit] {
  if (repeat === 'custom') return [Math.max(1, customEvery || 1), customUnit || 'days'];
  return [1, repeat === 'weekly' ? 'weeks' : repeat === 'monthly' ? 'months' : repeat === 'yearly' ? 'years' : 'days'];
}

/** What a rhythm comes on: "Wednesday and Thursday", "the 28th", "March 3". Nothing when it only counts days. */
function comesOn(schedule: ReminderSchedule): string {
  const { date, monthDay, repeat } = schedule;
  const [, unit] = interval(schedule);
  if (repeat === 'weekly') return listed(weekdaysOf(schedule).map((weekday) => WEEKDAY_NAMES[weekday] ?? ''));
  if (unit === 'days' || !date) return '';
  const start = parseIsoDate(date);
  if (unit === 'weeks') return WEEKDAY_NAMES[start.getDay()] ?? '';
  if (unit === 'years') return `${MONTH_NAMES[start.getMonth()]} ${start.getDate()}`;
  return `the ${nth(monthDay?.date === date ? monthDay.day : start.getDate())}`;
}

/**
 * "Every Thursday from now on", for a rhythm that went to other days and stays there. That is more
 * than one move, so it is said. Null when only one of its turns went, or when it is another rhythm.
 */
function movedForGood(before: ReminderItem, after: ReminderItem, now: Date): string | null {
  const was = before.schedule;
  const is = after.schedule;
  const first = dayOf(after, now);
  if (!was || !is || !first || was.repeat !== is.repeat || is.repeat === 'none') return null;
  const [every, unit] = interval(is);
  const days = comesOn(is);
  if (!days || days === comesOn(was) || interval(was).join() !== interval(is).join()) return null;

  const often = every === 1 ? unit.slice(0, -1) : `${every} ${unit}`;
  const words = is.repeat === 'weekly' ? `Every ${days}` : `Every ${often} on ${days}`;
  const minutes = parseTimeMinutes(is.time);
  const time = minutes !== null && is.time !== was.time ? ` at ${clockTime(minutes)}` : '';
  // It can also begin later than it could. Then the days before that are not meant.
  const [year, month, day] = [now.getFullYear(), now.getMonth(), now.getDate()];
  const nextRound = {
    days: new Date(year, month, day + every),
    weeks: new Date(year, month, day + 7 * every),
    months: new Date(year, month + every, day),
    years: new Date(year + every, month, day)
  }[unit];
  const start = parseIsoDate(first) < nextRound ? 'now' : onDay(first, now).replace(/^on /, '');
  return `${words}${time} from ${start} on`;
}

function compareSchedules(was: ReminderSchedule | null, is: ReminderSchedule | null) {
  const sameDay = (was?.date || null) === (is?.date || null);
  const sameTime = (was?.time || null) === (is?.time || null);
  const sameRhythm = rhythm(was) === rhythm(is);
  return { sameDay, sameTime, sameRhythm };
}

/**
 * "Moved to tomorrow" when only the day is another one, "Set for Friday, 3:00 PM" for more than
 * that, "Every Thursday from now on" for a rhythm, or null when nothing about when is different.
 */
export function movedWords(before: ReminderItem, after: ReminderItem, now: Date): string | null {
  const was = before.schedule ?? null;
  const is = after.schedule ?? null;
  const { sameDay, sameTime, sameRhythm } = compareSchedules(was, is);
  if (sameDay && sameTime && sameRhythm) return null;
  if (!hasActiveSchedule(is)) return 'Any day is fine now';
  const forGood = movedForGood(before, after, now);
  if (forGood) return forGood;

  const day = dayOf(after, now);
  const noTimeToday = !is?.time && day === toIsoDate(now);
  const isAnyTimeToday = is?.repeat === 'none' && noTimeToday;
  if (sameDay && sameRhythm && isAnyTimeToday) return 'Any time today is fine';
  // Moving to today drops a time that is over. That is still only another day.
  const onlyTheDay = !sameDay && sameRhythm && (sameTime || noTimeToday);
  if (day && onlyTheDay) return `Moved to ${inSentence(dayName(day, now))}`;
  return `Set for ${inSentence(newPlace(after, now))}`;
}

/**
 * The same for what `moveOpenTurn` has moved: "Moved to today", "Both moved to tomorrow", "All 4 moved
 * to tomorrow". `goOn` are the rhythms of which only the missed turn went there. When that is the only
 * one, it says when the next turn comes, and of several it says that it was just this once.
 */
export function movedTogetherWords(
  after: readonly ReminderItem[],
  now: Date,
  goOn: readonly ReminderItem[] = []
): string {
  const comesBack = (reminder: ReminderItem) => {
    const day = dayOf(reminder, now);
    return day && `it comes back ${onDay(day, now)}`;
  };
  const days = new Set(after.map((reminder) => dayOf(reminder, now)));
  const [day] = days;
  const place = days.size === 1 && day ? ` to ${inSentence(dayName(day, now))}` : '';
  if (after.length > 1) {
    const all = after.length === 2 ? 'Both' : `All ${after.length}`;
    return `${all} moved${place}${goOn.length > 0 ? ', just this once' : ''}`;
  }
  // It went on with its next turn, which can come before the day that was chosen.
  if (after[0] && repeats(after[0].schedule)) return comesBack(after[0])?.replace(/^i/, 'I') ?? 'Moved';
  const next = goOn[0] && comesBack(goOn[0]);
  return `Moved${place}${next ? `, and ${next}` : ''}`;
}

/** Offered after one late reminder was moved. */
export function moveOthersWords(count: number): string {
  return count === 1 ? 'Move the other late one too' : `Move the other ${count} late ones too`;
}

/** "Added for tomorrow, 5:00 PM", "Added for any day". */
export function addedWords(added: ReminderItem, now: Date): string {
  return `Added for ${inSentence(newPlace(added, now))}`;
}

/**
 * "Updated to tomorrow, 5:00 PM: Buy milk", for one that was there already and got a new day. The
 * title comes last, because a phone cuts the end of a long line.
 */
export function updatedWords(updated: ReminderItem, now: Date): string {
  return `Updated to ${inSentence(newPlace(updated, now))}: ${updated.title}`;
}

/** For a repeating one that was ticked at `doneAt`: "tomorrow" or "on Friday", or null if it is over. */
export function comesBackWords(reminder: ReminderItem, doneAt: number, now: Date): string | null {
  const schedule = scheduleOf(reminder);
  if (!schedule || schedule.repeat === 'none') return null;
  const next = computeNextOccurrence(schedule, now, doneAt);
  return next?.date ? onDay(next.date, now) : null;
}
