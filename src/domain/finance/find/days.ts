import type { Day } from '../types';

/** Days as numbers, so they can be counted: 0 is the first of January 1970. No clock and no time zone is needed. */
const DAY = 86_400_000;

export const numberOf = (day: Day): number => Math.round(Date.UTC(+day.slice(0, 4), +day.slice(5, 7) - 1, +day.slice(8, 10)) / DAY);
export const dayOf = (number: number): Day => new Date(number * DAY).toISOString().slice(0, 10);

/** '2026-12' */
export const monthOf = (day: Day): string => day.slice(0, 7);

/** The month that lies so many months later, or earlier when the number is below zero. */
export function monthPlus(month: string, more: number): string {
  const all = +month.slice(0, 4) * 12 + +month.slice(5, 7) - 1 + more;
  return `${String(Math.floor(all / 12)).padStart(4, '0')}-${String((((all % 12) + 12) % 12) + 1).padStart(2, '0')}`;
}

/** How many days the month has. */
export const daysIn = (month: string): number => new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();

/** The same day in another month. The 31st becomes the 30th where there is none. */
export function onDay(month: string, day: number): number {
  return numberOf(`${month}-${String(Math.min(day, daysIn(month))).padStart(2, '0')}`);
}
