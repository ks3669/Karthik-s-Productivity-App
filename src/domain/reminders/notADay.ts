/**
 * What looks like a day or a time and is none: "sun cream", "1/2 cup", "chapter 3/4", "Black Friday",
 * "last Friday", "every day except Sunday". When an ordinary word is taken for a day, it is missing here.
 */

/** The words in front of a phrase, and the ones behind it. */
export interface Around {
  before: string;
  behind: string;
}

/** The words right in front of this letter. A few are enough, and looking at all of them again is slow. */
export const inFrontOf = (words: string, from: number) => words.slice(Math.max(0, from - 80), from);

const hidden = (name: string) => '_'.repeat(name.length);

/**
 * The name of a link, an address or something in quotation marks is never a day. Addresses are looked for
 * word by word: a pattern for the whole line would try every letter of a very long word as a beginning.
 */
export const hideNames = (words: string) =>
  words
    .replace(/\S+/g, (word) => (/^[^@]+@./.test(word) ? hidden(word) : word))
    .replace(/(?:https?:\/\/|www\.)\S+/gi, hidden)
    // Not the sign for inches, as in 5" pipe.
    .replace(/(^|[\s(])("[^"]*"|“[^“”]*”)/g, (_, before: string, name: string) => before + hidden(name));

/** With one of these, or with a sign, something new begins. Any other word is the thing: "a 5/8 inch bolt". */
export const GOES_WITH =
  /^\s*(?:(?:with|without|for|from|at|about|to|in|on|after|before|until|till|by|and|or|because|if|when|while|then|so|as|not)(?!\p{L})|[^\s\p{L}])/iu;

const SUN_THINGS =
  /^\s+(?:creams?|cr[eè]me|screen|block|lotion|spray|oil|milk|care|protection|hats?|glasses|dress(?:es)?|shirts?|visors?|shades?|umbrellas?|roof|room|beds?|burns?|burned|burnt|bath(?:e|ing)?|tan|flowers?|light|lamp|rise|set|shine|dried|salutations?|valley|daily|today|tomorrow|(?:every|each)\s+day)(?!\p{L})/iu;
const EXAM_THINGS =
  /^\s+(?:prep|exams?|tests?|scores?|practice|questions?|math|reading|writing|vocab(?:ulary)?|words|books?|class(?:es)?|courses?|tutors?|tutoring|registration|sign-?up|date)(?!\p{L})/iu;
/** "Sun cream" is no Sunday, and "SAT prep" is for an exam. */
export const isOtherThing = (name: string, behind: string) =>
  (/^sun$/i.test(name) && SUN_THINGS.test(behind)) || (name === 'SAT' && EXAM_THINGS.test(behind));

export const UNITS =
  /^\s*(?:cups?|glass(?:es)?|bottles?|slices?|pieces?|portions?|pills?|tablets?|capsules?|doses?|drops?|(?:tea|table)?spoons?|tsp|tbsp|kg|kilos?|g|grams?|mg|lbs?|pounds?|oz|ounces?|ml|l|lit(?:er|re)s?|pints?|quarts?|gallons?|inch(?:es)?|feet|foot|ft|yards?|miles?|km|cm|mm|m|hours?|hrs?|minutes?|mins?|days?|weeks?|months?|years?|dozen|marathon|price|off|full|done)(?!\p{L})/iu;
const PART_OF =
  /^\s*(?:of|the|an?|my|our|your|his|her|their|daily|weekly|monthly|every|each|today|tomorrow|tonight|now)(?!\p{L})/iu;
const TAKES_AMOUNTS = /\b(?:take|give|eat|drink|use|add|cut|pour|mix)\s+$/i;
/** Only these can be a part of something as well as a day. */
export const isFraction = (own: string) => /^(?:1\/[234]|2\/3|3\/4)$/.test(own);
/** "1/2 cup", "3/4 of it", "take 1/2". With "by" or "on" it is a day, but not in "by 1/2 cup". */
export const isAmount = (hasDayWord: boolean, { before, behind }: Around) =>
  UNITS.test(behind) || (!hasDayWord && (PART_OF.test(behind) || TAKES_AMOUNTS.test(before)));

/** "Chapter 3/4" and "a 5/8 inch bolt" count things, and "to 12/14 Main Street" is an address. */
const COUNTS_THINGS =
  /\b(?:chapters?|pages?|parts?|steps?|units?|lessons?|sections?|sizes?|numbers?|no\.)\s+(?:[\d/]+\s*(?:,|&|-|to|and|or)\s+){0,3}$/i;
const isCount = ({ before, behind }: Around) =>
  COUNTS_THINGS.test(before) || (/\b(?:an?|of|to)\s+$/i.test(before) && /^\s+\p{L}/u.test(behind) && !GOES_WITH.test(behind));

const IS_OVER = /\b(?:last|past)\s+$/i;
/** Days with a name of their own come once a year. "Black Friday" is not the Friday of this week. */
const HAS_NAME = /\b(?:black|cyber|good|easter|ash|palm|super|fat|holy)\s+$/i;
/** In front of a day or a time that is not meant: "every day except Sunday". */
export const LEFT_OUT = 'except(?:\\s+for)?|excluding|besides|apart\\s+from|other\\s+than|(?:but\\s+)?not';
const IS_LEFT_OUT = new RegExp(`\\b(?:${LEFT_OUT}|(?:day|daily|weekdays?)\\s+but)\\s+$`, 'i');

/** Whether the words around a phrase say that it is not the day or the time. */
export function isNone(own: string, is: { time: boolean; dayName: boolean }, around: Around): boolean {
  if (IS_OVER.test(around.before) && !is.time) return true;
  // "Not before Friday" is Friday.
  if (IS_LEFT_OUT.test(around.before) && !/^before\s/i.test(own)) return true;
  if (HAS_NAME.test(around.before) && is.dayName) return true;
  return /^\d+\/\d+$/.test(own) && isCount(around);
}
