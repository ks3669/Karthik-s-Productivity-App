import { toIsoDate } from './schedule';
import type { RepeatFrequency } from './types';

/** Where some of the words stand: from this letter up to that one. */
export type Place = readonly [from: number, to: number];

/** What the words say about when, and where they say it. */
export interface When {
  date: string | null;
  time: string | null;
  repeat: RepeatFrequency;
  weeklyDays?: number[];
  /** What to take out of the words, because the schedule says it now. Everything else is the title. */
  places: Place[];
}

/**
 * How clear a phrase is.
 * - `clear`: only ever says when ("tomorrow", "on Friday", "at 3pm").
 * - `named`: a day or a time, but it can belong to a thing ("the Friday report", "the 3pm train").
 * - `maybe`: also an ordinary word ("sun", "3/4", "daily").
 */
type Clarity = 'clear' | 'named' | 'maybe';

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
  /** Not even at the end of a sentence. It needs a time beside it. */
  needsTime?: boolean;
  /** "From five to six" says more than can be kept, so it stays in the words. */
  isRange?: boolean;
}

interface Phrase extends Meaning {
  from: number;
  to: number;
  /** Behind "until": the last day, not the first one. */
  isLast?: boolean;
}

const MONTH =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?';
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const DAY =
  'monday|tuesday|wednesday|thursday|friday|saturday|sunday|mon|tues?|wed|thu(?:rs?)?|fri|sat|sun';
const DAYS = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
const PART = 'morning|afternoon|evening|night';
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
const BY = '(?:due\\s+(?:by\\s+|on\\s+)?|by\\s+|on\\s+|before\\s+)';
const CLOCK = '(\\d{1,2})(?::(\\d{2}))?\\s*([ap])\\.?m\\.?';
/** "Mon. 3pm". Any other dot is the end of a sentence. */
const DOT = `(?:\\.(?=\\s+(?:(?:at\\s+|@\\s*)?\\d|${PART}|${MONTH})))?`;

const weekdayOf = (name: string) => DAYS.indexOf(name.slice(0, 3).toLowerCase());
const partOf = (name: string | undefined) => (name ? { about: PARTS[name.toLowerCase()] } : {});
const pad = (part: number) => String(part).padStart(2, '0');

const inDays = (now: Date, days: number) =>
  toIsoDate(new Date(now.getFullYear(), now.getMonth(), now.getDate() + days));

function clock(hours: string, minutes: string | undefined, half: string): string | null {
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

/** "Friday" is the next one, "this Friday" can be today, "next Friday" is the one of next week. */
function dayNamed(now: Date, weekday: number, before = ''): string {
  let days = (weekday - now.getDay() + 7) % 7;
  if (/next/i.test(before)) days += 7;
  else if (!/\b(?:this|on|by)\b/i.test(before) && days === 0) days = 7;
  return inDays(now, days);
}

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
type Rule = [looksLike: string, means: (words: string[], now: Date) => Meaning | null];

const RULES: Rule[] = [
  // Every Tuesday and Thursday morning
  [
    `every\\s+(${DAY})((?:\\s*(?:,|and|&)\\s*(?:${DAY}))*)(?:\\s+(${PART}))?`,
    ([, first, others, part]) => ({
      repeat: 'weekly',
      weeklyDays: [...new Set([first, ...(others.match(new RegExp(DAY, 'gi')) ?? [])].map(weekdayOf))].sort(),
      ...partOf(part),
      clarity: 'clear'
    })
  ],
  [`(?:every|each)\\s+(${PART})`, ([, part]) => ({ repeat: 'daily', ...partOf(part), clarity: 'clear' })],
  [
    'every\\s+(weekday|day|week|month|year)',
    ([, unit]) => ({ repeat: RHYTHMS[unit.toLowerCase()], clarity: 'clear' })
  ],
  ['on\\s+weekdays', () => ({ repeat: 'weekdays', clarity: 'clear' })],
  [
    'weekdays|daily|weekly|monthly|yearly|annually',
    ([word]) => ({ repeat: RHYTHMS[word.toLowerCase()], clarity: 'maybe' })
  ],
  // In 20 minutes
  [
    'in\\s+(\\d{1,3})\\s*(min(?:ute)?s?|hr?s?|hours?|days?)',
    ([, amount, unit], now) => {
      const count = Number(amount);
      if (!count) return null;
      if (/^d/i.test(unit)) return { date: inDays(now, count), clarity: 'clear' };
      const then = new Date(now.getTime() + count * (/^h/i.test(unit) ? 3_600_000 : 60_000));
      return { date: toIsoDate(then), time: `${pad(then.getHours())}:${pad(then.getMinutes())}`, clarity: 'clear' };
    }
  ],
  // Tomorrow evening
  [`${BY}?(?:the\\s+)?day\\s+after\\s+tomorrow`, (_, now) => ({ date: inDays(now, 2), clarity: 'clear' })],
  [
    `${BY}?(today|tomorrow|tmrw|tmw)(?:\\s+(${PART}))?`,
    ([, day, part], now) => ({ date: inDays(now, /today/i.test(day) ? 0 : 1), ...partOf(part), clarity: 'clear' })
  ],
  [`${BY}?tonight`, (_, now) => ({ date: inDays(now, 0), about: PARTS.night, clarity: 'clear' })],
  [
    `${BY}?this\\s+weekend`,
    (_, now) => ({ date: inDays(now, now.getDay() === 0 ? 0 : 6 - now.getDay()), clarity: 'clear' })
  ],
  [`${BY}?next\\s+week`, (_, now) => ({ date: inDays(now, 7), clarity: 'clear' })],
  // The 13th is a Friday only now and then, so "Friday the 13th" is the name of something.
  [
    `(${BY}?(?:(?:this|next)\\s+)?)(${DAY})${DOT}(?:\\s+(${PART}))?(?!\\s+(?:the\\s+)?\\d{1,2}(?:st|nd|rd|th))`,
    ([, before, name, part], now) => {
      const isShort = !/day$/i.test(name);
      return {
        date: dayNamed(now, weekdayOf(name), before),
        weekday: weekdayOf(name),
        ...partOf(part),
        // Something can lie on sun, too.
        clarity: before ? (name === 'sun' ? 'named' : 'clear') : isShort ? 'maybe' : 'named',
        // "Get some sun", and the exam with the name SAT.
        needsTime: name === 'sun' || name === 'SAT'
      };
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
      const index = MONTHS.indexOf(month.slice(0, 3).toLowerCase());
      const date = calendarDay(now, index, Number(day), year ? Number(year) : undefined);
      return date ? { date, isCalendar: true, clarity: before ? 'clear' : 'named' } : null;
    }
  ],
  [
    `(${BY})?(\\d{1,2})/(\\d{1,2})(?:/(20\\d{2}|\\d{2}))?`,
    ([, before, month, day, year], now) => {
      const date = calendarDay(now, Number(month) - 1, Number(day), year ? Number(year) : undefined);
      return date ? { date, isCalendar: true, clarity: before ? 'clear' : year ? 'named' : 'maybe' } : null;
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
      return time && end ? { time, clarity: 'named', isRange: true } : null;
    }
  ],
  [
    `((?:at|@|by|before|around)\\s*)?${CLOCK}`,
    ([, before, hours, minutes, half]) => {
      const time = clock(hours, minutes, half);
      return time ? { time, clarity: before ? 'clear' : 'named' } : null;
    }
  ],
  [`(?:in\\s+the|this)\\s+(${PART})`, ([, part]) => ({ ...partOf(part), clarity: 'clear' })],
  [
    '((?:at|by|before|around)\\s+)?(noon|midday|midnight)',
    ([, before, part]) => ({ ...partOf(part), clarity: before ? 'clear' : 'maybe' })
  ]
];

/** A phrase stands for itself: not inside a longer word, "monday.com", "Friday's" or "Monday-Friday". */
const PATTERNS = RULES.map(([looksLike, means]) => ({
  looksLike: new RegExp(`(^|[\\s,;:([])(?:${looksLike})(?![\\p{L}\\p{N}_/@#&=%+-]|['’.]\\p{L}|[.:]\\p{N})`, 'giu'),
  means
}));

const hidden = (name: string) => '_'.repeat(name.length);

/**
 * The name of a link, an address or something in quotation marks is never a day. Addresses are looked for
 * word by word: a pattern for the whole line would try every letter of a very long word as a beginning.
 */
const hideNames = (words: string) =>
  words
    .replace(/\S+/g, (word) => (/^[^@]+@./.test(word) ? hidden(word) : word))
    .replace(/(?:https?:\/\/|www\.)\S+/gi, hidden)
    // Not the sign for inches, as in 5" pipe.
    .replace(/(^|[\s(])("[^"]*"|“[^“”]*”)/g, (_, before: string, name: string) => before + hidden(name));

/** After one of these, a day belongs to the words before it: "the Friday report", "tickets for Friday". */
const BELONGS =
  /(?:^|[\s(])(?:the|an?|some|any|no|my|our|your|his|her|its|their|good|of|for|from|with|without|to|and|or|&|in|under|about|re|regarding|if|that|than|until|till|since|after|like|is|are|was)\s+$/i;
/** "3/4" is no day after one of these. */
const COUNTS_THINGS = /\b(?:chapters?|pages?|parts?|steps?|units?|lessons?|sections?|sizes?|numbers?|no\.)\s+$/i;
const IS_OVER = /\b(?:last|past)\s+$/i;
const IS_LAST = /\b(?:until|till?|through)\s+$/i;
/** Days with a name of their own come once a year. "Black Friday" is not the Friday of this week. */
const HAS_NAME = /\b(?:black|cyber|good|easter|ash|palm|super|fat|holy)\s+$/i;
/** "Every morning and evening": the words go on with more than can be kept. */
const GOES_ON = new RegExp(
  `^\\s*(?:and|or|&|to|[-–])\\s+(?:(?:in\\s+the|at|on)\\s+)?(?:(?:${PART}|${DAY}|noon|midnight)(?![\\p{L}\\p{N}])|\\d{1,2}(?::\\d{2})?\\s*(?:[ap]\\.?m|[,.;!?)]|$))`,
  'iu'
);
const ONLY_SIGNS = /^[\s.,;!?)\]…]*$/;

function phrasesIn(words: string, now: Date): Phrase[] {
  const all: Phrase[] = [];
  for (const { looksLike, means } of PATTERNS) {
    for (const found of words.matchAll(looksLike)) {
      const [whole, before, ...parts] = found;
      const from = found.index + before.length;
      const inFront = words.slice(0, from);
      const meaning = means([whole.slice(before.length), ...parts], now);
      if (!meaning || IS_OVER.test(inFront)) continue;
      if (meaning.weekday !== undefined && meaning.clarity !== 'clear' && HAS_NAME.test(inFront)) continue;
      if (meaning.isCalendar && meaning.clarity === 'maybe' && COUNTS_THINGS.test(inFront)) continue;
      all.push({ ...meaning, from, to: found.index + whole.length, isLast: IS_LAST.test(inFront) });
    }
  }
  // Of two that lie on each other, the first and longer one is meant.
  let end = 0;
  return all
    .sort((a, b) => a.from - b.from || b.to - a.to)
    .filter((phrase) => {
      if (phrase.from < end) return false;
      end = phrase.to;
      return true;
    });
}

/** "Sat" beside "Jan 2" is no second day when that is a Saturday. */
const isSameDay = (one: Phrase, other: Phrase) =>
  one.date === other.date ||
  Boolean(other.isCalendar && one.weekday === new Date(`${other.date}T12:00`).getDay());

/** Phrases that stand side by side, as in "tomorrow, 3pm". They make each other clear. */
function runsOf(phrases: Phrase[], words: string): Phrase[][] {
  const runs: Phrase[][] = [];
  for (const phrase of phrases) {
    const run = runs.at(-1);
    if (run && /^[\s,]*$/.test(words.slice(run[run.length - 1].to, phrase.from))) run.push(phrase);
    else runs.push([phrase]);
  }
  return runs
    .map((run) =>
      run.filter((phrase) => {
        if (phrase.clarity !== 'maybe') return true;
        const others = run.filter((other) => other !== phrase);
        if (phrase.date && others.some((other) => other.date && !isSameDay(phrase, other))) return false;
        return !phrase.needsTime || others.some(({ date, time, about }) => date || time || about);
      })
    )
    .filter((run) => run.length > 0);
}

/**
 * Finds the day, the time and the rhythm in typed words. It is the only place that knows how they look,
 * and it says where they stand, so that the title is the words without exactly these letters.
 *
 * In doubt a word stays in the title. A day in the middle of other words counts, but stays there. A word
 * that is also an ordinary one only counts beside another phrase, after "on", or at the end. A question
 * stays whole, because its day belongs to what is asked.
 */
export function findWhen(typed: string, now: Date): When {
  const words = hideNames(typed);
  const counted: Phrase[] = [];
  const places: Place[] = [];
  let goesOn = false;
  const end = urgentAt(words)?.[0] ?? words.length;

  for (const run of runsOf(phrasesIn(words, now), words)) {
    const [from, to] = [run[0].from, run[run.length - 1].to];
    const before = words.slice(0, from);
    const after = words.slice(to, Math.max(to, end));
    const belongs = BELONGS.test(before);
    const isAtEdge = ONLY_SIGNS.test(after) || (/^[\s([]*$/.test(before) && /^\s*(?:[:,;–—]|-\s)/.test(after));
    const isAlone = run.length === 1;
    if (isAlone && run[0].clarity === 'maybe' && (belongs || !isAtEdge)) continue;
    counted.push(...run);
    if (belongs || (isAlone && run[0].clarity !== 'clear' && !isAtEdge)) continue;
    goesOn ||= GOES_ON.test(words.slice(to));
    // "Tomorrow 3-4pm": the day goes, and how long it takes stays.
    let start = 0;
    for (let i = 0; i <= run.length; i++) {
      if (i < run.length && !run[i].isRange) continue;
      if (i > start) places.push([run[start].from, run[i - 1].to]);
      start = i + 1;
    }
  }

  const inOrder = (phrases: Phrase[]) =>
    phrases.sort((a, b) => ORDER.indexOf(a.clarity) - ORDER.indexOf(b.clarity) || Number(!!b.isCalendar) - Number(!!a.isCalendar));
  const rhythms = counted.filter(({ repeat }) => repeat);
  // "Every Monday until Jan 5" begins on a Monday and not on Jan 5.
  const days = inOrder(counted.filter(({ date, isLast }) => date && !(isLast && rhythms.length > 0)));
  const times = inOrder(counted.filter(({ time }) => time));
  const parts = counted.filter(({ about }) => about);
  // Only one day, one time and one rhythm can be kept. When the words name more, they stay whole.
  const isMore =
    goesOn ||
    days.some((day) => !isSameDay(day, days[0])) ||
    times.some(({ time }) => time !== times[0].time) ||
    (times.length === 0 && parts.some(({ about }) => about !== parts[0].about)) ||
    rhythms.some(({ repeat }) => repeat !== rhythms[0].repeat);

  return {
    date: days[0]?.date ?? null,
    time: times[0]?.time ?? parts[0]?.about ?? null,
    repeat: rhythms[0]?.repeat ?? 'none',
    ...(rhythms[0]?.weeklyDays && { weeklyDays: rhythms[0].weeklyDays }),
    places: isMore || /\?\s*$/.test(words) ? [] : places
  };
}

const ORDER: Clarity[] = ['clear', 'named', 'maybe'];

/** Where "urgent" stands when it is only a mark: in front with a colon, or behind everything. */
export function urgentAt(words: string): Place | null {
  const [front] = /^\s*(?:urgent|asap)\s*[:!]\s*/i.exec(words) ?? [];
  if (front) return [0, front.length];
  const behind = /(?:urgent|asap)[)!.\s]*$/i.exec(words);
  const from = behind ? signsBefore(words, behind.index) : 0;
  // Not alone, and not the end of a longer word.
  if (!behind || from === 0 || from === behind.index) return null;
  const isSentence = /(?:^|\s)(?:is|are|was|it['’]s|not|very|so|really|the|an?|if|most|more|less|as|and|or)$/i;
  return isSentence.test(words.slice(0, from)) ? null : [from, words.length];
}

/** Where the signs in front of this letter begin. One by one, because a pattern is slow with a long divider. */
function signsBefore(words: string, end: number): number {
  let from = end;
  while (from > 0 && /[\s,;:([–—-]/.test(words[from - 1])) from -= 1;
  return from;
}

/** The words without what stands in these places. Everything else stays letter for letter. */
export function takeOut(words: string, places: readonly Place[]): string {
  let kept = words;
  for (const [from, to] of [...places].sort((a, b) => b[0] - a[0])) {
    let before = kept.slice(0, from).trimEnd();
    let after = kept.slice(to);
    if (/[([]$/.test(before) && /^[)\]]/.test(after)) [before, after] = [before.slice(0, -1).trimEnd(), after.slice(1)];
    const isBeginning = /^$|[([]$/.test(before);
    // A comma or a colon that only led to these words has nothing to lead to any more.
    if (isBeginning) after = after.replace(/^[\s,;:–—-]+/, '');
    else if (/^\s*(?:[,;:.!?)\]]|$)/.test(after)) before = before.slice(0, signsBefore(before, before.length));
    const isJoined = isBeginning || !after || /^[\s,.;:!?)\]]/.test(after);
    kept = before + (isJoined ? '' : ' ') + after;
  }
  return kept.trim();
}
