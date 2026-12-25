import type { RepeatFrequency } from './types';
import { DAY, hideNames, PART, phrasesIn, type Clarity, type Phrase } from './whenPhrases';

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

/** After one of these, a day belongs to the words before it: "the Friday report", "tickets for Friday". */
const BELONGS =
  /(?:^|[\s(])(?:the|an?|some|any|no|my|our|your|his|her|its|their|good|of|for|from|with|without|to|and|or|&|in|under|about|re|regarding|if|that|than|until|till|since|after|like|is|are|was)\s+$/i;
/** "Every morning and evening": the words go on with more than can be kept. */
const GOES_ON = new RegExp(
  `^\\s*(?:and|or|&|to|[-–])\\s+(?:(?:in\\s+the|at|on)\\s+)?(?:(?:${PART}|${DAY}|noon|midnight)(?![\\p{L}\\p{N}])|\\d{1,2}(?::\\d{2})?\\s*(?:[ap]\\.?m|[,.;!?)]|$))`,
  'iu'
);
const ONLY_SIGNS = /^[\s.,;!?)\]…]*$/;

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
