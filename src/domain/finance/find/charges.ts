import type { Cents, Day, Rhythm, Series, Transaction } from '../types';
import { numberOf } from './days';
import { keyOf, kindOfKey } from './merchant';
import { feeOf } from './fees';
import { STEPS } from './rhythm';
import { countedAs } from './sums';

/** What the finders of a new price and of a new charge both need to know about a charge that comes back. */

/** A charge of a company that comes back, with its lines, oldest first. */
export interface Charge {
  series: Series;
  lines: Transaction[];
}

/** Money that only moves between own accounts is no charge. What a card was paid with is many purchases and not one price. */
export function isCharge(row: Transaction): boolean {
  const counted = countedAs(row);
  return row.amount < 0 && counted.as === 'out' && counted.category !== 'Credit card' && kindOfKey(keyOf(row)) === 'company' && !feeOf(row);
}

/**
 * The charges of companies among the series. A person is left out, because nobody else takes that money, and the fees of the
 * bank have a finder of their own. A charge that comes once a year is left out too: the two or three payments of it that
 * a few statements can hold say too little.
 */
export function chargesOf(rows: readonly Transaction[], series: readonly Series[]): Charge[] {
  const wanted = series.filter(({ amount, rhythm }) => amount < 0 && rhythm !== 'yearly');
  if (!wanted.length) return [];
  const byId = new Map(rows.map(row => [row.id, row]));
  return wanted.flatMap((one): Charge[] => {
    const lines = one.rowIds.flatMap(id => byId.get(id) ?? []);
    return lines.length > 1 && lines.every(isCharge) ? [{ series: one, lines }] : [];
  });
}

/**
 * The least that a price has to change. Taxes and small surcharges move a bill by some cents, and on a large bill by about
 * one in a hundred. Fifty cents a month are six dollars a year: less than that is not worth a row. Prices that companies
 * raise go up by more than both, mostly by a dollar or by five in a hundred.
 */
const LEAST: Cents = 50;
const LEAST_PART = 0.02;
/** True when two amounts are one price, and only a tax or a surcharge lies between them. `price` is the one of today. */
export const isSamePrice = (amount: Cents, price: Cents): boolean => Math.abs(amount - price) < Math.max(LEAST, price * LEAST_PART);

/** Two statements that lie further apart than this can have a whole month between them that nobody took in. */
const HOLE = 27;

interface Span { from: number; to: number }

/** The times that the statements of each account tell about. */
function spansOf(rows: readonly Transaction[]): Map<string, Span[]> {
  const files = new Map<string, Map<string, Span>>();
  for (const { accountId, importId, alsoIn = [], date } of rows) {
    const day = numberOf(date);
    const account = files.get(accountId) ?? new Map<string, Span>();
    files.set(accountId, account);
    for (const id of [importId, ...alsoIn]) {
      const span = account.get(id);
      account.set(id, span ? { from: Math.min(span.from, day), to: Math.max(span.to, day) } : { from: day, to: day });
    }
  }
  return new Map([...files].map(([id, account]) => {
    const joined: Span[] = [];
    for (const span of [...account.values()].sort((a, b) => a.from - b.from)) {
      const last = joined[joined.length - 1];
      if (last && span.from - last.to <= HOLE) last.to = Math.max(last.to, span.to);
      else joined.push({ ...span });
    }
    return [id, joined];
  }));
}

/** The longest and the shortest that two payments of a rhythm can lie apart, in days. */
function apart(rhythm: Rhythm): [longest: number, shortest: number] {
  const { days, months = 1, slack } = STEPS.find(step => step.rhythm === rhythm)!;
  return [(days ?? months * 31) + slack, (days ?? months * 28) - slack];
}

export interface Beginnings {
  /** True when the statements reach back to where the payment before this line would stand. */
  reaches: (line: Transaction, rhythm: Rhythm) => boolean;
  /**
   * True when a charge really began with this line, and not only the statement did. No account may have paid this company any
   * earlier. A smaller payment shortly before, like a fee for joining, belongs to the beginning.
   */
  begins: (first: Transaction, rhythm: Rhythm) => boolean;
}

/** What the statements can tell about the beginning of a charge. `everywhere` are the lines of all accounts. */
export function beginnings(everywhere: readonly Transaction[]): Beginnings {
  let known: { spans: Map<string, Span[]>; earliest: Map<string, Day> } | undefined;
  const look = () => {
    const earliest = new Map<string, Day>();
    for (const row of everywhere) {
      if (row.amount >= 0) continue;
      const key = keyOf(row);
      if (row.date < (earliest.get(key) ?? '9')) earliest.set(key, row.date);
    }
    return { spans: spansOf(everywhere), earliest };
  };
  const reaches = ({ accountId, date }: Transaction, rhythm: Rhythm): boolean => {
    known ??= look();
    const day = numberOf(date);
    const span = known.spans.get(accountId)?.find(({ from, to }) => from <= day && day <= to);
    return span !== undefined && span.from <= day - apart(rhythm)[0];
  };
  return {
    reaches,
    begins: (first, rhythm) => {
      known ??= look();
      return reaches(first, rhythm) && numberOf(first.date) - numberOf(known.earliest.get(keyOf(first)) ?? first.date) < apart(rhythm)[1];
    }
  };
}

/** So many days later a shop may still give money back. */
const GIVEN_BACK = 45;

/** Money that came back, by the key of who gave it. */
export function moneyBack(rows: readonly Transaction[]): Map<string, Transaction[]> {
  const back = new Map<string, Transaction[]>();
  for (const row of rows) {
    if (row.amount <= 0) continue;
    const key = keyOf(row);
    const list = back.get(key);
    if (list) list.push(row);
    else back.set(key, [row]);
  }
  return back;
}

/** The payments that nobody gave back. With `part`, a payment also counts as given back when only so much of it came back. */
export function stillPaid(lines: readonly Transaction[], back: readonly Transaction[] | undefined, part?: Cents): Transaction[] {
  if (!back?.length) return [...lines];
  const free = new Set(back);
  return lines.filter(line => {
    const day = numberOf(line.date);
    const match = [...free].find(({ amount, date }) =>
      (amount === -line.amount || amount === part) && numberOf(date) >= day && numberOf(date) - day <= GIVEN_BACK);
    return !match || !free.delete(match);
  });
}
