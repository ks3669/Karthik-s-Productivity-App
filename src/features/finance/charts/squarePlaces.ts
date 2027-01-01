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

/** The names of the weekdays stand in front of the weeks and take so many pixels. */
const NAMES = 30;
/** A square with fewer pixels would only be a dot. */
const LEAST = 10;

/**
 * The weeks of a longer time side by side. Where they have no room in one row, as a year on a phone, half a year stands below
 * the other, and on the smallest phones a third. So all of the time can be seen at once.
 */
export function bandsOf(months: readonly string[], to: Day, width: number): { bands: SquarePlace[][]; weeks: number; isSmall: boolean } {
  const inBands = (many: number) => {
    const bands = Array.from({ length: months.length / many }, (_, index) => {
      const next = months[(index + 1) * many];
      return squarePlaces(`${months[index * many]}-01`, next ? dayOf(numberOf(`${next}-01`) - 1) : to);
    });
    const weeks = Math.max(...bands.map((band) => (band.at(-1)?.week ?? 0) + 1));
    return { bands, weeks, size: (width - NAMES) / weeks };
  };
  const all = [12, 6, 4, 3].filter((many) => months.length % many === 0).map(inBands);
  const { size, ...fits } = all.find((one) => one.size >= LEAST) ?? all.at(-1) ?? inBands(months.length);
  return { ...fits, isSmall: size < 18 };
}

/** How many days each key goes: in a sheet a week is one row, side by side it is one column. */
export function farOf(key: string, isSheet: boolean): number | undefined {
  const [along, across] = isSheet ? [7, 1] : [1, 7];
  return { ArrowUp: -along, ArrowDown: along, ArrowLeft: -across, ArrowRight: across, Home: -Infinity, End: Infinity }[key];
}
