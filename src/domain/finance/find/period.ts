import type { Day, DaySquare, Flow, Follow, Part, Period, RunningDay, Step, Stretch, StretchSum, Transaction } from '../types';
import { daysIn, monthPlus } from './days';

/**
 * The numbers for the time the page shows: one month, or the 3, 6 or 12 months that end with it. A chart only draws
 * them and never counts anything itself. What a chart leads to must add up to what it showed.
 *
 * Stand-ins with the agreed names: they give the right shape and nothing in it yet.
 */

const MONTHS: Record<Period, number> = { month: 1, '3m': 3, '6m': 6, year: 12 };

const span = (last: string, count: number) => {
  const months = Array.from({ length: count }, (_, index) => monthPlus(last, index - count + 1));
  return { months, from: `${months[0]}-01`, to: `${last}-${String(daysIn(last)).padStart(2, '0')}` };
};

/** The stretch that ends with `month`, and the same number of months right before it. */
export function stretchOf(month: string, period: Period): Stretch {
  const count = MONTHS[period];
  return { period, ...span(month, count), before: span(monthPlus(month, -count), count) };
}

/** Money in, money out and what is left, for the stretch and for the time before it. */
export function stretchSum(_rows: readonly Transaction[], _stretch: Stretch): StretchSum {
  return { in: 0, out: 0, left: 0 };
}

/** Spending by category, biggest first, at most `most` of them and then 'Everything else', each with its companies. */
export function partsOf(_rows: readonly Transaction[], _stretch: Stretch, _most = 7): Part[] {
  return [];
}

/** In and out step by step, oldest first: weeks for a month and for 3 months, months for 6 months and a year. */
export function stepsOf(_rows: readonly Transaction[], _stretch: Stretch): Step[] {
  return [];
}

/** The running sum of what the line follows, for every day of the stretch. */
export function runningOf(_rows: readonly Transaction[], _stretch: Stretch, _follow: Follow, _today: Day): RunningDay[] {
  return [];
}

/** Where the money came from and where it went: at most `most` uses and then 'Everything else'. */
export function flowOf(_rows: readonly Transaction[], _stretch: Stretch, _most = 7): Flow {
  return { total: 0, sources: [], uses: [] };
}

/** Every day of the stretch up to today, with what went out on it. */
export function daysOf(_rows: readonly Transaction[], _stretch: Stretch, _today: Day): DaySquare[] {
  return [];
}
