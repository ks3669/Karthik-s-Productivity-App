import { WEEKDAY_NAMES } from './calendarPages';
import { placeOf, repeats, weekdaysOf, withDay } from './choosing';
import { groupByDay, inOneList, type ListedReminder } from './listGroups';
import { addDays, occursOnDate, scheduleOf } from './occurrence';
import { dayKey } from './ownOrder';
import type { PutDown, Refused } from './putDown';
import { parseIsoDate, toIsoDate } from './schedule';
import type { ReminderSchedule } from './types';

/*
 * Taking a reminder from one day of the calendar and putting it on another one. In the list something that
 * repeats stands only once, on its next day. The calendar shows its later turns as well, and any of them can
 * be taken. The whole rhythm goes along with it, so no turn gets lost and none comes twice on one day.
 */

/** How long it takes until a rhythm comes again. A week is seven days, and a year is twelve months. */
type Round = { days: number } | { months: number };

function roundOf({ repeat, customEvery, customUnit }: ReminderSchedule): Round {
  const every = repeat === 'custom' ? Math.max(1, customEvery || 1) : 1;
  const unit = repeat === 'custom' ? customUnit || 'days' : repeat;
  if (unit === 'monthly' || unit === 'months') return { months: every };
  if (unit === 'yearly' || unit === 'years') return { months: every * 12 };
  return { days: unit === 'weekly' || unit === 'weeks' ? every * 7 : every };
}

/** The day that comes so many rounds after `day`. A month that is too short has its last day instead. */
function roundsAfter(day: Date, count: number, round: Round): Date {
  if ('days' in round) return addDays(day, count * round.days);
  const month = new Date(day.getFullYear(), day.getMonth() + count * round.months, 1);
  const lastDay = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return new Date(month.getFullYear(), month.getMonth(), Math.min(day.getDate(), lastDay));
}

const DAY_MS = 24 * 60 * 60 * 1000;
/** Rounded, because the day of a clock change has 23 or 25 hours. */
const daysBetween = (from: Date, to: Date) => Math.round((to.getTime() - from.getTime()) / DAY_MS);

/**
 * Where a rhythm begins once its turn of `from` is on `to`, when `next` is the turn that comes next. If that
 * is the one that was taken, it begins on `to`. Otherwise those before it go along to the nearest day of the
 * new rhythm, and never to an earlier day when the taken one went to a later day.
 */
function beginningOf(next: Date, from: Date, to: Date, round: Round): Date {
  if (next >= from) return to;
  const before = (count: number) => roundsAfter(to, -count, round);
  let count = 0;
  while (before(count + 1) >= next) count += 1;
  const later = before(count);
  if (to > from || later <= next) return later;
  const earlier = before(count + 1);
  return daysBetween(earlier, next) < daysBetween(next, later) ? earlier : later;
}

/**
 * The same rhythm after its turn of `from` went to `to`. When the rent of tomorrow goes along to a day that is
 * over already, it is late and not gone, or nobody would pay it.
 */
function moveRhythm(schedule: ReminderSchedule, from: Date, to: Date, now: Date): ReminderSchedule {
  const { monthDay: _, ...same } = schedule;
  const round = roundOf(schedule);
  const place = placeOf(schedule, now).day;
  const next = place !== null && place < toIsoDate(from) ? parseIsoDate(place) : from;

  if (schedule.repeat === 'weekly') {
    // Only this weekday moves. A turn of another one can come before it, and then it begins with that one.
    const turns = [0, 1, 2, 3, 4, 5, 6].map((count) => addDays(next, count)).filter((day) => occursOnDate(schedule, day));
    const isIts = (day: Date) => day.getDay() === from.getDay();
    const start = beginningOf(turns.find(isIts) ?? from, from, to, round);
    const other = turns.find((day) => !isIts(day));
    const weeklyDays = weekdaysOf(schedule).map((weekday) => (weekday === from.getDay() ? to.getDay() : weekday));
    return {
      ...same,
      date: toIsoDate(other && other < start ? other : start),
      weeklyDays: weeklyDays.sort((a, b) => a - b)
    };
  }

  const start = beginningOf(next, from, to, round);
  if (start.getDate() === to.getDate() || 'days' in round) return { ...same, date: toIsoDate(start) };
  // February 29 only comes in leap years. Another day of a month is kept for the next month that has it.
  if (round.months % 12 === 0) return { ...same, date: toIsoDate(to) };
  return { ...same, date: toIsoDate(start), monthDay: { day: to.getDate(), date: toIsoDate(start) } };
}

/** Why a turn cannot go to this day: another one is there anyway. */
function whyNot(schedule: ReminderSchedule, from: Date, to: Date): string | null {
  const { repeat } = schedule;
  const round = roundOf(schedule);
  if (repeat === 'weekdays') return 'It comes on weekdays anyway';
  if (repeat !== 'weekly' && 'days' in round && round.days <= 1) return 'It comes every day anyway';
  const isThere = occursOnDate(schedule, to);
  if (repeat !== 'weekly') return isThere ? 'It comes on that day anyway' : null;
  // One that begins later can also begin some weeks earlier, on the same weekday.
  const weekday = to.getDay();
  const isTaken = weekday === from.getDay() ? isThere : weekdaysOf(schedule).includes(weekday);
  return isTaken ? `It comes on ${WEEKDAY_NAMES[weekday]}s anyway` : null;
}

/**
 * What becomes of a reminder that somebody takes from its day in the calendar and puts on the day `to`
 * (YYYY-MM-DD), or on "Any day" (null). It keeps its time and how often it comes. It changes nothing.
 */
export function putOnDay(
  { reminder, day: from }: Pick<ListedReminder, 'reminder' | 'day'>,
  to: string | null,
  now: Date
): PutDown | Refused {
  const schedule = scheduleOf(reminder);
  const today = toIsoDate(now);
  const becomes = (change: PutDown['change']): PutDown => {
    const [is] = inOneList(groupByDay([{ ...reminder, ...change }], now));
    // A place among the others can only be given where it really stands, and where the clock has nothing to say.
    const isFree = is?.day === to && (to === null || (to >= today && is.minutes === null));
    return { change, key: isFree ? dayKey(is) : null, words: '' };
  };

  if (to === from) return becomes({});
  if (to === null) return becomes({ schedule: null });
  if (to < today) return { refuses: 'That day is over, so it stays where it was' };
  if (!schedule || from === null || !repeats(schedule)) return becomes({ schedule: withDay(schedule, to, now) });
  const refuses = whyNot(schedule, parseIsoDate(from), parseIsoDate(to));
  return refuses ? { refuses } : becomes({ schedule: moveRhythm(schedule, parseIsoDate(from), parseIsoDate(to), now) });
}
