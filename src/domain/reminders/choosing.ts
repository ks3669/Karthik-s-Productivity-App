import { groupByDay, inOneList } from './listGroups';
import { addDays, nextOccurrenceAfter, occursOnDate, startOfDay } from './occurrence';
import { parseTimeMinutes } from './overdue';
import { createEmptySchedule, parseIsoDate, toIsoDate } from './schedule';
import type { ReminderSchedule } from './types';

/**
 * What somebody means who presses a day: which days are worth offering as words, and what becomes of
 * the time and the rhythm when a reminder goes to another day. Days are YYYY-MM-DD, as they are saved.
 */

type Saved = ReminderSchedule | null | undefined;

const MONDAY = 1;
const FRIDAY = 5;
const SATURDAY = 6;

const weekdayOf = (day: string) => parseIsoDate(day).getDay();
const repeats = (schedule: Saved) => Boolean(schedule?.repeat && schedule.repeat !== 'none');

/** What is saved can be damaged. Then the choice begins from nothing, so that it works again. */
function toChange(schedule: Saved): ReminderSchedule {
  if (typeof schedule !== 'object' || schedule === null) return createEmptySchedule();
  return { ...schedule, repeat: schedule.repeat ?? 'none' };
}

/**
 * Four days that can be said in one word: today, tomorrow, and after them the weekend and the start of
 * the week. Friday comes in where one of those two is today or tomorrow already. All of them lie in
 * the next six days, so a name always means the coming one, and no day is there twice.
 */
export function quickDays(now: Date): string[] {
  const inDays = (count: number) => toIsoDate(addDays(startOfDay(now), count));
  const named = [2, 3, 4, 5, 6].map(inDays);
  const two = [SATURDAY, MONDAY, FRIDAY]
    .flatMap((weekday) => named.filter((day) => weekdayOf(day) === weekday))
    .slice(0, 2);
  return [inDays(0), inDays(1), ...two].sort();
}

/** Where it stands now: the day it is due, for a late one when it was due, for a rhythm its next day. */
export function placeOf(schedule: Saved, now: Date): { day: string | null; late: boolean } {
  const alone = { id: '', title: '', tag: 'General', completed: false, subReminders: [], schedule };
  const [{ day, late }] = inOneList(groupByDay([alone], now));
  return { day, late };
}

/** Has this time of day passed already? The minute that is running counts as over. */
function isOver(time: string | null | undefined, now: Date): boolean {
  const minutes = parseTimeMinutes(time);
  return minutes !== null && minutes <= now.getHours() * 60 + now.getMinutes();
}

/**
 * The weekdays of a weekly rhythm after one of its turns went to another day. That turn gets the new
 * weekday and the others stay: "every Mon, Wed" with its Monday put on a Thursday is "every Wed, Thu".
 */
function weekdaysAlong(schedule: ReminderSchedule, day: string, now: Date): number[] {
  const chosen = Array.isArray(schedule.weeklyDays) ? schedule.weeklyDays : [];
  const pressed = weekdayOf(day);
  if (chosen.includes(pressed)) return chosen;
  const from = placeOf(schedule, now).day;
  const others = chosen.filter((weekday) => from === null || weekday !== weekdayOf(from));
  return [...others, pressed].sort((a, b) => a - b);
}

/**
 * The same time and rhythm on another day. The day that was pressed is the day it stands on, so a
 * rhythm goes along with it: monthly on the 5th becomes monthly on the 12th. One that can never fall
 * on that day begins on its first day after it, such as "weekdays" that were put on a Saturday.
 *
 * A time of today that is over is dropped, or it would be late again at once. A rhythm keeps its
 * time, because all the turns after today need it.
 */
export function withDay(schedule: Saved, day: string, now: Date): ReminderSchedule {
  const before = toChange(schedule);
  const next: ReminderSchedule = { ...before, date: day };
  if (!repeats(next)) {
    if (day === toIsoDate(now) && isOver(next.time, now)) next.time = null;
    return next;
  }
  if (next.repeat === 'weekly') next.weeklyDays = weekdaysAlong(before, day, now);
  const start = parseIsoDate(day);
  const first = occursOnDate(next, start) ? start : nextOccurrenceAfter(next, start);
  if (first) next.date = toIsoDate(first);
  return next;
}

/**
 * Which of the quick days are worth offering for this one. Not the day it stands on already, unless
 * it is late there: then "Today" says "some time today". And only a day it would really stand on.
 * "Today" is left out for a rhythm whose time is over, because it could only be late there.
 */
export function daysToOffer(schedule: Saved, now: Date): string[] {
  const { day: itsDay, late } = placeOf(schedule, now);
  const today = toIsoDate(now);
  return quickDays(now).filter((day) => {
    if (day === itsDay && (!late || repeats(schedule))) return false;
    if (day === today && repeats(schedule) && isOver(schedule?.time, now)) return false;
    return withDay(schedule, day, now).date === day;
  });
}
