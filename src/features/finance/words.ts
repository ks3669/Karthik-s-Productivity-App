import type { Account, Cents, Day } from '../../domain/finance/types';

/** How Finance writes money and days. */

const money = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
const round = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
const short = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', notation: 'compact' });

/** '$1,234.56', and below zero '-$12.34'. */
export const dollars = (cents: Cents): string => money.format(cents / 100);

/** One line of a statement: what went out is plain, what came in has a plus. */
export const signed = (cents: Cents): string => (cents > 0 ? '+' : '') + dollars(Math.abs(cents));

/** For the scale beside a chart: '$500', '$2,000', and '$20K' from ten thousand on. */
export const roughly = (cents: Cents, most: Cents): string => (most >= 1_000_000 ? short : round).format(cents / 100);

/** What some lines add up to: '$340.20', or both sides when money went out and came in. */
export function sumWords(amounts: readonly Cents[]): string {
  let into = 0;
  let out = 0;
  for (const amount of amounts) {
    if (amount > 0) into += amount;
    else out -= amount;
  }
  if (into && out) return `${dollars(out)} out, ${dollars(into)} in`;
  return into ? signed(into) : dollars(out);
}

const format = (options: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat('en-US', options);
const DAY = format({ month: 'short', day: 'numeric' });
const DAY_AND_YEAR = format({ month: 'short', day: 'numeric', year: 'numeric' });
const WEEKDAY = format({ weekday: 'short', month: 'short', day: 'numeric' });
const MONTH = format({ month: 'long', year: 'numeric' });
const MONTH_NAME = format({ month: 'long' });
const MONTH_SHORT = format({ month: 'short' });

/** In the time of this device, so the day never slips to the one before. */
function dateOf(day: string): Date {
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(year, month - 1, date);
}

export const monthOf = (day: Day): string => day.slice(0, 7);
export const yearOf = (day: Day): string => day.slice(0, 4);

/** 'Dec 31' */
export const dayWords = (day: Day): string => DAY.format(dateOf(day));
/** 'Dec 31, 2026' */
export const dayAndYear = (day: Day): string => DAY_AND_YEAR.format(dateOf(day));
/** 'Thu, Dec 31' */
export const weekdayWords = (day: Day): string => WEEKDAY.format(dateOf(day));
/** 'December 2026' */
export const monthWords = (month: string): string => MONTH.format(dateOf(month));
/** 'December' */
export const monthName = (month: string): string => MONTH_NAME.format(dateOf(month));
/** 'Dec' */
export const monthShort = (month: string): string => MONTH_SHORT.format(dateOf(month));
/** The month before: '2026-01' gives '2025-12'. */
export function monthBefore(month: string): string {
  const date = dateOf(month);
  date.setMonth(date.getMonth() - 1);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
}

/** 'from Oct 1 to Dec 31, 2026', 'on Dec 31, 2026' */
export function spanWords(from: Day, to: Day): string {
  if (from === to) return `on ${dayAndYear(from)}`;
  return `from ${yearOf(from) === yearOf(to) ? dayWords(from) : dayAndYear(from)} to ${dayAndYear(to)}`;
}

/** '1 line', '1,204 lines' */
export const count = (many: number, one: string): string => `${many.toLocaleString('en-US')} ${many === 1 ? one : `${one}s`}`;

/** 'Chase checking ··1234'. The digits are left out when the name has them already. */
export const accountWords = ({ name, lastDigits }: Pick<Account, 'name' | 'lastDigits'>): string =>
  lastDigits && !name.includes(lastDigits) ? `${name} ··${lastDigits}` : name;
