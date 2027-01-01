import type { Category, Cents, Day, DayTotal, FixedCost, MonthSum, Series, Slice, ThisMonth, Transaction } from '../types';
import { daysIn, monthOf, monthPlus } from './days';
import { Purse, monthSums, sumOf } from './sums';

/** The numbers behind the five charts, ready to draw. A chart only draws them and never counts anything itself. */

const inMonth = (rows: readonly Transaction[], month: string): Transaction[] => rows.filter(row => monthOf(row.date) === month);

/** The months that have a line, newest first. */
export function monthsOf(rows: readonly Transaction[]): string[] {
  return [...new Set(rows.map(row => monthOf(row.date)))].sort().reverse();
}

/** 1. Money in, money out, and what is left of it. `left` is below zero when more went out than came in. */
export function thisMonth(rows: readonly Transaction[], month: string): ThisMonth {
  const sum = sumOf(month, inMonth(rows, month));
  return { month, in: sum.in, out: sum.out, left: sum.in - sum.out };
}

/** Only money to people is left in Transfer, see `sums.ts`. */
const LABELS: Partial<Record<Category, string>> = { Unclear: 'No category', Transfer: 'To people' };

/** 2. Spending of one month by category, biggest first, at most `most` of them and then 'Everything else'. */
export function whereItWent(rows: readonly Transaction[], month: string, most = 7): Slice[] {
  const { byCategory, out } = sumOf(month, inMonth(rows, month));
  const all = (Object.entries(byCategory) as Array<[Category, Cents]>).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const slices = all.slice(0, most).map(([category, amount]): Slice => ({
    label: LABELS[category] ?? category, ...(category === 'Unclear' ? {} : { category }), amount, share: amount / out
  }));
  const rest = all.slice(most).reduce((sum, [, cents]) => sum + cents, 0);
  return rest ? [...slices, { label: 'Everything else', amount: rest, share: rest / out }] : slices;
}

/** 3. In and out for the `months` months that end with `upTo`, oldest first. A month without a line is there with zeros. */
export function monthByMonth(rows: readonly Transaction[], upTo: string, months = 12): MonthSum[] {
  const wanted = Array.from({ length: months }, (_, index) => monthPlus(upTo, index + 1 - months));
  const sums = new Map(monthSums(rows.filter(row => row.date >= (wanted[0] ?? '') && monthOf(row.date) <= upTo)).map(sum => [sum.month, sum]));
  return wanted.map(month => sums.get(month) ?? { month, in: 0, out: 0, byCategory: {} });
}

/**
 * 4. The charges of one month that come back, in the order of their day, with their sum. `series` comes from `findSeries`,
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

/** The running sum for the first days of a month. On its last day it is the same number as `out` of the month. */
function running(rows: readonly Transaction[], month: string, days: number): Cents[] {
  const byDay = new Map<number, Transaction[]>();
  for (const row of inMonth(rows, month)) {
    const day = +row.date.slice(8, 10);
    const list = byDay.get(day);
    if (list) list.push(row);
    else byDay.set(day, [row]);
  }
  const purse = new Purse();
  return Array.from({ length: days }, (_, index) => {
    byDay.get(index + 1)?.forEach(row => purse.add(row));
    return purse.out;
  });
}

/**
 * 5. The running total of spending for each day of one month, next to the month before. In the month that is still going
 * on, the line ends with today. A month before without any line gives nothing, so no flat line at zero is drawn.
 */
export function dayByDay(rows: readonly Transaction[], month: string, today: Day): DayTotal[] {
  const earlier = monthPlus(month, -1);
  const until = monthOf(today) === month ? +today.slice(8, 10) : month > monthOf(today) ? 0 : daysIn(month);
  const now = running(rows, month, until);
  const before = rows.some(row => monthOf(row.date) === earlier) ? running(rows, earlier, daysIn(earlier)) : [];
  return Array.from({ length: daysIn(month) }, (_, index) => {
    const [total, then] = [now[index], before[index]];
    return { day: index + 1, ...(total === undefined ? {} : { total }), ...(then === undefined ? {} : { before: then }) };
  });
}
