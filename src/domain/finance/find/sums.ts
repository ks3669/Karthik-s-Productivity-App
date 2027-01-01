import type { Category, Cents, Day, MonthSum, Slice, Transaction } from '../types';
import { monthOf } from './days';
import { bankWords, keyOf, kindOfKey } from './merchant';

/**
 * How each kind of line counts:
 *  - Spending: every category except Income and Transfer. A line without a category is spending of the kind 'Unclear'.
 *  - Money back from a shop takes away from the spending of that category. It is no income.
 *  - Income: the category Income, and money that came in and that nobody could name.
 *  - Neither: money moved between own accounts, into an investment account or to the own credit card.
 *    The purchases on the card are already counted when they are made, so the payment of the card would count them twice.
 *  - Money to or from a person (Zelle, Venmo) and by wire really leaves or arrives, so it does count.
 *    Somebody who does not want that sets the category Transfer by hand.
 *  - Cash from a machine is spending on the day it is taken out, because nobody knows where it goes later.
 */
export type Counted = { as: 'in' } | { as: 'out'; category: Category } | { as: 'neither' };

/** Money that a card gets comes back from a shop: 'Point Of Sale Deposit', 'POS CREDIT'. */
const REFUND = /\b(?:REFUND|RETURN|CREDIT VOUCHER|REVERSAL|(?:POS|POINT OF SALE|DEBIT CARD) (?:DEPOSIT|CREDIT)|DEPOSIT DEBIT CARD)\b/i;
/** Money in with only this word is the payment on a card account. Money out with it could be for anybody, so it is spending. */
const ONLY_PAYMENT = /^\s*(?:ACH |ELECTRONIC |AUTOMATIC )?(?:E-?)?PAYMENT[\s\d#*-]*$/i;
const OWN = new Set(['BANK OWN TRANSFER', 'BANK CARD PAYMENT']);
/** Transfer lines that name no person but still are money for somebody else. */
const WALLETS = /^NOBODY (?:WIRE|ZELLE|VENMO|PAYPAL|CASH APP|APPLE CASH|GOOGLE PAY|WALLET)/;

function transferCounts(row: Transaction): boolean {
  if (row.categoryBy === 'you') return false;
  const key = keyOf(row);
  return kindOfKey(key) === 'person' || (WALLETS.test(key) && !/CASH ?OUT/i.test(row.description));
}

export function countedAs(row: Transaction): Counted {
  const { category, amount } = row;
  if (!amount) return { as: 'neither' };
  if (category === 'Transfer') {
    if (!transferCounts(row)) return { as: 'neither' };
    return amount > 0 ? { as: 'in' } : { as: 'out', category };
  }
  if (category === 'Income') return { as: 'in' };
  if (category && category !== 'Unclear') return { as: 'out', category };
  if (OWN.has(keyOf(row)) && !(amount < 0 && ONLY_PAYMENT.test(row.description))) return { as: 'neither' };
  return amount > 0 && !REFUND.test(bankWords(row)) ? { as: 'in' } : { as: 'out', category: 'Unclear' };
}

/** Adds lines up. Both sums stay at zero or above, and `in` minus `out` is always what really changed. */
export class Purse {
  private income = 0;
  private spent = new Map<Category, Cents>();

  add(row: Transaction): void {
    const counted = countedAs(row);
    if (counted.as === 'in') this.income += row.amount;
    if (counted.as === 'out') this.spent.set(counted.category, (this.spent.get(counted.category) ?? 0) - row.amount);
  }

  /** The side of a line in these sums, so that the lines of a side always add up to it. */
  sideOf(row: Transaction): Counted {
    const counted = countedAs(row);
    if (counted.as === 'out' && (this.spent.get(counted.category) ?? 0) < 0) return { as: 'in' };
    if (counted.as === 'in' && this.income < 0) return { as: 'out', category: 'Unclear' };
    return counted;
  }

  get out(): Cents {
    let sum = Math.max(0, -this.income);
    for (const cents of this.spent.values()) sum += Math.max(0, cents);
    return sum;
  }

  /** When more came back than was spent on a category in this month, the rest counts as money in. */
  get in(): Cents {
    let sum = Math.max(0, this.income);
    for (const cents of this.spent.values()) sum += Math.max(0, -cents);
    return sum;
  }

  get byCategory(): Partial<Record<Category, Cents>> {
    const all: Partial<Record<Category, Cents>> = {};
    for (const [category, cents] of this.spent) if (cents > 0) all[category] = cents;
    // a salary that was taken back is money out, and no category fits
    if (this.income < 0) all.Unclear = (all.Unclear ?? 0) - this.income;
    return all;
  }
}

/**
 * On which side of a stretch of time each line stands. Nearly always it is the same as `countedAs`. But when more money came
 * back in a category than was spent on it, the rest is money in, and then all lines of this category belong there,
 * purchases as well. Lists behind 'In', 'Out' and the categories take this, or they do not add up to the number that
 * leads to them.
 */
export function sidesOf(rows: readonly Transaction[], { from, to }: { from: Day; to: Day }): (row: Transaction) => Counted {
  const purse = new Purse();
  for (const row of rows) if (row.date >= from && row.date <= to) purse.add(row);
  return row => purse.sideOf(row);
}

/** Only money to people is left in Transfer, as said above. */
const LABELS: Partial<Record<Category, string>> = { Unclear: 'No category', Transfer: 'To people' };
export const labelOf = (category: Category): string => LABELS[category] ?? category;
/** The name of all that is too small for a name of its own. */
export const REST = 'Everything else';

/** Spending by category, biggest first, at most `most` of them and then 'Everything else'. */
export function slicesOf({ byCategory, out }: Pick<Purse, 'byCategory' | 'out'>, most: number): Slice[] {
  const all = (Object.entries(byCategory) as Array<[Category, Cents]>).sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1));
  const slices = all.slice(0, most).map(([category, amount]): Slice => ({
    label: labelOf(category), ...(category === 'Unclear' ? {} : { category }), amount, share: amount / out
  }));
  const rest = all.slice(most).reduce((sum, [, cents]) => sum + cents, 0);
  return rest ? [...slices, { label: REST, amount: rest, share: rest / out }] : slices;
}

export function sumOf(month: string, rows: Iterable<Transaction>): MonthSum {
  const purse = new Purse();
  for (const row of rows) purse.add(row);
  return { month, in: purse.in, out: purse.out, byCategory: purse.byCategory };
}

/** Money in and out for every month that has a line, oldest first. Transfers between own accounts count as neither. */
export function monthSums(rows: readonly Transaction[]): MonthSum[] {
  const months = new Map<string, Transaction[]>();
  for (const row of rows) {
    const month = monthOf(row.date);
    const list = months.get(month);
    if (list) list.push(row);
    else months.set(month, [row]);
  }
  return [...months].sort(([a], [b]) => (a < b ? -1 : 1)).map(([month, lines]) => sumOf(month, lines));
}
