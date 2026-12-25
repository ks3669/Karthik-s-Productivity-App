import { QUICK_TIMES, isOver, placeOf, repeats } from './choosing';
import { comesAlmostDaily, lightWords, loadOfDays } from './dayLoad';
import { isOpenReminder } from './dayPlan';
import { addDays, occursOnDate, scheduleOf, startOfDay } from './occurrence';
import { parseTimeMinutes } from './overdue';
import { parseIsoDate, toIsoDate } from './schedule';
import type { ReminderItem, ReminderSchedule } from './types';

/**
 * What the app may say by itself while somebody chooses a day or a time. It is plain counting on the
 * device, and it says what is there: "only 1 thing", "nothing else at 1 PM". It never says that there
 * is time, because it cannot see appointments or how long something takes. In doubt it says nothing.
 */

/** Four weeks tell what is usual. With less than one week of them it is too early to say. */
const DAYS_BACK = 28;
const DAYS_TO_KNOW = 7;
/** As long as nothing is known, a day with one thing or none is a light one for everybody. */
const USUAL_FOR_ALL = 2;
/** Today and the six days after it. What is further away is not near. */
const NEAR_DAYS = 7;
/** From this hour on today is left alone. */
const EVENING = 17;
/** So many minutes before and after a time nothing else may be there. */
const AROUND = 60;

const listOf = (reminders: unknown): unknown[] => (Array.isArray(reminders) ? reminders : []);

/**
 * How many things somebody finishes on at least every second day. Days without any count as well, so
 * it is rather too low than too high. Null when that is not known.
 */
export function usualPerDay(reminders: unknown, now: Date): number | null {
  const finished = new Map<string, number>();
  for (const one of listOf(reminders) as Array<ReminderItem | null>) {
    if (typeof one?.completedAt !== 'number' || comesAlmostDaily(one.schedule)) continue;
    const day = toIsoDate(new Date(one.completedAt));
    finished.set(day, (finished.get(day) ?? 0) + 1);
  }
  const counts: number[] = [];
  for (let back = DAYS_BACK; back > 0; back -= 1) {
    const count = finished.get(toIsoDate(addDays(startOfDay(now), -back))) ?? 0;
    // Before the first one there may have been no app yet.
    if (count > 0 || counts.length > 0) counts.push(count);
  }
  if (counts.length < DAYS_TO_KNOW) return null;
  counts.sort((a, b) => b - a);
  return counts[Math.ceil(counts.length / 2) - 1] || null;
}

/** Only what has no day yet, or is late, gets a hint. One that comes again and again has its days. */
export function asksForDay(reminders: unknown, id: string | undefined, now: Date): boolean {
  const one = listOf(reminders).find((other) => isOpenReminder(other) && other.id === id) as ReminderItem | undefined;
  if (!one || repeats(one.schedule)) return false;
  const { day, late } = placeOf(one.schedule, now);
  return day === null || late;
}

export interface LightDay {
  day: string;
  /** "nothing yet", "only 1 thing" */
  words: string;
  /** How the app knows. */
  why: string;
}

/**
 * The nearest day with less on it than usual, for a reminder that asks for a day. It is not the
 * emptiest one, because later must never look better than soon. When all near days are alike there is
 * nothing to tell.
 */
export function lightDay(reminders: unknown, id: string | undefined, now: Date): LightDay | null {
  if (!asksForDay(reminders, id, now)) return null;
  const days = Array.from({ length: NEAR_DAYS }, (_, index) => toIsoDate(addDays(startOfDay(now), index)));
  const load = [...loadOfDays(reminders, days, now, id)];
  if (new Set(load.map(([, { special }]) => special)).size === 1) return null;

  const usual = usualPerDay(reminders, now);
  const ahead = now.getHours() < EVENING ? load : load.slice(1);
  const light = ahead.find(([, { special }]) => special < (usual ?? USUAL_FOR_ALL));
  if (!light) return null;
  const [day, there] = light;
  const without = there.special > 0 && there.all > there.special ? ', without the daily ones' : '';
  const about = usual ? ` You usually finish about ${usual} in a day.` : '';
  return { day, words: lightWords(there), why: `Counted from your reminders${without}.${about}` };
}

/**
 * The first of the quick times with nothing within an hour of it, for a day that is chosen and has no
 * time yet. When all of them are free there is nothing to tell, and when none is there is nothing to
 * offer.
 */
export function freeTime(
  reminders: unknown,
  schedule: ReminderSchedule | null | undefined,
  now: Date,
  exceptId?: string
): string | null {
  const { day, late } = placeOf(schedule, now);
  if (day === null || late || repeats(schedule) || parseTimeMinutes(schedule?.time) !== null) return null;

  const taken = listOf(reminders).flatMap((other) => {
    if (!isOpenReminder(other) || other.id === exceptId) return [];
    const minutes = parseTimeMinutes(other.schedule?.time);
    return minutes !== null && occursOnDate(scheduleOf(other), parseIsoDate(day)) ? [minutes] : [];
  });
  const ahead = QUICK_TIMES.filter((time) => day !== toIsoDate(now) || !isOver(time, now));
  const free = ahead.filter((time) =>
    taken.every((minutes) => Math.abs(minutes - (parseTimeMinutes(time) ?? 0)) > AROUND)
  );
  return free.length < ahead.length ? (free[0] ?? null) : null;
}
