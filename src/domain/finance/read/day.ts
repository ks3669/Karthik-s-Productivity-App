import type { Day } from '../types';

/** What a cell with a date says: a day, or in simple words why there is none. */
export type DayRead = { day: Day } | { why: string };

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const LENGTHS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Whether the calendar has this day. */
export function exists(year: number, month: number, day: number): boolean {
  if (year < 1950 || year > 2099 || month < 1 || month > 12 || day < 1) return false;
  const leap = month === 2 && year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  return day <= (LENGTHS[month - 1] ?? 0) + (leap ? 1 : 0);
}

/** 26 is 2026. Statements that people can download are never from another century. */
export const fullYear = (year: string) => (year.length === 2 ? 2000 + Number(year) : Number(year));

export const written = (year: number, month: number, day: number) =>
  `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

export const monthNumber = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase()) + 1;

// Behind the date there may be a time or other words, but never another digit or letter right away.
const YEAR_FIRST = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?=$|[\sT,])/;
const NUMBERS = /^(\d{1,2})[-/](\d{1,2})[-/](\d{4}|\d{2})(?=$|[\sT,])/;
const DAY_NAME = /^(\d{1,2})[-\s]([a-z]{3,9})\.?[-\s,]{1,2}(\d{4}|\d{2})(?=$|[\sT,])/i;
const NAME_DAY = /^([a-z]{3,9})\.?\s(\d{1,2}),?\s(\d{4})(?=$|[\sT,])/i;
const TOGETHER = /^(\d{4})(\d{2})(\d{2})$/;

/** Year, month and day as the file writes them, or nothing when this is no date at all. */
function parts(text: string, dayFirst: boolean): [number, number, number] | undefined {
  const year = YEAR_FIRST.exec(text) ?? TOGETHER.exec(text);
  if (year) return [Number(year[1]), Number(year[2]), Number(year[3])];
  const numbers = NUMBERS.exec(text);
  if (numbers) {
    const [first, second] = [Number(numbers[1]), Number(numbers[2])];
    return dayFirst ? [fullYear(numbers[3] ?? ''), second, first] : [fullYear(numbers[3] ?? ''), first, second];
  }
  const named = DAY_NAME.exec(text);
  if (named) return [fullYear(named[3] ?? ''), monthNumber(named[2] ?? ''), Number(named[1])];
  const turned = NAME_DAY.exec(text);
  if (turned) return [Number(turned[3]), monthNumber(turned[1] ?? ''), Number(turned[2])];
  return undefined;
}

/** Reads '12/31/2026', '2026-12-31', '31-DEC-2026' and their like. Never moves a day that does not exist to another one. */
export function readDay(cell: string, dayFirst = false): DayRead {
  const text = cell.trim().slice(0, 40);
  if (!text) return { why: 'This row has no date.' };
  const found = parts(text, dayFirst);
  if (!found) return { why: `"${text}" is not a date.` };
  return exists(...found) ? { day: written(...found) } : { why: `The day "${text}" does not exist.` };
}

/** True when the cell begins with a day of the calendar. */
export const isDay = (cell: string) => 'day' in readDay(cell);

/**
 * Whether a file writes the day before the month: 31/12/2026. Only when some of its dates make no sense the usual way,
 * and none makes no sense the other way. Else 01/12 would silently become the wrong day.
 */
export function writesDayFirst(cells: readonly string[]): boolean {
  let onlyDayFirst = false;
  for (const cell of new Set(cells)) {
    const usual = 'day' in readDay(cell);
    const turned = 'day' in readDay(cell, true);
    if (usual && !turned) return false;
    if (turned && !usual) onlyDayFirst = true;
  }
  return onlyDayFirst;
}

/** The day at the front of a time as QFX writes it: '20261231120000.000[-5:EST]'. */
export function readStamp(stamp: string): DayRead {
  const digits = /^\d{8}/.exec(stamp.trim());
  return digits ? readDay(digits[0]) : readDay(stamp);
}
