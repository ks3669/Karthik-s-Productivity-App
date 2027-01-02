import type { Category, Cents, Day, Rhythm, Series, Transaction } from '../types';
import { beginnings, chargesOf, isSamePrice, moneyBack, stillPaid, type Beginnings } from './charges';
import { dayOf, numberOf } from './days';
import { keyOf } from './merchant';
import { everyPrice } from './prices';
import { STEPS, away } from './rhythm';
import { lastDays } from './series';

/** A charge that comes back and was not there before. */
export interface NewCharge {
  /** `key` of its series. */
  key: string;
  rhythm: Rhythm;
  /** Above zero. */
  amount: Cents;
  /** True when the amount is not the same every time. */
  varies: boolean;
  /** The first day it took this amount. */
  since: Day;
  /** How often it has come. */
  times: number;
  last: Day;
  /** Its lines, oldest first. */
  rowIds: string[];
}

/** So many days after its first payment a charge is still new. What comes every three months has come twice by then. */
const NEW = 100;

/**
 * Two payments are only a series where nearly everything comes back. Two gifts of the same amount are mostly two gifts, and three
 * visits anywhere else can be chance.
 */
const isLikely = (category: Category | undefined, count: number): boolean => count === 2 && category !== 'Charity & Gifts';

/** The lines since the charge has its price of today. The first month can be cheaper, because it was only a part of one. */
function samePrice(lines: readonly Transaction[]): Transaction[] {
  const price = -lines[lines.length - 1]!.amount;
  let start = lines.length - 1;
  while (start > 0 && isSamePrice(-lines[start - 1]!.amount, price)) start--;
  return lines.slice(start);
}

/** So many days at most the last payment under the old name lies beside the plan. */
const BESIDE = 3;

/**
 * Companies change their names, and then the same charge goes on under the new one. So nothing is new when another charge of the same
 * amount stood in the same account where the payment before would be, and never came again. If the statements show that it
 * was there only once, it was something else.
 */
function isRenamed(first: Transaction, rhythm: Rhythm, everywhere: readonly Transaction[], { reaches }: Beginnings): boolean {
  const step = STEPS.find(one => one.rhythm === rhythm)!;
  const planned = away(numberOf(first.date), step, -1);
  const beside = Math.min(BESIDE, step.slack);
  const [from, to] = [dayOf(planned - beside), dayOf(planned + beside)];
  const key = keyOf(first);
  const others = new Map<string, Transaction[]>();
  for (const row of everywhere) {
    if (row.amount >= 0 || row.accountId !== first.accountId || !isSamePrice(-row.amount, -first.amount)) continue;
    const other = keyOf(row);
    if (other === key) continue;
    const lines = others.get(other);
    if (lines) lines.push(row);
    else others.set(other, [row]);
  }
  return [...others.values()].some(lines => {
    const last = lines.reduce((one, other) => (other.date > one.date ? other : one));
    return last.date >= from && last.date <= to && (lines.length > 1 || !reaches(last, rhythm));
  });
}

/**
 * Charges that began not long ago, the newest first. Only when the statements show that there was nothing before: a statement that begins
 * late makes every charge look new. `series` is what `findSeries` gives for the same lines, and `everywhere` are the lines of
 * all accounts. A charge with a new price is told by `findPrices`. Leaves out what the person marked as fine.
 */
export function findNewCharges(rows: readonly Transaction[], series: readonly Series[], today: Day, everywhere = rows): NewCharge[] {
  const charges = chargesOf(rows, series);
  if (!charges.length) return [];
  const told = new Set(everyPrice(rows, series, today, everywhere).map(({ key }) => key));
  const [beginning, back, known] = [beginnings(everywhere), moneyBack(rows), lastDays(rows)];
  return charges.flatMap(({ series: { key, rhythm, varies, sure, amount, category }, lines }): NewCharge[] => {
    const [first, last] = [lines[0]!, lines[lines.length - 1]!];
    const now = Math.min(numberOf(today), numberOf(known.get(last.accountId) ?? today));
    if (told.has(key) || !(sure || isLikely(category, lines.length)) || now - numberOf(first.date) > NEW) return [];
    if (lines.some(({ fine }) => fine?.includes('new')) || !beginning.begins(first, rhythm)) return [];
    const same = varies ? lines : samePrice(lines);
    if (same.length < 2 || stillPaid(same, back.get(keyOf(last))).length < 2 || isRenamed(same[0]!, rhythm, everywhere, beginning)) return [];
    return [{ key, rhythm, amount: -amount, varies, since: same[0]!.date, times: same.length, last: last.date, rowIds: lines.map(({ id }) => id) }];
  }).sort((a, b) => (a.since < b.since ? 1 : a.since > b.since ? -1 : b.amount - a.amount));
}
