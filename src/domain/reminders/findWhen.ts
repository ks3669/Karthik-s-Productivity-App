import { onItsFirstDay } from './choosing';
import { GOES_WITH, hideNames, inFrontOf, LEFT_OUT } from './notADay';
import { parseIsoDate } from './schedule';
import type { RepeatFrequency } from './types';
import { DAY, MONTH, PART, phrasesIn, type Clarity, type Phrase } from './whenPhrases';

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

type Run = [Phrase, ...Phrase[]];

/** A phrase that says when, and what becomes of its words. */
interface Counted extends Phrase {
  /** It belongs to other words: "the Friday report", "before Friday". Then it counts after the ones that do not. */
  belongs: boolean;
  /** Its words leave the title, as long as the schedule says the same. */
  leaves: boolean;
  /** The ones it stands side by side with, and itself. */
  run: Run;
}

/** After one of these comes a thing: "the Friday report", "some sun", "my weekly planner". */
const A_THING =
  /(?:^|[\s(])(?:the|an?|some|any|no|more|enough|my|our|your|his|her|its|their|that|these|those|good|of|in|under|with|without|like|than)\s+$/i;
/** These need the day that follows them: "tickets for Friday", "rent is due Friday". */
const NEEDS_IT =
  /(?:^|[\s(])(?:for|from|to|and|or|but|then|&|about|re|regarding|if|until|till|through|since|after|before|by|on|at|around|between|is|are|was|be|every|each|other|first|second|third|only|not)\s+$/i;
/** What somebody buys, reads or watches has such a name: "buy evening dress", "read Daily Mail". */
const TAKES_A_THING = /\b(?:buy|get|order|find|return|read|watch|wear|bring|pack|cancel)\s+$/i;
/** "Stop by tomorrow", "turn the heating on Friday": the small word can go with the verb. */
const STOPS_BY = /\b(?:stop|drop|swing|come|pass)\s+$/i;
const TURNS_ON = /\b(?:turn|switch|put)\s+(?:(?!(?:in|off|up|down|over|out|on|away|back)\s)\S+\s+){1,4}$/i;
/** An alert on Friday is too late for "before Friday", so the title has to say it, with all that follows it. */
const IS_BORDER = /^before/i;
/** "Every morning and evening", "every day except Sunday": the words go on with more than can be kept. */
const GOES_ON = new RegExp(
  `^\\s*,?\\s*(?:and|or|&|to|thru|through|[-–]|but|${LEFT_OUT})\\s+(?:(?:in\\s+the|at|on|by)\\s+)?(?:(?:${PART}|(?:${DAY})s?|${MONTH}|noon|midnight|today|tomorrow|tonight)(?![\\p{L}\\p{N}])|\\d{1,2}(?:[:/]\\d{1,2})?\\s*(?:[ap]\\.?m|[,.;!?)]|$))`,
  'iu'
);
const ONLY_SIGNS = /^[\s.,;!?)\]…]*$/;
/** Between two phrases that belong together: "tomorrow, 3pm", "Jan 10 - 3pm". */
const SIDE_BY_SIDE = /^[\s,]*(?:[-–—][\s,]+)?$/;

/** "Sat" beside "Jan 2" is no second day when that is a Saturday. */
const isSameDay = (one: Phrase, other: Phrase) =>
  one.date === other.date || (!!other.isCalendar && one.weekday === parseIsoDate(other.date!).getDay());

const lastIn = (run: Run) => run.at(-1) ?? run[0];

/** Phrases that stand side by side. They make each other clear. With another day or a border something new begins. */
function runsOf(phrases: Phrase[], words: string): Run[] {
  const runs: Run[] = [];
  let day: Phrase | undefined;
  for (const phrase of phrases) {
    const run = runs.at(-1);
    const isBeside = run && SIDE_BY_SIDE.test(words.slice(lastIn(run).to, phrase.from));
    const isOtherDay = day && phrase.date && !isSameDay(day, phrase) && !isSameDay(phrase, day);
    if (isBeside && !isOtherDay && !IS_BORDER.test(words.slice(phrase.from, phrase.to))) {
      run.push(phrase);
    } else {
      runs.push([phrase]);
      day = undefined;
    }
    // The date of the calendar is the exact one.
    if (phrase.date && (!day || phrase.isCalendar)) day = phrase;
  }
  return runs;
}

/** How some phrases side by side stand in the words. */
function placeOf(run: Run, words: string, end: number) {
  const { from } = run[0];
  const { to } = lastIn(run);
  const before = inFrontOf(words, from);
  const after = words.slice(to, Math.max(to, end));
  const own = words.slice(from, to);
  const isThing = A_THING.test(before);
  const goesWithVerb = (/^by\s/i.test(own) && STOPS_BY.test(before)) || (/^on\s/i.test(own) && TURNS_ON.test(before));
  return {
    /** One of them only says when, so the ordinary words beside it do too. */
    isClear: run.some(({ clarity }) => clarity !== 'maybe'),
    isThing,
    belongs: isThing || NEEDS_IT.test(before) || goesWithVerb || IS_BORDER.test(own),
    isAtEnd: ONLY_SIGNS.test(after),
    // "Friday: call mom", and "remind me Friday to call mom".
    isLabel:
      (/^[\s([]*$/.test(words.slice(0, from)) && /^\s*(?:[:,;–—]|-\s)/.test(after)) ||
      (/^\s*remind\s+me\s+$/i.test(words.slice(0, from)) && /^\s*(?:to|that|about)\s/i.test(after))
  };
}

/** Whether a word that is also an ordinary one says when here. */
function isMeant(phrase: Phrase, run: Phrase[], place: ReturnType<typeof placeOf>, words: string): boolean {
  if (phrase.clarity !== 'maybe') return true;
  if (place.isThing && phrase === run[0]) return false;
  if (place.isClear || place.isLabel || (place.isAtEnd && phrase === run[run.length - 1])) return true;
  // A midnight snack is no time. "Evening pills" and "weekly review" say when and have it in their name.
  if (phrase.time) return false;
  if (GOES_WITH.test(words.slice(phrase.to))) return true;
  return !TAKES_A_THING.test(inFrontOf(words, phrase.from)) && (!!phrase.date || !place.belongs);
}

/** "Watch Freaky Friday", "Listen to Blue Monday". */
const WATCHES_A_NAME = /\b(?:[Ww]atch|[Rr]ead|[Ll]isten\s+to)\s+(?:\p{Lu}\S*\s+)+$/u;

/** "Tomorrow Never Dies", "The Day After Tomorrow": capital letters in the middle of a sentence are a name. */
function isName({ from, to }: Phrase, words: string): boolean {
  const own = words.slice(from, to);
  const before = inFrontOf(words, from);
  if (/Day\s+After/.test(own)) return true;
  if (!/^\p{Lu}/u.test(own) || !/\S/.test(before)) return false;
  return /^\s+\p{Lu}/u.test(words.slice(to)) || WATCHES_A_NAME.test(before);
}

/** Whether the words of a phrase that counts leave the title. In doubt they stay. */
function isToLeave(phrase: Phrase, run: Phrase[], place: ReturnType<typeof placeOf>, words: string): boolean {
  const isCutOut = /^(?:[/-]|[–—]\d)/.test(words.slice(phrase.to));
  if (place.belongs || phrase.stays || phrase.isList || isCutOut) return false;
  if (run.length === 1 && isName(phrase, words)) return false;
  if (phrase.clarity === 'clear' || place.isLabel) return true;
  const isBesideOther = run.length > 1 && (phrase.clarity === 'named' || place.isClear);
  return isBesideOther || (place.isAtEnd && phrase === run[run.length - 1] && !phrase.isWord);
}

/** The phrases that count. Without one that does not, the others can stand differently, so they are asked again. */
function countedIn(phrases: Phrase[], words: string, end: number): Counted[] {
  const counted = runsOf(phrases, words).flatMap((run) => {
    const place = placeOf(run, words, end);
    return run
      .filter((phrase) => isMeant(phrase, run, place, words))
      .map((phrase) => ({ ...phrase, run, belongs: place.belongs, leaves: isToLeave(phrase, run, place, words) }));
  });
  return counted.length === phrases.length ? counted : countedIn(counted, words, end);
}

/** Where these phrases stand. Two of them are one place when only a space or a comma is between them. */
function placesOf(phrases: Phrase[], words: string): Place[] {
  const places: [number, number][] = [];
  for (const { from, to } of phrases) {
    const last = places.at(-1);
    if (last && SIDE_BY_SIDE.test(words.slice(last[1], from))) last[1] = to;
    else places.push([from, to]);
  }
  return places;
}

const ORDER: Clarity[] = ['clear', 'named', 'maybe'];

/**
 * Finds the day, the time and the rhythm in typed words, and says where they stand, so that the title is
 * the words without exactly these letters. How they look is in `whenPhrases`, and what only looks like them
 * in `notADay`.
 *
 * A day that is not understood is an alert that never comes, and a word that is gone cannot be guessed. So
 * in doubt a day counts, but its words stay: in the middle of other words, or when it belongs to them. When
 * the words name more than can be kept, or ask something, all of them stay.
 */
export function findWhen(typed: string, now: Date): When {
  const words = hideNames(typed);
  const counted = countedIn(phrasesIn(words, now), words, urgentAt(words)?.[0] ?? words.length);
  const inOrder = [...counted].sort(
    (a, b) =>
      Number(a.belongs) - Number(b.belongs) ||
      ORDER.indexOf(a.clarity) - ORDER.indexOf(b.clarity) ||
      Number(!!b.isCalendar) - Number(!!a.isCalendar)
  );

  const rhythm = inOrder.find(({ repeat }) => repeat);
  // "Every Monday until Jan 5" begins on a Monday and not on Jan 5.
  const day = inOrder.find(({ date, isLast }) => date && !(isLast && rhythm));
  // The time beside the day belongs to it: "lecture mon 9am, lab wed 11am".
  const beside = inOrder.filter(({ run }) => run === day?.run);
  const time =
    (beside.find((phrase) => phrase.time) ?? inOrder.find((phrase) => phrase.time))?.time ??
    (beside.find((phrase) => phrase.about) ?? inOrder.find((phrase) => phrase.about))?.about ??
    null;
  const { repeat, weeklyDays } = { repeat: rhythm?.repeat ?? ('none' as const), weeklyDays: rhythm?.weeklyDays };
  const date = day?.date ? onItsFirstDay({ date: day.date, time, repeat, weeklyDays }).date : null;

  /** The schedule says exactly the same. "This evening at 8pm" is one time, "in the morning, 8pm" are two. */
  const isSaid = (phrase: Counted) =>
    (!phrase.date || (date === day?.date && isSameDay(phrase, day!))) &&
    (!phrase.time || phrase.time === time) &&
    (!phrase.about || phrase.about < '12:00' === time! < '12:00') &&
    // "Weekly" says nothing more than "every Friday".
    (!phrase.repeat || (phrase.repeat === repeat && (!phrase.weeklyDays || String(phrase.weeklyDays) === String(weeklyDays))));
  const goesOn = ({ run, to }: Counted) => to === lastIn(run).to && GOES_ON.test(words.slice(to));
  const isMore = counted.some((phrase) => !phrase.belongs && (phrase.isList || !isSaid(phrase) || goesOn(phrase)));

  return {
    date,
    time,
    repeat,
    ...(weeklyDays && { weeklyDays }),
    places: isMore || /\?\s*$/.test(words) ? [] : placesOf(counted.filter(({ leaves }) => leaves), words)
  };
}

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
  while (from > 0 && /[\s,;:([–—-]/.test(words.charAt(from - 1))) from -= 1;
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
