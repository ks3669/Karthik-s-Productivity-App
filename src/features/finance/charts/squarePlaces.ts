import { dayOf, numberOf } from '../../../domain/finance/find/days';
import type { Day } from '../../../domain/finance/types';

/** Where the square of a day stands. Weeks begin on Monday, as in the chart 'In and out'. */
export interface SquarePlace {
  day: Day;
  /** 0 is Monday. */
  weekday: number;
  /** 0 is the week of the first day. */
  week: number;
}

/** 0 is Monday. The first of January 1970 was a Thursday. */
const weekdayOf = (number: number) => (((number + 3) % 7) + 7) % 7;

/** Every day from the first to the last one, with its place. */
export function squarePlaces(from: Day, to: Day): SquarePlace[] {
  const first = numberOf(from);
  const lead = weekdayOf(first);
  return Array.from({ length: Math.max(0, numberOf(to) - first + 1) }, (_, index) => ({
    day: dayOf(first + index),
    weekday: weekdayOf(first + index),
    week: Math.floor((lead + index) / 7)
  }));
}

/** How far each key goes: in a sheet a week is one row, side by side it is one column. */
export function farOf(key: string, isSheet: boolean): number | undefined {
  const [along, across] = isSheet ? [7, 1] : [1, 7];
  return { ArrowUp: -along, ArrowDown: along, ArrowLeft: -across, ArrowRight: across, Home: -Infinity, End: Infinity }[key];
}
