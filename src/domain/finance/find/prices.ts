import type { Cents, Day, Rhythm, Series, Transaction } from '../types';
import { beginnings, chargesOf, isCharge, isSamePrice, moneyBack, stillPaid } from './charges';
import { daysIn, monthOf, numberOf } from './days';
import { bankWords, keyOf } from './merchant';
import { STEPS, evenness, longestChain } from './rhythm';
import { byKey, isOver, lastDays } from './series';

/** A charge that comes back and costs more than it did. All amounts are above zero. */
export interface NewPrice {
  /** 'higher': the price went up. 'full': it began cheap, and that is over. */
  is: 'higher' | 'full';
  /** `key` of its series. */
  key: string;
  rhythm: Rhythm;
  now: Cents;
  /** What it cost before, or at the beginning. */
  was: Cents;
  /** The last day with the old price, or the day it began. */
  wasOn: Day;
  /** The first day with the new price. */
  since: Day;
  /** What the new price adds up to in a year. */
  moreAYear: Cents;
  /** All its lines, oldest first. */
  rowIds: string[];
  /** Those of them that have the new price. */
  newIds: string[];
}

/** A price goes up by less than this. More than that in one step is the end of an offer, or one odd payment. */
const JUMP = 1.5;
/** An offer for the beginning is mostly for one month or for three. */
const SHORT_OFFER = 3;
/** With only two payments the step has to be larger. */
const JUMP_OF_TWO = 2;

const A_YEAR: Readonly<Record<Rhythm, number>> = { weekly: 52, 'every two weeks': 26, monthly: 12, 'every three months': 4, yearly: 1 };

/** Subscriptions are paid for a whole month from the day they begin. A gym or a phone company takes a part of the first month. */
const SUBSCRIPTION = /\bSUBSCR/i;
const isSubscription = (row: Transaction): boolean => row.category === 'Subscriptions' || SUBSCRIPTION.test(bankWords(row));

/** The price of some days of a month: 4.33 of 12.99 is ten days of thirty. An offer ends in .99 or .00 instead. */
function isForSomeDays(paid: Cents, price: Cents, day: Day): boolean {
  if (paid % 100 === 0 || paid % 100 === 99) return false;
  return [30, daysIn(monthOf(day))].some(days => Array.from({ length: days - 1 }, (_, at) => Math.round(price * (at + 1) / days)).includes(paid));
}

/** So much at most costs the first month of a company that nobody knows, before it is taken for an offer. */
const CHEAP: Cents = 500;

/**
 * An app that nobody knows is only called a service, or nothing at all. Its prices still tell: 0.99 or a round dollar at first,
 * and then 9.99. Somebody who works by the hour takes no such prices.
 */
const hasPricesOfAnApp = ({ category = 'Unclear', amount }: Transaction, price: Cents): boolean =>
  (category === 'Services' || category === 'Unclear') && -amount <= CHEAP && /(?:99|95|49|00)$/.test(String(-amount)) && /(?:99|95|49)$/.test(String(price));

/** One cheap payment at the beginning is an offer only where nothing else makes a first payment small. */
const isOffer = (first: Transaction, price: Cents): boolean =>
  isSubscription(first) ? !isForSomeDays(-first.amount, price, first.date) : hasPricesOfAnApp(first, price);

/**
 * Where the price of today began: the place of its first line. Nothing when it was always the same, when it went down, and when
 * it was as high before: then one month was odd, and the old price is back.
 */
function newFrom(amounts: readonly Cents[]): number | undefined {
  const now = amounts[amounts.length - 1]!;
  let start = amounts.length - 1;
  while (start > 0 && isSamePrice(amounts[start - 1]!, now)) start--;
  return start > 0 && amounts.slice(0, start).every(amount => amount < now && !isSamePrice(amount, now)) ? start : undefined;
}

type Begins = ReturnType<typeof beginnings>;

/** The new price in the lines of one charge, if there is one. */
function priceOf(key: string, rhythm: Rhythm, lines: readonly Transaction[], begins: Begins): NewPrice | undefined {
  const amounts = lines.map(({ amount }) => -amount);
  const start = newFrom(amounts);
  if (start === undefined) return undefined;
  const [now, old] = [amounts[amounts.length - 1]!, amounts[start - 1]!];
  let times = 0;
  while (times < start && isSamePrice(amounts[start - 1 - times]!, old)) times++;
  const first = lines[0]!;
  // One large payment can also be an odd one. So the new price has to come twice, except where an offer ends just then.
  const hasStayed = lines.length - start > 1;
  const isFull = now >= old * JUMP && times === start && begins(first, rhythm)
    && (times === 1 ? isOffer(first, now) : hasStayed || (times <= SHORT_OFFER && isSubscription(first)));
  // A first month can be only a part of one. So the old price was there twice, or it had gone up itself.
  const isHigher = (times > 1 || (start > 1 && amounts[start - 2]! < old)) && (now < old * JUMP || hasStayed);
  if (!isFull && !isHigher) return undefined;
  const was = isFull ? amounts[0]! : old;
  return {
    is: isFull ? 'full' : 'higher', key, rhythm, now, was, wasOn: isFull ? first.date : lines[start - 1]!.date,
    since: lines[start]!.date, moreAYear: (now - was) * A_YEAR[rhythm],
    rowIds: lines.map(({ id }) => id), newIds: lines.slice(start).map(({ id }) => id)
  };
}

const MONTHLY = STEPS.find(({ rhythm }) => rhythm === 'monthly')!;

/**
 * A small first payment and the full price a month later are no series yet, because two different amounts say too little. They
 * say enough for an offer, when these are the only two payments to the company, on the same day of the month, and the second
 * is at least twice as high.
 */
function pairsOf(rows: readonly Transaction[], series: readonly Series[], today: number): Array<{ key: string; lines: Transaction[] }> {
  const inSeries = new Set(series.flatMap(({ rowIds }) => rowIds));
  const last = lastDays(rows);
  return [...byKey(rows, isCharge)].flatMap(([key, group]) => {
    if (group.length !== 2) return [];
    const lines = group.map(at => rows[at]!).sort((a, b) => (a.date < b.date ? -1 : 1));
    const [first, second] = [lines[0]!, lines[1]!];
    if (inSeries.has(first.id) || second.amount > first.amount * JUMP_OF_TWO || !isOffer(first, -second.amount)) return [];
    const chain = longestChain(lines.map(({ date, amount }, row) => ({ day: numberOf(date), amount, row })), MONTHLY);
    if (chain?.events.length !== 2 || chain.missed) return [];
    const { off, next } = evenness(chain);
    return off <= 1 && !isOver(next, 'monthly', today, numberOf(last.get(second.accountId)!)) ? [{ key, lines }] : [];
  });
}

/** Every new price, also those that the person has said are fine. */
export function everyPrice(rows: readonly Transaction[], series: readonly Series[], today: Day, everywhere: readonly Transaction[]): NewPrice[] {
  const begins = beginnings(everywhere);
  const back = moneyBack(rows);
  const byId = new Map(rows.map(row => [row.id, row]));
  const found = [
    ...chargesOf(rows, series).filter(({ series: { varies } }) => !varies).map(({ series: { key, rhythm }, lines }) => priceOf(key, rhythm, lines, begins)),
    ...pairsOf(rows, series, numberOf(today)).map(({ key, lines }) => priceOf(key, 'monthly', lines, begins))
  ];
  // Money that came back takes the new price away again: all of a payment, or what was too much of it.
  return found.flatMap(price => {
    if (!price) return [];
    const lines = price.newIds.map(id => byId.get(id)!);
    return stillPaid(lines, back.get(keyOf(lines[0]!)), price.now - price.was).length ? [price] : [];
  });
}

/**
 * Charges that cost more now than before, the newest first. `series` is what `findSeries` gives for the same lines, and
 * `everywhere` are the lines of all accounts. Leaves out what the person marked as fine: the next rise has new lines, so it is found again.
 */
export function findPrices(rows: readonly Transaction[], series: readonly Series[], today: Day, everywhere = rows): NewPrice[] {
  const fine = new Set(rows.filter(row => row.fine?.includes('price')).map(({ id }) => id));
  return everyPrice(rows, series, today, everywhere).filter(({ newIds }) => !newIds.some(id => fine.has(id)))
    .sort((a, b) => (a.since < b.since ? 1 : a.since > b.since ? -1 : b.moreAYear - a.moreAYear));
}
