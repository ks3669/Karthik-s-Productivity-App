import { groupByDay, inOneList } from './listGroups';
import { addDays, computeNextOccurrence, nextOccurrenceAfter, occursOnDate, startOfDay } from './occurrence';
import { parseTimeMinutes } from './overdue';
import { createEmptySchedule, parseIsoDate, toIsoDate } from './schedule';
import type { CustomRepeatUnit, ReminderSchedule, RepeatFrequency } from './types';

/**
 * What somebody means who presses a day, a time or a rhythm: which days are worth offering as words,
 * and what becomes of everything else that was chosen before. Days are YYYY-MM-DD, as they are saved.
 */

type Saved = ReminderSchedule | null | undefined;

const MONDAY = 1;
const FRIDAY = 5;
const SATURDAY = 6;

/** The times that can be said in one word. */
export const QUICK_TIMES = ['09:00', '13:00', '18:00', '21:00'];

const weekdayOf = (day: string) => parseIsoDate(day).getDay();
export const repeats = (schedule: Saved) => Boolean(schedule?.repeat && schedule.repeat !== 'none');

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
  const { day, late } = inOneList(groupByDay([alone], now))[0] ?? { day: null, late: false };
  return { day, late };
}

/** Has this time of day passed already? The minute that is running counts as over. */
export function isOver(time: string | null | undefined, now: Date): boolean {
  const minutes = parseTimeMinutes(time);
  return minutes !== null && minutes <= now.getHours() * 60 + now.getMinutes();
}

/** The weekdays a weekly rhythm comes on. Where none was chosen it is the one of its first day. */
export function weekdaysOf(schedule: Saved): number[] {
  const saved: unknown = schedule?.weeklyDays;
  const chosen = [0, 1, 2, 3, 4, 5, 6].filter((weekday) => Array.isArray(saved) && saved.includes(weekday));
  return chosen.length === 0 && schedule?.date ? [weekdayOf(schedule.date)] : chosen;
}

/** The same rhythm, beginning on a day it really comes on: "every Monday" cannot begin on a Friday. */
export function onItsFirstDay(schedule: ReminderSchedule): ReminderSchedule {
  if (!schedule.date) return schedule;
  const start = parseIsoDate(schedule.date);
  const first = occursOnDate(schedule, start) ? start : nextOccurrenceAfter(schedule, start);
  return first ? { ...schedule, date: toIsoDate(first) } : schedule;
}

/** The same rhythm without its turn of today, because the time for it is over already. */
const withoutToday = (schedule: ReminderSchedule, now: Date) =>
  computeNextOccurrence(schedule, now, now.getTime()) ?? schedule;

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
  return onItsFirstDay(next);
}

/**
 * Another time, or none. Who chooses a time means the next one and never one that is over. So what
 * has no day, or is late, gets today or tomorrow, and a rhythm whose turn of today would be over goes
 * on with its next one.
 */
export function withTime(schedule: Saved, time: string | null, now: Date): ReminderSchedule {
  const next: ReminderSchedule = { ...toChange(schedule), time };
  if (time === null) return next;
  const today = toIsoDate(now);
  const { day } = placeOf(next, now);
  if (day !== null && repeats(next)) return day === today && isOver(time, now) ? withoutToday(next, now) : next;
  if (day === null || day < today || (day === today && isOver(time, now))) {
    next.date = isOver(time, now) ? toIsoDate(addDays(now, 1)) : today;
  }
  return next;
}

/**
 * Another rhythm, and it stays on the day it stands on. What had no day begins today, or with its
 * next turn when the time of today is over.
 *
 * A start that is over stays as it is saved, because it only says where the counting begins. But
 * "daily" since the 1st that becomes "monthly" must not be late since the 1st all of a sudden. Then it
 * begins anew on the day it stands on, and one meant for the 31st is still meant for the 31st.
 */
function withRhythm(before: ReminderSchedule, rhythm: Partial<ReminderSchedule>, now: Date): ReminderSchedule {
  const next: ReminderSchedule = { ...before, ...rhythm };
  const today = toIsoDate(now);
  const { day } = placeOf(before, now);
  if (day === null) {
    if (!repeats(next)) return next;
    const begun = onItsFirstDay({ ...next, date: today });
    return begun.date === today && isOver(begun.time, now) ? withoutToday(begun, now) : begun;
  }
  if (before.date) {
    const same = before.date < today ? next : onItsFirstDay(next);
    const its = placeOf(same, now).day;
    if (its !== null && its >= day) return same;
  }
  const there = before.date ? computeNextOccurrence(before, parseIsoDate(day)) : null;
  return onItsFirstDay({ ...(there ?? before), date: day, ...rhythm });
}

/** Once, or again and again. "Weekly" begins with the weekday it stands on, "custom" with every 2 days. */
export function withRepeat(schedule: Saved, repeat: RepeatFrequency, now: Date): ReminderSchedule {
  const before = toChange(schedule);
  if (before.repeat === repeat) return before;
  const rhythm: Partial<ReminderSchedule> = { repeat };
  if (repeat === 'weekly') {
    const weekday = weekdayOf(placeOf(before, now).day ?? toIsoDate(now));
    const chosen = weekdaysOf(before);
    rhythm.weeklyDays = chosen.includes(weekday) ? chosen : [weekday];
  }
  if (repeat === 'custom') {
    rhythm.customEvery = before.customEvery || 2;
    rhythm.customUnit = before.customUnit || 'days';
  }
  return withRhythm(before, rhythm, now);
}

/** One more weekday, or one less. The last one stays, because "weekly" has to come on some day. */
export function withWeekday(schedule: Saved, weekday: number, now: Date): ReminderSchedule {
  const before = toChange(schedule);
  const chosen = weekdaysOf(before);
  const others = chosen.filter((one) => one !== weekday);
  if (chosen.includes(weekday) && others.length === 0) return before;
  const weeklyDays = chosen.includes(weekday) ? others : [...chosen, weekday].sort((a, b) => a - b);
  return withRhythm(before, { weeklyDays }, now);
}

/** "Every 3 weeks": another number, another unit, or both. */
export function withInterval(
  schedule: Saved,
  interval: { customEvery?: number; customUnit?: CustomRepeatUnit },
  now: Date
): ReminderSchedule {
  return withRhythm(toChange(schedule), interval, now);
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
