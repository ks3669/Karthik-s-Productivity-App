import type { Cents, FixedCost, Series, Slice, ThisMonth, Transaction } from '../types';
import { monthOf } from './days';
import { slicesOf, sumOf } from './sums';

/** Numbers about months, ready to draw. What the charts show for a longer time is in `period.ts`. */

const inMonth = (rows: readonly Transaction[], month: string): Transaction[] => rows.filter(row => monthOf(row.date) === month);

/** The months that have a line, newest first. */
export function monthsOf(rows: readonly Transaction[]): string[] {
  return [...new Set(rows.map(row => monthOf(row.date)))].sort().reverse();
}

/**
 * Money in, money out, and what is left of it. `left` is below zero when more went out than came in. The page asks `stretchSum`. This
 * one and `whereItWent` stay as a second count for the tests, which prove with them that a month has the same numbers in both.
 */
export function thisMonth(rows: readonly Transaction[], month: string): ThisMonth {
  const sum = sumOf(inMonth(rows, month));
  return { month, in: sum.in, out: sum.out, left: sum.in - sum.out };
}

/** Spending of one month by category, biggest first, at most `most` of them and then 'Everything else'. */
export const whereItWent = (rows: readonly Transaction[], month: string, most = 7): Slice[] =>
  slicesOf(sumOf(inMonth(rows, month)), most);

/**
 * The charges of one month that come back, in the order of their day, with their sum. `series` comes from `findSeries`,
 * or for an earlier month from `everySeries`, which also has the ones that are over.
 */
export function whatComesBack(series: ReadonlyArray<Series & { stopped?: boolean }>, rows: readonly Transaction[], month: string): { costs: FixedCost[]; total: Cents } {
  const byId = new Map(inMonth(rows, month).map(row => [row.id, row]));
  const costs: FixedCost[] = [];
  for (const { key, name, varies, amount, rowIds, next, stopped } of series) {
    if (amount >= 0) continue;
    const paid = rowIds.flatMap(id => byId.get(id) ?? []);
    const last = paid[paid.length - 1];
    if (last) costs.push({ key, name, amount: -paid.reduce((sum, row) => sum + row.amount, 0), day: last.date, taken: true, varies });
    else if (!stopped && monthOf(next) === month) costs.push({ key, name, amount: -amount, day: next, taken: false, varies });
  }
  costs.sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : b.amount - a.amount));
  return { costs, total: costs.reduce((sum, cost) => sum + cost.amount, 0) };
}
