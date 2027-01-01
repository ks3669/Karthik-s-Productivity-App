import type { Day } from '../../types';
import { exists, fullYear, monthNumber, written } from '../day';
import type { PaperRow } from './rows';

/** A day as a row has it, mostly without its year: '10/03', 'Oct 3'. */
export interface Written {
  year?: number;
  month: number;
  day: number;
}

const NUMBERS = /^(\d{1,2})[-/](\d{1,2})(?:[-/](\d{4}|\d{2}))?[*†]?$/;
const YEAR_FIRST = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})$/;
const TOGETHER = /^(\d{1,2})-?([a-z]{3})(?:-?(\d{4}|\d{2}))?$/i;
const MONTH = /^(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?$/i;
const DATE = /^(\d{1,2})(?:st|nd|rd|th)?,?$/i;
const YEAR = /^(20\d{2}),?$/;

/** A day that the calendar has. Without a year it may be February 29. */
function real(month: number, day: number, year?: string): Written | undefined {
  const full = year ? fullYear(year) : undefined;
  return exists(full ?? 2024, month, day) ? { month, day, ...(full ? { year: full } : {}) } : undefined;
}

function inOneWord(word: string): Written | undefined {
  const numbers = NUMBERS.exec(word);
  if (numbers) return real(Number(numbers[1]), Number(numbers[2]), numbers[3]);
  const year = YEAR_FIRST.exec(word);
  if (year) return real(Number(year[2]), Number(year[3]), year[1]);
  const named = TOGETHER.exec(word);
  return named && MONTH.test(named[2] ?? '') ? real(monthNumber(named[2] ?? ''), Number(named[1]), named[3]) : undefined;
}

/** The day that begins at this word, and the word behind it. Or nothing, when no day begins here. */
export function dayAt(words: readonly string[], at: number): { day: Written; to: number } | undefined {
  const [first = '', second = '', third = ''] = words.slice(at, at + 3);
  const one = inOneWord(first);
  if (one) return { day: one, to: at + 1 };
  const [month, date] = MONTH.test(first) ? [first, second] : [second, first];
  const number = DATE.exec(date)?.[1];
  if (!number || !MONTH.test(month)) return undefined;
  const year = YEAR.exec(third)?.[1];
  const day = real(monthNumber(month), Number(number), year);
  return day && { day, to: at + (year ? 3 : 2) };
}

/** The time a statement is for. */
export interface Period {
  from: Day;
  to: Day;
}

const dayOf = ({ month, day }: Written, year: number): Day => written(year, month, day);
const TO = /^(?:through|thru|to|until|and|[-\u2013\u2014])$/i;
/** The words in front of a single day that is the last one of a statement. */
const LAST_DAY = /\b(?:clos(?:ing|es?)|ending|ends?|statement|billing|as of|through|new balance)\b/i;
const OTHER_DAY = /\b(?:due|next|expires?|effective|opened|since|printed|autopay)\b/i;

const isLastDay = (before: string) => LAST_DAY.test(before) && !OTHER_DAY.test(before);

const shifted = (day: Day, days: number): Day => new Date(Date.parse(day) + days * 86_400_000).toISOString().slice(0, 10);

/** Whether these words begin with a time and not with the day of a payment: 'May 8 - June 7, 2026'. */
export function startsPeriod(words: readonly string[]): boolean {
  const first = dayAt(words, 0);
  return first !== undefined && TO.test(words[first.to] ?? '') && dayAt(words, first.to + 1) !== undefined;
}

/** From one day to another one: 'October 3 through November 2, 2026'. One of the two has to have its year. */
function between(first: Written, last: Written): Period | undefined {
  const year = last.year ?? first.year;
  if (year === undefined) return undefined;
  if (!last.year) {
    const to = dayOf(last, year);
    const from = dayOf(first, year);
    return { from, to: to < from ? dayOf(last, year + 1) : to };
  }
  const to = dayOf(last, last.year);
  const from = dayOf(first, first.year ?? last.year);
  return from <= to ? { from, to } : first.year ? undefined : { from: dayOf(first, last.year - 1), to };
}

/** The end of one day and the beginning of another one, without a space between them. */
const GLUED = /(\d)\s*([-\u2013\u2014])\s*(?=\d{1,2}\/|(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+\d)/gi;

/** Every time that some words name. `10/03/26-11/02/26` is taken apart first. */
function periodsIn(text: string): Period[] {
  const words = text.replace(GLUED, '$1 $2 ').split(/\s+/);
  const found: Period[] = [];
  words.forEach((_, at) => {
    const first = dayAt(words, at);
    const isRange = first && TO.test(words[first.to] ?? '');
    const last = isRange ? dayAt(words, first.to + 1) : undefined;
    const period = first && last && between(first.day, last.day);
    if (period) found.push(period);
    // one day alone: the statement is for about a month up to it
    if (first?.day.year && !isRange && isLastDay(words.slice(0, at).join(' '))) {
      const to = dayOf(first.day, first.day.year);
      found.push({ from: shifted(to, -34), to });
    }
  });
  return found;
}

/** A day without its year gets the last one in which it does not come after the statement. */
const inYear = (day: Written, { to }: Period): Day => {
  if (day.year !== undefined) return dayOf(day, day.year);
  const year = Number(to.slice(0, 4));
  return dayOf(day, year) <= to ? dayOf(day, year) : dayOf(day, year - 1);
};

/** Somebody may have paid some weeks before the bank booked it. Longer before, the year is a guess. */
const EARLIER = 62;
const isNear = (day: Day, { from, to }: Period) => day >= shifted(from, -EARLIER) && day <= to;

/**
 * The time this statement is for: of all that the paper names, the one that most of its lines lie in. Nothing when
 * none fits to them, or when two fit as well that would give a line another year.
 */
export function periodOf(rows: readonly PaperRow[], days: readonly Written[]): Period | undefined {
  const open = days.filter(({ year }) => year === undefined);
  const all = rows.flatMap(({ text }, at) => [...periodsIn(text), ...periodsIn(`${text} ${rows[at + 1]?.text ?? ''}`)])
    // within more than a year the same day comes twice
    .filter(({ from, to }) => shifted(from, 366) >= to);
  const fits = (period: Period) => days.filter((day) => {
    const it = inYear(day, period);
    return it >= period.from && it <= period.to;
  }).length;
  const counted = all.map((period) => ({ period, many: fits(period) }));
  const most = Math.max(0, ...counted.map(({ many }) => many));
  if (most <= days.length / 2) return undefined;
  const best = counted.filter(({ many }) => many === most).map(({ period }) => period);
  const yearsOf = (period: Period) => open.map((day) => inYear(day, period)).join();
  return new Set(best.map(yearsOf)).size === 1 ? best[0] : undefined;
}

/** The day of a line with its year, or nothing when the year would be a guess or the day lies outside of the statement. */
export function fullDay(day: Written, period: Period | undefined): Day | undefined {
  if (!period) return day.year === undefined ? undefined : dayOf(day, day.year);
  const it = inYear(day, period);
  return exists(Number(it.slice(0, 4)), day.month, day.day) && isNear(it, period) ? it : undefined;
}
