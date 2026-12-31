import { inFrontOf, isAmount, isFraction, isNone, isOtherThing, type Around } from './notADay';
import { readTime } from './readTime';
import { parseIsoDate, toIsoDate } from './schedule';
import type { RepeatFrequency } from './types';

/**
 * How clear a phrase is.
 * - `clear`: only ever says when ("tomorrow", "on Friday", "at 3pm").
 * - `named`: a day or a time, but it can belong to a thing ("the Friday report", "the 3pm train").
 * - `maybe`: also an ordinary word ("sun", "1/2", "daily").
 */
export type Clarity = 'clear' | 'named' | 'maybe';

interface Meaning {
  date?: string;
  /** 0 for Sunday. Only for the name of a day. */
  weekday?: number;
  /** A date of the calendar. The name of the day beside it says the same once more. */
  isCalendar?: boolean;
  time?: string;
  /** "Morning" gives a time as well, but one with numbers counts before it. */
  about?: string;
  repeat?: RepeatFrequency;
  weeklyDays?: number[];
  clarity: Clarity;
  /** Alone it can also be a plain word. At the end it counts then, but it stays there: "Call mom sun". */
  isWord?: boolean;
  /** It never leaves the words. "3-4pm" says more than can be kept, and "1/2" can be a half. */
  stays?: boolean;
  /** "Mon, Wed and Fri" without "every". Only the first one can be kept, so all the words stay. */
  isList?: boolean;
}

export interface Phrase extends Meaning {
  from: number;
  to: number;
  /** Behind "until": the last day, not the first one. */
  isLast?: boolean;
}

export const MONTH =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
export const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
export const DAY =
  'monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat(?!\\s+nav)|sun';
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const WORKDAYS = [1, 2, 3, 4, 5];
export const PART = 'morning|afternoon|evening|night';
const PARTS: Record<string, string> = {
  morning: '09:00',
  afternoon: '13:00',
  evening: '18:00',
  night: '19:00',
  noon: '12:00',
  midday: '12:00',
  midnight: '00:00'
};
/** These words only say when together with what follows, so they go with it. */
const DUE = 'due\\s+(?:by\\s+|on\\s+)?|by\\s+|before\\s+';
export const BY = `(?:${DUE}|on\\s+)`;
/** What can stand between two days: "mon wed", "Mon/Wed", "Tuesday and Thursday", "Monday to Friday". */
const NEXT = '(?:\\s*[,/&+–—-]\\s*(?:(?:and|or)\\s+)?|\\s+(?:(?:and|or|to|thru|through)\\s+)?)';
const OTHER_DAYS = `(?:${NEXT}(?:${DAY}))*`;
const NTH = '(\\d{1,2})(?:st|nd|rd|th)';
const CLOCK = '(\\d{1,2})(?::(\\d{2}))?\\s*([ap])\\.?m\\.?';
/** "Mon. 3pm". Any other dot is the end of a sentence. */
const DOT = `(?:\\.(?=\\s+(?:(?:at\\s+|@\\s*)?\\d|${PART}|${MONTH})))?`;

const weekdayOf = (name: string) => DAYS.indexOf(name.slice(0, 3).toLowerCase());
const monthOf = (name: string) => MONTHS.indexOf(name.slice(0, 3).toLowerCase());
const partOf = (name: string | undefined) => (name ? { about: PARTS[name.toLowerCase()] } : {});
const pad = (part: number) => String(part).padStart(2, '0');

const inDays = (now: Date, days: number) =>
  toIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));

function clock(hours: string | undefined, minutes: string | undefined, half: string | undefined): string | null {
  if (!hours || !half) return null;
  const isAfternoon = half.toLowerCase() === 'p';
  let hour = Number(hours);
  if (isAfternoon && hour < 12) hour += 12;
  if (!isAfternoon && hour === 12) hour = 0;
  const minute = Number(minutes ?? 0);
  return hour <= 23 && minute <= 59 ? `${pad(hour)}:${pad(minute)}` : null;
}

/** A date without a year is the next one. One that is less than a month ago was meant as a past one. */
function calendarDay(now: Date, month: number, day: number, year?: number): string | null {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const inYear = (wanted: number) => {
    const date = new Date(wanted, month, day);
    return date.getMonth() === month && date.getDate() === day ? date : null;
  };
  let date = inYear(year === undefined ? now.getFullYear() : year < 100 ? year + 2000 : year);
  const isLongAgo = date && today.getTime() - date.getTime() > 30 * 86_400_000;
  if (year === undefined && isLongAgo) date = inYear(now.getFullYear() + 1);
  return date && toIsoDate(date);
}

/** The next 8th, today or later. */
function nextNth(now: Date, day: number): string | null {
  const dates = [0, 1, 2].map((months) => new Date(now.getFullYear(), now.getMonth() + months, day));
  const next = dates.find((date) => date.getDate() === day && toIsoDate(date) >= toIsoDate(now));
  return next ? toIsoDate(next) : null;
}

/** "Friday" is the next one, "this Friday" can be today, "next Friday" is the one of next week. */
function dayNamed(now: Date, weekday: number, before = ''): string {
  let days = (weekday - now.getDay() + 7) % 7;
  if (/next/i.test(before)) days += 7;
  else if (!/\b(?:this|on|by)\b/i.test(before) && days === 0) days = 7;
  return inDays(now, days);
}

/** The days of a list. "Mon, Wed" are two, and "Mon-Fri" are five. */
function daysIn(list: string): number[] {
  const days = new Set<number>();
  let last = 0;
  for (const [, upTo, name] of list.matchAll(new RegExp(`([–—-]|\\b(?:to|thru|through)\\b)?\\s*(${DAY})`, 'gi'))) {
    if (!name) continue;
    const day = weekdayOf(name);
    for (let between = last; upTo && between !== day; between = (between + 1) % 7) days.add(between);
    days.add(day);
    last = day;
  }
  return [...days].sort();
}

/** The five working days have a name of their own, and all seven are every day. */
function everyWeekOn(days: number[]): Pick<Meaning, 'repeat' | 'weeklyDays'> {
  if (days.length === 7) return { repeat: 'daily' };
  return String(days) === String(WORKDAYS) ? { repeat: 'weekdays' } : { repeat: 'weekly', weeklyDays: days };
}

const A_DAY = `(?:${DAY}|today|tomorrow|tmrw|tonight|${PART})`;
/** In front of a time without am or pm: a day belongs to it, also one of the calendar like "Jan 10" and "1/10". */
const BESIDE_A_DAY = new RegExp(`(?:^|[\\s,;:([])(?:${A_DAY}|(?:${MONTH})\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?|\\d{1,2}/\\d{1,2})[\\s,–—-]+$`, 'i');
const DAY_BEHIND = new RegExp(`^[\\s,]+(?:on\\s+)?(?:${A_DAY}|${MONTH})(?![\\p{L}\\p{N}])`, 'iu');
/** "John 3:15", "won 3:10", "in 4:30", "a ratio of 16:10": two numbers with a colon that are no time of day. */
export const NO_CLOCK =
  /\b(?:in|under|within|for|sub|took|lasts?|lasted|won|lost|beat|score[ds]?|ratio|aspect|pace|versions?|tracks?|verses?|chapters?|psalms?|proverbs|genesis|exodus|leviticus|numbers|deuteronomy|joshua|judges|ruth|samuel|kings|chronicles|job|ecclesiastes|isaiah|jeremiah|ezekiel|daniel|matthew|mark|luke|john|acts|romans|corinthians|galatians|ephesians|philippians|colossians|thessalonians|timothy|titus|hebrews|james|peter|jude|revelation|surah|quran|gita)(?:\s+of)?\s+$/i;

export const HAS_FORMAT = /^\s+(?:ratio|scale|model|aspect|format|monitor|screen|display|video|pace|split)(?!\p{L})/iu;

const RHYTHMS: Record<string, RepeatFrequency> = {
  day: 'daily',
  daily: 'daily',
  weekday: 'weekdays',
  weekdays: 'weekdays',
  week: 'weekly',
  weekly: 'weekly',
  month: 'monthly',
  monthly: 'monthly',
  year: 'yearly',
  yearly: 'yearly',
  annually: 'yearly'
};

/** What a phrase looks like, and what it means. It means nothing when there is no such day or time. */
// The whole phrase is always present. An optional group can be absent, even before later captures.
type Captures = [phrase: string, ...parts: (string | undefined)[]];
type Rule = [looksLike: string, means: (words: Captures, now: Date, around: Around) => Meaning | null];

const RULES: Rule[] = [
  // Every Tuesday and Thursday morning, every Mon/Wed/Fri, every Monday to Friday
  [
    `(?:every|each)\\s+((?:${DAY})${OTHER_DAYS})(?:\\s+(${PART}))?(?!\\s+(?:the\\s+)?${NTH})`,
    ([, list, part], _, { behind }) => {
      if (!list) return null;
      // Every Friday sun cream for Mia
      const isThing = !part && list.length > 3 && isOtherThing(list.slice(-3), behind);
      const days = daysIn(isThing ? list.slice(0, -3) : list);
      return { ...everyWeekOn(days), ...partOf(part), clarity: 'clear', stays: isThing };
    }
  ],
  [`(?:every|each)\\s+(${PART})`, ([, part]) => ({ repeat: 'daily', ...partOf(part), clarity: 'clear' })],
  [
    '(?:every|each)\\s+(weekday|day|week|month|year)',
    ([, unit]) => unit ? { repeat: RHYTHMS[unit.toLowerCase()], clarity: 'clear' } : null
  ],
  ['on\\s+weekdays', () => ({ repeat: 'weekdays', clarity: 'clear' })],
  ['weekdays', () => ({ repeat: 'weekdays', clarity: 'named' })],
  [
    'daily|weekly|monthly|yearly|annually',
    ([word]) => ({ repeat: RHYTHMS[word.toLowerCase()], clarity: 'maybe' })
  ],
  // In 20 minutes
  [
    'in\\s+(\\d{1,3})\\s*(min(?:ute)?s?|hr?s?|hours?|days?)',
    ([, amount, unit], now) => {
      const count = Number(amount);
      if (!count || !unit) return null;
      if (/^d/i.test(unit)) return { date: inDays(now, count), clarity: 'clear' };
      const then = new Date(now.getTime() + count * (/^h/i.test(unit) ? 3_600_000 : 60_000));
      return { date: toIsoDate(then), time: `${pad(then.getHours())}:${pad(then.getMinutes())}`, clarity: 'clear' };
    }
  ],
  // Tomorrow evening. Nobody says "on tomorrow", so an "on" there goes with the verb: "turn the heating on".
  [`(?:${DUE})?(?:the\\s+)?day\\s+after\\s+tomorrow`, (_, now) => ({ date: inDays(now, 2), clarity: 'clear' })],
  [
    `(?:${DUE})?(today|tomorrow|tmrw|tmw)(?:\\s+(${PART}))?`,
    ([, day, part], now) => day ? { date: inDays(now, /today/i.test(day) ? 0 : 1), ...partOf(part), clarity: 'clear' } : null
  ],
  [`(?:${DUE})?tonight`, (_, now) => ({ date: inDays(now, 0), about: PARTS.night, clarity: 'clear' })],
  [
    `(?:${DUE})?this\\s+weekend`,
    (_, now) => ({ date: inDays(now, now.getDay() === 0 ? 0 : 6 - now.getDay()), clarity: 'clear' })
  ],
  [`(?:${DUE})?next\\s+week`, (_, now) => ({ date: inDays(now, 7), clarity: 'clear' })],
  // On Friday, next Friday evening, fri, Monday-Friday
  [
    `(${BY}?(?:(?:this|next)\\s+)?)(${DAY})${DOT}(${OTHER_DAYS})(?:\\s+(${PART}))?(?!\\s+(?:the\\s+)?${NTH})`,
    ([, before, name, others, part], now, { behind }) => {
      if (!name) return null;
      const isAlone = !others && !part;
      if (isAlone && isOtherThing(name, behind)) return null;
      const isSun = isAlone && /^sun$/i.test(name);
      const isExam = isAlone && name === 'SAT';
      return {
        date: dayNamed(now, weekdayOf(name), before),
        weekday: weekdayOf(name),
        ...partOf(part),
        clarity: isExam || (isSun && (!before || name === 'sun')) ? 'maybe' : before ? 'clear' : 'named',
        isWord: !before && (isExam || (isSun && name === 'sun')),
        isList: Boolean(others)
      };
    }
  ],
  // Friday the 8th. When the next 8th is no Friday, it is the name of something, and so is Friday the 13th.
  [
    `${BY}?(${DAY})\\s+(?:the\\s+)?${NTH}(?:\\s+(?:of\\s+)?(${MONTH}))?`,
    ([, name, number, month], now) => {
      if (!name) return null;
      const day = Number(number);
      const date = month ? calendarDay(now, monthOf(month), day) : nextNth(now, day);
      if (!date || parseIsoDate(date).getDay() !== weekdayOf(name)) return null;
      return { date, isCalendar: true, clarity: 'named', stays: day === 13 && weekdayOf(name) === 5 };
    }
  ],
  // Dates
  [
    `(${BY})?(20\\d{2})-(\\d{2})-(\\d{2})`,
    ([, before, year, month, day], now) => {
      const date = calendarDay(now, Number(month) - 1, Number(day), Number(year));
      return date ? { date, isCalendar: true, clarity: before ? 'clear' : 'named' } : null;
    }
  ],
  [
    `(${BY})?(${MONTH})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d{2}))?`,
    ([, before, month, day, year], now) => {
      if (!month) return null;
      const date = calendarDay(now, monthOf(month), Number(day), year ? Number(year) : undefined);
      return date ? { date, isCalendar: true, clarity: before ? 'clear' : 'named' } : null;
    }
  ],
  [
    `(${BY})?(\\d{1,2})/(\\d{1,2})(?:/(20\\d{2}|\\d{2}))?`,
    ([, before, month, day, year], now, around) => {
      const date = calendarDay(now, Number(month) - 1, Number(day), year ? Number(year) : undefined);
      const isPart = !year && isFraction(`${month}/${day}`);
      if (!date || (isPart && isAmount(Boolean(before), around))) return null;
      if (isPart && !before) return { date, isCalendar: true, clarity: 'maybe', stays: true };
      return { date, isCalendar: true, clarity: before ? 'clear' : 'named' };
    }
  ],
  // On 15 January, 15th of Jan 2027. "2 mar" alone can be anything, and so can "5 may".
  [
    `(${BY})?(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?(${MONTH})\\.?(?:,?\\s+(20\\d{2}))?`,
    ([, before, day, month, year], now, { behind }) => {
      if (!month || (!year && /^\s+\d{1,2}(?:st|nd|rd|th)?(?![\d:/]|\s*[ap]\.?m)/i.test(behind))) return null;
      const date = calendarDay(now, monthOf(month), Number(day), year ? Number(year) : undefined);
      const isPlainWord = !before && !year && /^(?:may|mar|march)$/.test(month);
      return date ? { date, isCalendar: true, clarity: before ? 'clear' : isPlainWord ? 'maybe' : 'named' } : null;
    }
  ],
  // Times. From five to six it begins at five.
  [
    `(?:from\\s+)?(\\d{1,2})(?::(\\d{2}))?\\s*(?:([ap])\\.?m\\.?)?\\s*[-–—]\\s*${CLOCK}`,
    ([, hours, minutes, half, endHours, endMinutes, endHalf]) => {
      const start = clock(hours, minutes, half ?? endHalf);
      const end = clock(endHours, endMinutes, endHalf);
      // From eleven to one in the afternoon.
      const time = start && end && !half && start > end ? clock(hours, minutes, 'a') : start;
      return time && end ? { time, clarity: 'named', stays: true } : null;
    }
  ],
  [
    `((?:at|@|by|before|around)\\s*)?${CLOCK}`,
    ([, before, hours, minutes, half]) => {
      const time = clock(hours, minutes, half);
      return time ? { time, clarity: before ? 'clear' : 'named' } : null;
    }
  ],
  // 3:30 without am or pm, as it stands on a clock. One like 3:16 is as often a verse or a score, so it needs its day.
  [
    '((?:at|@|by|before|around)\\s*)?(\\d{1,2}:[0-5]\\d)(?!\\s*[ap]\\.?m)',
    ([, word, digits], _, { before, behind }) => {
      const time = readTime(digits ?? '');
      if (!time || NO_CLOCK.test(before) || HAS_FORMAT.test(behind)) return null;
      const isRound = /[05]$/.test(digits!);
      if (word) return { time, clarity: 'clear' };
      if (!isRound && !BESIDE_A_DAY.test(before) && !DAY_BEHIND.test(behind)) return null;
      return { time, clarity: isRound ? 'named' : 'maybe' };
    }
  ],
  [`(?:in\\s+(?:the\\s+)?|this\\s+|by\\s+)(${PART})`, ([, part]) => ({ ...partOf(part), clarity: 'clear' })],
  // Call mom evening
  ['morning|afternoon|evening', ([part]) => ({ ...partOf(part), clarity: 'maybe', isWord: true })],
  // "High Noon" is a film, and a midnight snack is no time.
  [
    '((?:at|by|before|around|high)\\s+)?(noon|midday|midnight)',
    ([, before = '', part]) => {
      if (!part || /high/i.test(before)) return null;
      const clarity = before ? 'clear' : /midnight/i.test(part) ? 'maybe' : 'named';
      return { time: PARTS[part.toLowerCase()], clarity };
    }
  ]
];

/**
 * A phrase stands for itself: not inside a longer word, "monday.com", "Friday's" or "3pm-ish". Another
 * one can follow at once, as in "Jan 10-14" or "today/tomorrow".
 */
const OTHER = `(?:${DAY}|${MONTH}|today|tomorrow|tonight|noon|midnight)(?![\\p{L}\\p{N}])`;
const ENDS = `(?![\\p{L}\\p{N}_@#&=%+]|['’.]\\p{L}|[.:]\\p{N}|-(?!\\d|${OTHER})|/(?!\\d{1,2}(?::\\d{2})?\\s*[ap]\\.?m|${OTHER}))`;
const PATTERNS = RULES.map(([looksLike, means]) => ({
  looksLike: new RegExp(`(^|[\\s,;:([])(?:${looksLike})${ENDS}`, 'giu'),
  means
}));

const IS_LAST = /\b(?:until|till?|through)\s+$/i;

/** Every phrase that can say when, in the order of the words. Whether it does is up to `findWhen`. */
export function phrasesIn(words: string, now: Date): Phrase[] {
  const all: (Phrase & { isNone: boolean })[] = [];
  for (const { looksLike, means } of PATTERNS) {
    for (const found of words.matchAll(looksLike)) {
      const [whole, sign = '', ...parts] = found;
      const own = whole.slice(sign.length);
      const from = found.index + sign.length;
      const to = from + own.length;
      const around = { before: inFrontOf(words, from), behind: words.slice(to) };
      const meaning = means([own, ...parts], now, around);
      if (!meaning) continue;
      const is = { time: Boolean(meaning.time), dayName: meaning.weekday !== undefined && meaning.clarity !== 'clear' };
      all.push({ ...meaning, from, to, isLast: IS_LAST.test(around.before), isNone: isNone(own, is, around) });
    }
  }
  // Of two that lie on each other, the first and longer one is meant. So nothing is left of "last Friday evening".
  let end = 0;
  return all
    .sort((a, b) => a.from - b.from || b.to - a.to)
    .filter((phrase) => {
      if (phrase.from < end) return false;
      end = phrase.to;
      return !phrase.isNone;
    });
}
