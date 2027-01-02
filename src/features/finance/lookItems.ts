import { markFine, type BankFees, type FeeKind, type NewCharge, type NewPrice } from '../../domain/finance/find';
import type { Day, DoubleCharge, Fine, FinanceData, HighPayment, Rhythm, Transaction } from '../../domain/finance/types';
import { nameOf } from './shown';
import { dayAndYear, dayWords, dollars, monthName, monthOf, monthWords } from './words';

/** All that the finders found, for the time that the page shows. */
export interface Flags {
  doubles: DoubleCharge[];
  highs: HighPayment[];
  prices: NewPrice[];
  charges: NewCharge[];
  fees?: BankFees | undefined;
}

/** One row of 'To look at'. */
export interface Item {
  key: string;
  /** The lines it is about. A press leads to them. */
  ids: string[];
  /** For the heading above those lines. */
  name: string;
  title: string;
  why: string;
  /** Remembers that it is fine. */
  fine: (now: FinanceData) => FinanceData;
  /** What the quiet line says then. */
  said: string;
}

const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'];
const inWords = (many: number): string => NUMBERS[many] ?? String(many);
/** 'twice', 'three times', '13 times' */
const timesWords = (many: number): string => (many === 2 ? 'twice' : `${inWords(many)} times`);

/** Close to a year ago the name of a month alone could be both years. */
function isLongAgo(day: Day, today: Day): boolean {
  const monthsOf = (one: Day) => Number(one.slice(0, 4)) * 12 + Number(one.slice(5, 7));
  return monthsOf(today) - monthsOf(day) >= 11;
}
const dayFrom = (day: Day, today: Day): string => (isLongAgo(day, today) ? dayAndYear(day) : dayWords(day));
const monthFrom = (day: Day, today: Day): string => (isLongAgo(day, today) ? monthWords(monthOf(day)) : monthName(monthOf(day)));

function priceWords({ is, was, wasOn, since, moreAYear }: NewPrice, today: Day): string {
  if (is === 'full') return `It began at ${dollars(was)} on ${dayFrom(wasOn, today)}. The full price came on ${dayFrom(since, today)}`;
  // Where both prices came in one month, only the day tells them apart.
  const until = monthOf(wasOn) === monthOf(since) ? dayFrom(wasOn, today) : monthFrom(wasOn, today);
  return `It was ${dollars(was)} until ${until}. That is ${dollars(moreAYear)} more a year`;
}

const EVERY: Record<Rhythm, string> = {
  weekly: 'every week', 'every two weeks': 'every two weeks', monthly: 'every month', 'every three months': 'every three months', yearly: 'every year'
};

const chargeWords = ({ amount, varies, rhythm, since, times }: NewCharge, today: Day): string =>
  `${varies ? 'About ' : ''}${dollars(amount)} ${EVERY[rhythm]} since ${dayFrom(since, today)}. It has come ${timesWords(times)} so far`;

/** 'A monthly service fee of $12.00, three times'. Several kinds are named with their sums, so that they add up to the title. */
function feeWords(kinds: readonly FeeKind[]): string {
  const [first, ...more] = kinds;
  if (first && !more.length && first.each !== undefined) {
    return `${/^[aeiou]/i.test(first.name) ? 'An' : 'A'} ${first.name} of ${dollars(first.each)}, ${timesWords(first.times)}`;
  }
  const words = kinds.map(({ name, times, total }) => `${name}${times > 1 ? 's' : ''} ${dollars(total)}`).join(', ');
  return words.charAt(0).toUpperCase() + words.slice(1);
}

const marked = (ids: readonly string[], what: Fine) => (now: FinanceData): FinanceData => markFine(now, ids, what);

/**
 * All of it as rows. At first only the first three are shown, so the order counts. In front is what can still be asked back:
 * money taken twice, and one payment that is far too high. Then what costs more every month from now on, a higher price before
 * one that was agreed on at the beginning. Then what is new, and last the fees, which are a sum of what is over.
 * A row whose lines are gone meanwhile is left out.
 */
export function itemsOf({ doubles, highs, prices, charges, fees }: Flags, rows: readonly Transaction[], today: Day): Item[] {
  const byId = new Map(rows.map((row) => [row.id, row]));
  const named = (ids: readonly string[], make: (name: string, row: Transaction) => Omit<Item, 'ids' | 'name' | 'said'>): Item[] => {
    const row = byId.get(ids.at(-1) ?? '');
    if (!row) return [];
    const name = nameOf(row);
    return [{ ids: [...ids], name, said: `${name} is fine`, ...make(name, row) }];
  };
  // A new price that is three times the old one is also a high payment. It is said once, as a price.
  const isHigh = new Set(highs.map(({ rowId }) => rowId));
  const isPrice = new Set(prices.flatMap(({ newIds }) => newIds));
  const ofPrice = (price: NewPrice): Item[] => named(price.rowIds, (name) => ({
    key: `price ${price.newIds[0]}`, title: `${name}, now ${dollars(price.now)}`, why: priceWords(price, today),
    // The first line with the new price says it for all that follow. The next rise has a first line of its own, so it is asked again.
    fine: (now) => markFine(marked(price.newIds.slice(0, 1), 'price')(now), price.newIds.filter((id) => isHigh.has(id)), 'unusual')
  }));
  return [
    ...doubles.flatMap(({ rowIds, why }) => named(rowIds, (name, row) => ({
      key: `twice ${rowIds.join()}`, title: `${name}, ${rowIds.length > 2 ? `${rowIds.length} times` : 'twice'} ${dollars(Math.abs(row.amount))}`, why,
      fine: marked(rowIds, 'duplicate')
    }))),
    ...highs.filter(({ rowId }) => !isPrice.has(rowId)).flatMap(({ rowId, usual }) => named([rowId], (name, row) => ({
      key: `high ${rowId}`, title: `${name}, ${dollars(Math.abs(row.amount))}`, why: `Usually about ${dollars(Math.abs(usual))}, ${dayWords(row.date)}`,
      fine: marked([rowId], 'unusual')
    }))),
    ...prices.filter(({ is }) => is === 'higher').flatMap(ofPrice),
    ...prices.filter(({ is }) => is === 'full').flatMap(ofPrice),
    ...charges.flatMap((charge) => named(charge.rowIds, (name) => ({
      key: `new ${charge.rowIds[0]}`, title: `${name}, new`, why: chargeWords(charge, today), fine: marked(charge.rowIds, 'new')
    }))),
    ...(fees ? [{
      key: 'fees', ids: fees.rowIds, name: 'Bank fees', title: `Bank fees, ${dollars(fees.total)} in ${inWords(fees.months)} months`, why: feeWords(fees.kinds),
      fine: marked(fees.rowIds, 'fee'), said: 'Bank fees are fine'
    }] : [])
  ];
}
