import { findWhen, takeOut, type Place } from './findWhen';
import { isOver } from './choosing';
import { hideNames, inFrontOf, UNITS } from './notADay';
import { addDays } from './occurrence';
import { isOnlyWhen, namesDay, readReminder, type ReadReminder } from './readReminder';
import { readTime } from './readTime';
import { toIsoDate } from './schedule';
import { BY, HAS_FORMAT, MONTH, MONTHS, NO_CLOCK, PART } from './whenPhrases';

/**
 * A day or a time that does not exist: "Jan 38", "3:80". Somebody hit a wrong key. To save it as plain words would
 * mean an alert that never comes, and to guess could mean one on the wrong day. So it is asked, and only that.
 */
export interface Slip {
  kind: 'date' | 'time';
  /** As it was typed, without "on" or "at": "Jan 38". */
  said: string;
  /** What is wrong with it: "January has no 38". */
  why: string;
  /** Where the calendar opens, "2027-01". Only for a date. */
  month?: string;
  /** What was probably meant, the likeliest first: days (YYYY-MM-DD) or times ("15:08"). */
  guesses: string[];
}

/** The typed words with what could be understood of them, and what has to be asked. The day comes before the time. */
export interface SlippedReminder {
  /** Everything but the slips: the title, and the day or the time that was fine. */
  read: ReadReminder;
  slips: Slip[];
}

interface Found extends Slip {
  place: Place;
}

const NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthOf = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());
const pad = (part: number) => String(part).padStart(2, '0');
const daysIn = (year: number, month: number) => new Date(year, month + 1, 0).getDate();

/** The month from 0 that is meant without a year: the one that comes next. */
function yearOf(month: number, now: Date, typed?: string): number {
  if (typed) return Number(typed) < 100 ? Number(typed) + 2000 : Number(typed);
  return now.getFullYear() + (month < now.getMonth() ? 1 : 0);
}

const noSuchDay = (month: number, day: number, now: Date, typedYear?: string) => {
  const year = yearOf(month, now, typedYear);
  if (day >= 1 && day <= daysIn(year, month)) return null;
  return { why: `${NAMES[month]}${typedYear ? ` ${year}` : ''} has no ${day}`, month: `${year}-${pad(month + 1)}`, guesses: [] };
};

/** "13/45" is nothing. "25/12" is a day in another order, and that is what was probably meant. */
function noSuchNumbers(first: number, second: number, now: Date, year?: string) {
  if (first >= 1 && first <= 12) return noSuchDay(first - 1, second, now, year);
  const own = { why: `There is no month ${first}`, guesses: [] as string[] };
  if (second < 1 || second > 12) return own;
  const inYear = yearOf(second - 1, now, year);
  if (first < 1 || first > daysIn(inYear, second - 1)) return own;
  const month = `${inYear}-${pad(second)}`;
  return { ...own, month, guesses: [`${month}-${pad(first)}`] };
}

/** What the fingers may have meant with "3:80": the full hour, the two numbers the other way round, and half past. */
function timesNear(hours: string, minutes: string, half: string): string[] {
  const own = Number(hours);
  const isHour = own <= 23 && !(half && own > 12);
  // One key too many: "25:00" is two or five.
  const all = isHour
    ? [`${hours}:00`, `${hours}:${[...minutes].reverse().join('')}`, `${hours}:30`]
    : [...hours].map((digit) => `${digit}:${Number(minutes) > 59 ? '00' : minutes}`);
  const times = all.map((time) => readTime(`${time}${half}`)).filter((time) => time !== null);
  return [...new Set(times)].sort();
}

/** Not inside a longer word or number, and no part of an address or a file. */
const ENDS = '(?![\\p{L}\\p{N}_@#&=%+]|[.:/]\\p{N}|-\\p{L})';
const pattern = (looksLike: string) => new RegExp(`(^|[\\s,;([])(?:${looksLike})${ENDS}`, 'giu');

/** Beside a time, a number with a slash can only be meant as a day. */
const TIME_BEHIND = new RegExp(`^[\\s,]+(?:at\\s+\\d|\\d{1,2}:\\d{2}|\\d{1,2}\\s*[ap]\\.?m|noon|midnight|${PART})`, 'i');
const TIME_BEFORE = /(?:\d{1,2}:\d{2}|\d{1,2}\s*[ap]\.?m\.?|noon|midnight)[\s,]+$/i;
const ONLY_SIGNS = /^[\s.,;!?)\]]*$/;

type Captures = [phrase: string, ...parts: (string | undefined)[]];
type Around = { before: string; behind: string };
type Rule = [looksLike: string, kind: Slip['kind'], means: (words: Captures, now: Date, around: Around) => Omit<Slip, 'kind' | 'said'> | null];

/** Small, these are also other words: "we may 50 percent". */
const PLAIN_WORD = /^(?:may|mar|march)$/;
const noSuchTime = (said: string, guesses: string[]) => ({ why: `${said} is not a time`, guesses });

const RULES: Rule[] = [
  // Jan 38, on February 30th, Jun 31 2027. In "we may 50 percent" nobody means the month.
  [
    `(${BY})?(${MONTH})\\.?\\s+(\\d{1,3})(?:st|nd|rd|th)?(?:,?\\s*(20\\d{2}))?`,
    'date',
    ([, by, month = '', day = '', year], now, { before, behind }) => {
      const goesOn = !by && !year && !ONLY_SIGNS.test(behind) && !TIME_BEHIND.test(behind);
      // "Dec 100 pushups" is a plan for December.
      if (goesOn && (day.length > 2 || (PLAIN_WORD.test(month) && /\S/.test(before)))) return null;
      return noSuchDay(monthOf(month), Number(day), now, year);
    }
  ],
  // 38 January, the 31st of June
  [
    `(${BY}(?:the\\s+)?)?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})\\.?(?:,?\\s+(20\\d{2}))?`,
    'date',
    ([, by, day, month = '', year], now, { behind }) => {
      if (!by && !year && PLAIN_WORD.test(month)) return null;
      // "Buy 38 dec 24 lights": the number behind the month is the day.
      if (!year && /^\s+\d/.test(behind) && !TIME_BEHIND.test(behind)) return null;
      return noSuchDay(monthOf(month), Number(day), now, year);
    }
  ],
  // 2027-01-38
  [
    `(${BY})?(20\\d{2})-(\\d{2})-(\\d{2})`,
    'date',
    ([, , year, month, day], now) => noSuchNumbers(Number(month), Number(day), now, year)
  ],
  // On 1/38, 13/45/2027, 1/38 at 3pm. Alone it is a share of something or a score: "50/50", "24/7".
  [
    `(${BY})?(\\d{1,2})/(\\d{1,2})(?:/(20\\d{2}|\\d{2}))?`,
    'date',
    ([, by, first, second, year], now, { before, behind }) => {
      const isDate = by || year || TIME_BEHIND.test(behind) || TIME_BEFORE.test(before);
      return isDate && !/^(?:24\/7|50\/50)$/.test(`${first}/${second}`) ? noSuchNumbers(Number(first), Number(second), now, year) : null;
    }
  ],
  // 3:80, at 25:00, 9:75 pm
  [
    '((?:at|@|by|before|around)\\s*)?(\\d{1,2}):(\\d{2})\\s*(?:([ap])\\.?m\\.?)?',
    'time',
    ([phrase, by = '', hours = '', minutes = '', half = ''], _, { before, behind }) => {
      const said = phrase.slice(by.length).trim();
      // "15:30 pm" says it twice, but there is no doubt about it.
      if (readTime(said) || (/p/i.test(half) && readTime(`${hours}:${minutes}`)) || (!by && !half && (NO_CLOCK.test(before) || HAS_FORMAT.test(behind)))) return null;
      return noSuchTime(said, said === '24:00' ? ['00:00'] : timesNear(hours, minutes, half));
    }
  ],
  // 25pm
  [
    '((?:at|@|by|before|around)\\s*)?(\\d{2})\\s*([ap])\\.?m\\.?',
    'time',
    ([phrase, by = '', hours = '', half = '']) =>
      Number(hours) <= 23 ? null : noSuchTime(phrase.slice(by.length).trim(), timesNear(hours, '00', half))
  ]
];
const PATTERNS = RULES.map(([looksLike, kind, means]) => ({ looksLike: pattern(looksLike), kind, means }));

/** What was typed without the small word in front of it. */
const withoutBy = (own: string) => own.replace(new RegExp(`^(?:${BY}|at\\s+|@\\s*|around\\s+)(?:the\\s+)?`, 'i'), '');

function slipsIn(typed: string, now: Date): Found[] {
  const words = hideNames(typed);
  const all = PATTERNS.flatMap(({ looksLike, kind, means }) =>
    [...words.matchAll(looksLike)].flatMap((found): Found[] => {
      const [whole, sign = '', ...parts] = found;
      const from = found.index + sign.length;
      const own = whole.slice(sign.length).trimEnd();
      const place: Place = [from, from + own.length];
      const around = { before: inFrontOf(words, from), behind: words.slice(place[1]) };
      if (UNITS.test(around.behind)) return [];
      const meaning = means([own, ...parts], now, around);
      return meaning ? [{ ...meaning, kind, said: withoutBy(typed.slice(...place)), place }] : [];
    })
  );
  // One of each is enough to ask for: the first.
  const first = (kind: Slip['kind']) => all.filter((slip) => slip.kind === kind).sort((a, b) => a.place[0] - b.place[0]).slice(0, 1);
  return [...first('date'), ...first('time')];
}

/**
 * What to ask about typed words, or null when nothing in them went wrong. Where the words name another day that is
 * there, "Jan 38" is part of what there is to do, and nobody is asked for a day twice. The same goes for a time.
 */
export function readSlips(typed: string, now: Date): SlippedReminder | null {
  const words = typed.replace(/\s+/g, ' ').trim();
  const all = slipsIn(words, now);
  if (all.length === 0) return null;
  const without = (found: Found[]) => takeOut(words, found.map(({ place }) => place));
  const isDayThere = namesDay(without(all), now);
  const isTimeThere = findWhen(without(all), now).time !== null;
  const found = all.filter(({ kind }) => (kind === 'date' ? !isDayThere : !isTimeThere));
  const rest = without(found);
  const title = isOnlyWhen(rest, now) ? '' : readReminder(rest, now).title;
  const isDayAsked = found.some(({ kind }) => kind === 'date');
  // "Friday 3:80" is nothing to do, and nothing to look for either.
  if (found.length === 0 || (!title && !isDayAsked)) return null;
  const read = readReminder(rest || words, now);
  return {
    // "At 3 PM" is for today or tomorrow by itself. Here the day was said, only wrongly.
    read: { ...read, title, date: isDayAsked ? null : read.date },
    slips: found.map(({ place: _, ...slip }) => slip)
  };
}

/**
 * The reminder with a day or a time that somebody pressed. A time without a day is for its next turn, today or
 * tomorrow, as when it is typed.
 */
export function withAnswer(read: ReadReminder, answer: Partial<Pick<ReadReminder, 'date' | 'time'>>, now: Date): ReadReminder {
  const next = { ...read, ...answer };
  if (next.date || next.repeat || !next.time) return next;
  return { ...next, date: toIsoDate(addDays(now, isOver(next.time, now) ? 1 : 0)) };
}
