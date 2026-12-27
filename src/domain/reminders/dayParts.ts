import type { ListedReminder } from './listGroups';
import { toIsoDate } from './schedule';

export type DayPartId = 'morning' | 'afternoon' | 'evening' | 'night';

/** A part of today and what stands in it, by the clock. */
export interface DayPart {
  id: DayPartId;
  name: string;
  items: ListedReminder[];
  /** True while this part of the day has not begun. */
  ahead: boolean;
}

export interface PartedDay {
  /** All four parts in their order, also the empty ones. */
  parts: DayPart[];
  /** What has no time, and what is left over from an earlier day. It fits any time today. */
  anyTime: ListedReminder[];
}

/** `usual` is the time a part is given when nothing better is known. All in minutes after midnight. */
const PARTS: ReadonlyArray<{ id: DayPartId; name: string; usual: number; ends: number }> = [
  { id: 'morning', name: 'This morning', usual: 9 * 60, ends: 12 * 60 },
  { id: 'afternoon', name: 'This afternoon', usual: 13 * 60, ends: 17 * 60 },
  { id: 'evening', name: 'This evening', usual: 18 * 60, ends: 21 * 60 },
  { id: 'night', name: 'Tonight', usual: 21 * 60, ends: 24 * 60 }
];

const minutesOf = (now: Date) => now.getHours() * 60 + now.getMinutes();
const partAt = (minutes: number) => PARTS.findIndex((part) => minutes < part.ends);

/** The part of a day this time belongs to. */
export const partOf = (minutes: number): DayPartId => PARTS[partAt(minutes)]!.id;

/** Today from morning to night, made from the "Today" group of the list. */
export function partsOfToday(today: readonly ListedReminder[], now: Date): PartedDay {
  const todayIso = toIsoDate(now);
  const here = partAt(minutesOf(now));
  const hasItsHour = (item: ListedReminder) => item.minutes !== null && item.day === todayIso;
  return {
    parts: PARTS.map(({ id, name }, index) => ({
      id,
      name,
      // Here the clock decides, also when somebody gave "Today" an order of their own.
      items: today
        .filter((item) => hasItsHour(item) && partAt(item.minutes ?? 0) === index)
        .sort((a, b) => (a.minutes ?? 0) - (b.minutes ?? 0)),
      ahead: index > here
    })),
    anyTime: today.filter((item) => !hasItsHour(item))
  };
}

/**
 * Today with what can be done now in one group, in the order somebody gave it: what is late, what belongs to
 * this part of the day and what has no time. The parts still to come stand behind it, by the clock.
 */
export function nowAndAhead(today: readonly ListedReminder[], now: Date): { id: DayPartId; name: string; here: ListedReminder[]; ahead: DayPart[] } {
  const { parts } = partsOfToday(today, now);
  const ahead = parts.filter((part) => part.ahead);
  const waiting = new Set(ahead.flatMap(({ items }) => items));
  // The last part of today that has begun is the one it is now.
  const { id, name } = parts[parts.length - ahead.length - 1]!;
  return { id, name, here: today.filter((item) => !waiting.has(item)), ahead };
}

/**
 * The time a reminder gets when somebody puts it into a part of today, as "HH:MM": the usual one
 * of that part, or the next half hour when that has passed. Null when no half hour is left.
 */
export function timeInPart(id: DayPartId, now: Date): string | null {
  const part = PARTS.find((one) => one.id === id);
  if (!part) return null;
  const minutes = minutesOf(now);
  const time = part.usual > minutes ? part.usual : (Math.floor(minutes / 30) + 1) * 30;
  if (time >= part.ends) return null;
  return `${String(Math.floor(time / 60)).padStart(2, '0')}:${String(time % 60).padStart(2, '0')}`;
}
