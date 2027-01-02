import type { Cents, Day, Rhythm, Series, Transaction } from '../types';
import { beginnings, chargesOf, isCharge, isSamePrice, moneyBack, stillPaid, type Beginnings } from './charges';
import { daysIn, monthOf, monthPlus, numberOf, onDay } from './days';
import { bankWords, keyOf } from './merchant';
import { STEPS, away } from './rhythm';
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

const A_YEAR: Readonly<Record<Rhythm, number>> = { weekly: 52, 'every two weeks': 26, monthly: 12, 'every three months': 4, yearly: 1 };

/** Subscriptions are paid for a whole month from the day they begin. A gym or a phone company takes a part of the first month. */
const SUBSCRIPTION = /\bSUBSCR/i;
const isSubscription = (row: Transaction): boolean => row.category === 'Subscriptions' || SUBSCRIPTION.test(bankWords(row));

/** How many days the second payment lies beside the day of the month that the first one had. */
function daysBeside(first: Day, second: Day): number {
  const day = numberOf(second);
  return Math.min(...[-1, 0, 1].map(more => Math.abs(day - onDay(monthPlus(monthOf(second), more), +first.slice(8, 10)))));
}
/** A bank can be a day late. What lies further away than this was paid on another day of the month. */
const SAME_DAY = 1;

/**
 * The price of some days of a month: 4.33 of 12.99 is ten days of thirty. An offer ends in .99 or .00 instead, when it was paid on
 * the same day of the month as all that follows. On another day it is always taken for a part of the month.
 */
function isForSomeDays(first: Transaction, next: Transaction): boolean {
  const [paid, price] = [-first.amount, -next.amount];
  if (daysBeside(first.date, next.date) <= SAME_DAY && (paid % 100 === 0 || paid % 100 === 99)) return false;
  // Whichever way the company rounds its cents
  return [30, 31, daysIn(monthOf(first.date))].some(days => Math.abs(Math.round(paid * days / price) * price / days - paid) < 1);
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
const isOffer = (first: Transaction, next: Transaction): boolean =>
  (isSubscription(first) || hasPricesOfAnApp(first, -next.amount)) && !isForSomeDays(first, next);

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

/** The new price of `lines`, which begins with the line at `start`. */
function newPrice(is: NewPrice['is'], key: string, rhythm: Rhythm, lines: readonly Transaction[], start: number): NewPrice {
  const old = is === 'full' ? lines[0]! : lines[start - 1]!;
  const [now, was] = [-lines[lines.length - 1]!.amount, -old.amount];
  return {
    is, key, rhythm, now, was, wasOn: old.date, since: lines[start]!.date, moreAYear: (now - was) * A_YEAR[rhythm],
    rowIds: lines.map(({ id }) => id), newIds: lines.slice(start).map(({ id }) => id)
  };
}

/**
 * True when the old price is still taken, or when nobody can know yet: a payment came before the old one was due, and the statement ends
 * before that day is over. Then it can be a second charge beside the first one. `company` are all payments to the company.
 */
function mayGoOn(old: Transaction, next: Transaction, rhythm: Rhythm, company: readonly Transaction[], known: Day): boolean {
  if (company.some(({ amount, date }) => date > old.date && isSamePrice(-amount, -old.amount))) return true;
  const step = STEPS.find(one => one.rhythm === rhythm)!;
  const due = away(numberOf(old.date), step, 1);
  return numberOf(next.date) < due && numberOf(known) <= due + step.slack;
}

/** What is known about the payments to one company, also about those outside of the charge. */
interface Around { company: readonly Transaction[]; known: Day; beginning: Beginnings }

/** The new price in the lines of one charge, if there is one. */
function priceOf(key: string, rhythm: Rhythm, lines: readonly Transaction[], { company, known, beginning: { begins } }: Around): NewPrice | undefined {
  const amounts = lines.map(({ amount }) => -amount);
  const start = newFrom(amounts);
  if (start === undefined) return undefined;
  const [now, old] = [amounts[amounts.length - 1]!, amounts[start - 1]!];
  // One higher payment can be an odd one: a fee for being late, more water, something extra. Only a subscription costs the same every time.
  const hasStayed = lines.length - start > 1;
  if (!hasStayed && (now >= old * JUMP || !lines.every(isSubscription))) return undefined;
  if (mayGoOn(lines[start - 1]!, lines[start]!, rhythm, company, known)) return undefined;
  let times = 0;
  while (times < start && isSamePrice(amounts[start - 1 - times]!, old)) times++;
  const first = lines[0]!;
  if (now >= old * JUMP && times === start && begins(first, rhythm) && (times > 1 || isOffer(first, lines[start]!))) return newPrice('full', key, rhythm, lines, start);
  // A first month can be only a part of one. So the old price was there twice, or it had gone up itself.
  return times > 1 || (start > 1 && amounts[start - 2]! < old) ? newPrice('higher', key, rhythm, lines, start) : undefined;
}

const MONTHLY = STEPS.find(({ rhythm }) => rhythm === 'monthly')!;
/** With only two payments nothing but the plainest offer counts: a dollar at most, and then a price that is none for a try. */
const A_TRY: Cents = 100;
const A_PRICE: Cents = 499;

/**
 * A small first payment and the full price a month later are no series yet, because two different amounts say too little. They
 * say enough for an offer, when these are the only two payments to the company, on the same day of the month.
 */
function offersOfTwo(companies: ReadonlyMap<string, Transaction[]>, series: readonly Series[], today: Day, last: ReadonlyMap<string, Day>, { begins }: Beginnings): NewPrice[] {
  const inSeries = new Set(series.flatMap(({ rowIds }) => rowIds));
  return [...companies].flatMap(([key, group]): NewPrice[] => {
    if (group.length !== 2) return [];
    const lines = [...group].sort((a, b) => (a.date < b.date ? -1 : 1));
    const [first, second] = [lines[0]!, lines[1]!];
    if (-first.amount > A_TRY || -second.amount < A_PRICE || inSeries.has(first.id) || !isOffer(first, second)) return [];
    const [planned, paid] = [away(numberOf(first.date), MONTHLY, 1), numberOf(second.date)];
    if (Math.abs(paid - planned) > SAME_DAY || isOver(away(paid, MONTHLY, 1), 'monthly', numberOf(today), numberOf(last.get(second.accountId)!))) return [];
    return begins(first, 'monthly') ? [newPrice('full', key, 'monthly', lines, 1)] : [];
  });
}

/** What a debt is paid with is no price. Somebody pays more of it when they can. */
const isDebt = ({ category }: Transaction): boolean => category === 'Loans & Debt';

/** Every new price, also those that the person has said are fine. */
export function everyPrice(rows: readonly Transaction[], series: readonly Series[], today: Day, everywhere: readonly Transaction[]): NewPrice[] {
  const beginning = beginnings(everywhere);
  const last = lastDays(rows);
  const back = moneyBack(rows);
  const byId = new Map(rows.map(row => [row.id, row]));
  const companies = new Map([...byKey(rows, row => isCharge(row) && !isDebt(row))].map(([key, group]) => [key, group.map(at => rows[at]!)]));
  const found = [
    ...chargesOf(rows, series).filter(({ series: { varies }, lines }) => !varies && !lines.some(isDebt))
      .map(({ series: { key, rhythm }, lines }) =>
        priceOf(key, rhythm, lines, { company: companies.get(keyOf(lines[0]!)) ?? [], known: last.get(lines[lines.length - 1]!.accountId)!, beginning })),
    ...offersOfTwo(companies, series, today, last, beginning)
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
