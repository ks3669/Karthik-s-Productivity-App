import { addDays, startOfDay } from './occurrence';
import { MONTH_NAMES, formatShortDate, parseIsoDate, toIsoDate } from './schedule';

/**
 * The pages of the small calendar. Each one shows six weeks. The first one begins with this week,
 * because what is over needs no room. The others begin with the week in which their month begins.
 * Days are YYYY-MM-DD, as they are saved.
 */

/** Null for the page that begins with this week, else the month as YYYY-MM. */
export type CalendarPage = string | null;

export const WEEKDAY_NAMES = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

const DAYS_ON_A_PAGE = 42;

const later = (day: string, count: number) => toIsoDate(addDays(parseIsoDate(day), count));
const monthOf = (day: string) => day.slice(0, 7);
const nameOf = (month: string) => MONTH_NAMES[Number(month.slice(5)) - 1] ?? month;

/** The month `count` months after `month`, both as YYYY-MM. */
function monthAfter(month: string, count: number): string {
  const first = parseIsoDate(month);
  return monthOf(toIsoDate(new Date(first.getFullYear(), first.getMonth() + count, 1)));
}

/** The Sunday on which a page begins. */
function firstDay(page: CalendarPage, now: Date): string {
  const day = page === null ? startOfDay(now) : parseIsoDate(page);
  return toIsoDate(addDays(day, -day.getDay()));
}

/** All days of a page, in weeks from Sunday to Saturday. */
export function weeksOf(page: CalendarPage, now: Date): string[][] {
  const first = firstDay(page, now);
  return Array.from({ length: DAYS_ON_A_PAGE / 7 }, (_, week) =>
    Array.from({ length: 7 }, (_, weekday) => later(first, week * 7 + weekday))
  );
}

export function isOnPage(day: string, page: CalendarPage, now: Date): boolean {
  const first = firstDay(page, now);
  return day >= first && day < later(first, DAYS_ON_A_PAGE);
}

/** The page of a month. It is the first page when both would begin with the same week. */
export function pageOf(month: string, now: Date): CalendarPage {
  return firstDay(month, now) === firstDay(null, now) ? null : month;
}

/** The page on which a day is found: the first one when it is there, else the one of its month. */
export function pageWith(day: string, now: Date): CalendarPage {
  return isOnPage(day, null, now) ? null : pageOf(monthOf(day), now);
}

/** One page later (1) or earlier (-1). The first page has its place between the months around it. */
export function turnedPage(page: CalendarPage, step: 1 | -1, now: Date): CalendarPage {
  const from = firstDay(page, now);
  const start = firstDay(null, now);
  let month = page ?? monthOf(toIsoDate(now));
  while (step === 1 ? firstDay(month, now) <= from : firstDay(month, now) >= from) month = monthAfter(month, step);
  const next = firstDay(month, now);
  const passesStart = step === 1 ? from < start && start <= next : next <= start && start < from;
  return passesStart ? null : month;
}

/** What stands above a page: "December and January" for the first one, else "March 2027". */
export function pageName(page: CalendarPage, now: Date): string {
  if (page !== null) return `${nameOf(page)} ${page.slice(0, 4)}`;
  const first = monthOf(toIsoDate(now));
  const last = monthOf(later(firstDay(null, now), DAYS_ON_A_PAGE - 1));
  if (first === last) return nameOf(first);
  return `${nameOf(first)} ${monthAfter(first, 1) === last ? 'and' : 'to'} ${nameOf(last)}`;
}

/** What stands in the place of a day: its number, and "Jan 1" where a month begins. */
export function dayNumber(day: string): string {
  const date = parseIsoDate(day);
  return date.getDate() === 1 ? formatShortDate(date, date.getFullYear()) : String(date.getDate());
}

/** The same day in another month, or its last day when that month is shorter. */
function inMonths(day: string, count: number): string {
  const month = parseIsoDate(monthAfter(monthOf(day), count));
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0).getDate();
  return toIsoDate(new Date(month.getFullYear(), month.getMonth(), Math.min(parseIsoDate(day).getDate(), last)));
}

/** Where a key leads from a day, as in every calendar on a computer. Null when the key means nothing here. */
export function dayByKey(day: string, key: string, withShift = false): string | null {
  const weekday = parseIsoDate(day).getDay();
  switch (key) {
    case 'ArrowLeft':
      return later(day, -1);
    case 'ArrowRight':
      return later(day, 1);
    case 'ArrowUp':
      return later(day, -7);
    case 'ArrowDown':
      return later(day, 7);
    case 'Home':
      return later(day, -weekday);
    case 'End':
      return later(day, 6 - weekday);
    case 'PageUp':
      return inMonths(day, withShift ? -12 : -1);
    case 'PageDown':
      return inMonths(day, withShift ? 12 : 1);
    default:
      return null;
  }
}
