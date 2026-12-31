import { isOver } from './choosing';
import { findWhen, type Place } from './findWhen';
import { addDays } from './occurrence';
import { isOnlyWhen, readReminder, saysWhen, type ReadReminder } from './readReminder';
import { parseIsoDate, toIsoDate } from './schedule';
import { readSlips, type Slip, type SlippedReminder } from './slips';
import { phrasesIn } from './whenPhrases';

/**
 * A line of a note that reads like a reminder: something to do or to go to, with its day or its time in it. The app
 * may offer to make the reminder, and it never makes one by itself. A wrong offer costs more than a missing one, so
 * in doubt this says nothing: the bell, the Remind button and the Reminders page are still there for every other line.
 *
 * It only uses the reader that Home and Reminders use (`findWhen`, `readReminder`, `readSlips`), so a line means the
 * same everywhere, and it never changes a title: the title is what that reader gives. How well it does is counted in
 * `lineOffer.examples.json`.
 */

/**
 * Where a line stands in a note. Headings, quotes, code and ticked boxes are `other` and never get an offer. The title
 * of a note can be the only line of it: "Dentist Friday 3pm". But "Lecture Monday" names what was written down there.
 */
export type LineKind = 'title' | 'plain' | 'bullet' | 'number' | 'box' | 'other';

export interface LineOffer {
  /** What the reminder will be. Its title is the line without the words that say when. */
  read: ReadReminder;
  /** What has to be asked before it can be saved: a day or a time that is missing, unclear or does not exist. */
  asks?: SlippedReminder;
}

/** A longer line is a paragraph. Its words would not be the name of one thing to do. */
export const LONGEST_LINE = 140;
/** So many words can be the name of something: "Parent teacher conference". */
const NAME_WORDS = 3;
/** With a word from the calendar in it, a few more: "Vet appointment for Milo". */
const EVENT_WORDS = 6;
/** "Oct 28", written in December, is more likely the one that is over than the one in ten months. */
const FAR_DAYS = 270;

const NO_LETTER = "(?![\\p{L}\\p{N}'’])";
const word = (list: string) => new RegExp(`(?:^|[\\s(])(?:${list})${NO_LETTER}`, 'iu');

/**
 * Said to the app or to oneself. Such a line asks to be remembered, with or without a day. Only beginnings that leave a
 * good title: the reader drops "remind me to", and "Don't forget the keys" reads well as it is. "Note to self:" and
 * "todo:" would stay in the title, so those lines need an order and a day like every other line.
 */
const ASKS =
  /^(?:remind\s+me\s+(?:to|that|about)\s|(?:don['’]?t|do\s+not)\s+forget(?!\s+(?:how|what|why|who|where|when|if|whether)(?![\p{L}]))\s*[:–—-]?\s*\S|remember\s+to\s)/iu;

/** A doing word at the beginning: the line tells its writer to do something. */
const DOING = [
  'call', 'phone', 'ring', 'text', 'email', 'e-mail', 'mail', 'message', 'ping', 'write', 'reply', 'respond', 'answer',
  'send', 'forward', 'share', 'post', 'submit', 'upload', 'hand\\s+(?:in|over)', 'turn\\s+in', 'file', 'pay', 'buy', 'order',
  'reorder', 'get', 'grab', 'pick\\s+up', 'collect', 'drop(?:\\s+off)?', 'return', 'exchange', 'renew', 'cancel', 'book', 'reserve',
  'schedule', 'reschedule', 'plan', 'arrange', 'set\\s+up', 'organi[sz]e', 'prepare', 'prep', 'finish', 'complete', 'start',
  'begin', 'continue', 'do', 'make', 'check', 'review', 'read', 'study', 'revise', 'practi[cs]e', 'learn', 'research',
  'look\\s+(?:up|into|at|for)', 'find', 'ask', 'tell', 'thank', 'remind', 'invite', 'let', 'rsvp', 'meet', 'visit', 'see',
  'go(?:\\s+to)?', 'attend', 'join', 'bring', 'take', 'give', 'put', 'swap', 'clean', 'wash', 'tidy', 'empty', 'vacuum', 'mow',
  'defrost', 'wrap', 'fix', 'repair', 'replace', 'install', 'update', 'upgrade', 'reset', 'restart', 'back\\s?up', 'print',
  'scan', 'sign(?:\\s+up)?', 'fill(?:\\s+(?:out|in))?', 'apply', 'register', 'enrol+', 'confirm', 'follow\\s+up', 'chase',
  'invoice', 'draft', 'edit', 'proofread', 'publish', 'deploy', 'merge', 'test', 'grade', 'water', 'feed', 'walk', 'cook',
  'bake', 'pack', 'unpack', 'move', 'charge', 'refill', 'restock', 'top\\s+up', 'transfer', 'withdraw', 'deposit', 'claim',
  'vote', 'donate', 'measure', 'record', 'add', 'remove', 'delete', 'change', 'switch', 'close', 'open', 'lock', 'drive',
  'load', 'unload', 'retest', 'recheck', 'rebook', 'notify', 'talk\\s+to', 'speak\\s+(?:to|with)', 'sit\\s+down\\s+with', 'stop\\s+by', 'swing\\s+by', 'discuss', 'present', 'run', 'wake',
  'leave'
].join('|');
const HAS_TO = '(?:(?:i|we)\\s+)?(?:(?:need|have|got)\\s+to|must|should|gotta)';
const DOES = new RegExp(`^(?:please\\s+)?(?:${HAS_TO}|${DOING})${NO_LETTER}`, 'iu');
/** "Mark is away", "Pay goes out early", "See you", "Review of chapter 3": the same word is no order here. */
const NO_ORDER =
  /^(?:\S+\s+){1,2}(?:is|was|are|were|has|had|will|would|can|could|said|says)(?![\p{L}\p{N}])|^\S+\s+(?:of|you|ya|u|goes|comes|starts|ends|opens|closes|arrives|leaves|runs|begins|gets|needs|wants|works|looks|seems|feels|keeps|takes|makes|went|came|got|did|does)(?![\p{L}\p{N}])/iu;

/** The words of a whole sentence. Without them a few words are the name of a thing: "Dentist", "Mom's birthday". */
const SENTENCE = word(
  "is|are|am|was|were|be|been|being|has|have|had|does|do|did|will|would|can|could|should|shall|may|might|must|i|we|he|she|they|it|you|this|that|these|those|there|here|\\p{L}+n['’]t|\\p{L}+['’](?:ll|ve|re|d|m)"
);
/** Somebody is talked about: "she's due back", "we are due a refund". */
const SOMEBODY = word("i|we|he|she|they|you|\\p{L}+['’](?:ll|ve|re|d|m)");
/** A name does not begin like this: "in room 204", "maybe call the bank". */
const BEGINS_SMALL =
  /^(?:in|on|at|to|for|from|with|and|or|but|so|then|because|if|when|while|that|which|who|of|by|as|not|never|also|still|just|only|very|maybe|perhaps|probably|possibly)(?![\p{L}\p{N}])/iu;
/** What people put on a calendar. */
const EVENT = word(
  'appointment|appt|meeting|mtg|call|interview|exam|test|quiz|class|lecture|seminar|tutorial|flight|train|trip|dentist|doctor|vet|physio|clinic|check-?up|surgery|birthday|anniversary|wedding|party|dinner|lunch|breakfast|brunch|coffee|drinks|concert|recital|show|game|match|practice|rehearsal|conference|workshop|webinar|presentation|talk|demo|review|stand-?up|sync|kick-?off|deadline|haircut|inspection|service|delivery|pick-?up|drop-?off|viewing|tour|session|lesson|training|shift|visit|reservation|booking|check-?in|rent|bill|payment|renewal|registration|sign-?up|submission|zoom'
);
/** The line ends in the middle of something, perhaps because somebody is still writing it: "Call mom and". */
const ENDS_OPEN = /(?:^|\s)(?:is|are|was|the|an?|to|by|on|at|for|of|and|or|with|in|from|before|after|until|about|due)[\s.,;:!–—-]*$/iu;
/** "Due Friday", "due the 8th": the line names the day something has to be done by. */
const DUE = /(?:^|\s)due(?![\p{L}])/iu;
/** A clock in what is left: "Sunrise 7:52". The reader was not sure what it is, so it is no name. */
const CLOCK = /\d[:.]\d\d(?!\d)/;

/** Looking back: what is over is a record and no plan. */
const LOOKS_BACK = word('yesterday|last\\s+(?:night|week|month|year|time)|ago|already|earlier');
const WAS =
  /^(?:was|were|had|did|went|came|got|took|made|said|told|saw|met|paid|sent|bought|gave|left|found|ran|wrote|spoke|ate|drank|slept|woke|felt|kept|brought|heard|thought|knew|began|done|been|gone|seen|taken|given|written|chosen|broken|spoken|eaten|fallen|forgotten|gotten|known|shown)$/i;
/** "Called", "finished". But "need", "feed" and "Wed" end the same way and are none. */
const ENDS_PAST = /^\p{L}{3,}(?<!e)ed$/iu;
const NOT_PAST = /^(?:embed|shred|hundred|sacred|naked|wicked|rugged|bed|red|shed|sled|wed|fed|led)$/i;

const tidy = (words: string) => words.replace(/\s+/g, ' ').trim();
const wordsOf = (text: string) => text.split(/\s+/).filter((one) => /[\p{L}\p{N}]/u.test(one));
const letters = (one: string) => one.replace(/[^\p{L}'’-]/gu, '');
const isPast = (one: string) => WAS.test(letters(one)) || (ENDS_PAST.test(letters(one)) && !NOT_PAST.test(letters(one)));

/** A second sentence begins: a full stop, a space and a capital letter, but not behind "Prof." or a number. */
const SHORT_FOR = /(?:^|[\s(])(?:prof|dr|mr|mrs|ms|st|jr|sr|vs|etc|no|approx|e\.g|i\.e|\p{L}|\d+)$/iu;
function isSeveralSentences(words: string): boolean {
  for (const end of words.matchAll(/[.!?]+\s+(?=\p{Lu})/gu)) {
    if (!(words.charAt(end.index) === '.' && SHORT_FOR.test(words.slice(0, end.index)))) return true;
  }
  return false;
}

/** What can be a reminder at all: one short line of a list or of plain words, that asks nothing. */
const canBe = (words: string, kind: LineKind) =>
  kind !== 'other' && words.length <= LONGEST_LINE && !/\?\s*$/.test(words) && !isSeveralSentences(words);

/** A title somebody would know again: some words, and none left hanging. */
const isTitle = (title: string) => wordsOf(title).length > 0 && title.length >= 3 && !ENDS_OPEN.test(title);

function looksBack(words: string, title: string): boolean {
  const [first = ''] = wordsOf(title.replace(/^please\s+/i, ''));
  // "Estimated tax payment due Jan 15", "signed forms due Friday": with "due", a first word like this describes a thing.
  return LOOKS_BACK.test(words) || (DUE.test(words) ? WAS.test(letters(first)) : isPast(first));
}

const HOUR = '(?:at|by|before|around|@)\\s*(\\d{1,2})(?:[:.]([0-5]\\d))?';
/** An hour without AM or PM, behind everything or in front of it: "call Sam at 5", "at 3 call the bank". */
const HOUR_BEHIND = new RegExp(`(?:^|[\\s(,])(${HOUR})(?=[\\s.,;:!)]*$)`, 'iu');
const HOUR_IN_FRONT = new RegExp(`^(${HOUR})(?=\\s+\\p{L})`, 'iu');
const HOURS = new RegExp(`(?:^|[\\s(,])${HOUR}(?![\\p{L}\\p{N}/])`, 'giu');
/** A day of the month without its month: "on the 5th", "due the 8th". Not "the 2nd draft". */
const NTH = /(?:^|[\s(,])((?:(?:on|by|before|due)\s+(?:the\s+)?|the\s+)(\d{1,2})(?:st|nd|rd|th))(?=[\s.,;:!)]*$|\s*[,.;:!)]|\s+(?:at|by|before|around|@)\s*\d)/iu;
const ONLY_SIGNS = /^[\s.,;:!?)\]…]*$/;
const pad = (part: number) => String(part).padStart(2, '0');
const says = (said: string) => `The line says “${said}”`;

/** "The 5th" is a day, only the month is not said. It is asked, with the next one to press. */
function nthLeft(title: string, now: Date): Slip | null {
  const [, said, number] = NTH.exec(title) ?? [];
  if (!said) return null;
  const today = toIsoDate(now);
  const next = [0, 1, 2]
    .map((more) => new Date(now.getFullYear(), now.getMonth() + more, Number(number)))
    .find((day) => day.getDate() === Number(number) && toIsoDate(day) >= today);
  return next ? { kind: 'date', said, why: says(said), month: toIsoDate(next).slice(0, 7), guesses: [toIsoDate(next)] } : null;
}

/** "Before Thursday": an alert on Thursday is too late, so the day is asked. The words stay in the title. */
function borderLeft(words: string, now: Date): Slip | null {
  const days = phrasesIn(words, now).filter(({ date }) => date);
  const only = days.length === 1 ? days[0] : undefined;
  if (!only?.date || !ONLY_SIGNS.test(words.slice(only.to))) return null;
  const said = words.slice(only.from, only.to);
  if (!/^before\s/i.test(said)) return null;
  const before = toIsoDate(addDays(parseIsoDate(only.date), -1));
  const guesses = [before, only.date].filter((day) => day >= toIsoDate(now));
  return guesses.length > 0 ? { kind: 'date', said, why: says(said), month: only.date.slice(0, 7), guesses } : null;
}

/** Which half of the day comes first for an hour: what the line says, or what people mostly mean. */
function halves(hour: number, words: string): [number, number] {
  const isLate = /(?:^|\s)(?:tonight|evening|night|dinner|afternoon|pm)(?![\p{L}])/iu.test(words);
  const isEarly = /(?:^|\s)(?:morning|breakfast|am)(?![\p{L}])/iu.test(words);
  return isEarly || (!isLate && hour >= 7) ? [hour, hour + 12] : [hour + 12, hour];
}

/** "At 4" can be in the morning or in the afternoon. Both are offered. With more than one hour nothing is asked. */
function hourLeft(title: string, words: string): Slip | null {
  const [, said, hours, minutes = '00'] = HOUR_BEHIND.exec(title) ?? HOUR_IN_FRONT.exec(title) ?? [];
  const hour = Number(hours);
  if (!said || hour > 23 || [...title.matchAll(HOURS)].length > 1) return null;
  const both = hour >= 1 && hour <= 11 ? halves(hour, words) : [hour];
  return { kind: 'time', said, why: says(said), guesses: both.map((one) => `${pad(one)}:${minutes}`) };
}

/** What the reader did not take, to ask for it. A day it is sure of is not asked again. */
function leftIn(title: string, words: string, hasDay: boolean, now: Date): Slip[] {
  const day = hasDay ? null : (nthLeft(title, now) ?? borderLeft(words, now));
  return [day, hourLeft(title, words)].filter((slip): slip is Slip => slip !== null);
}

/** The title without what is asked for, to see what kind of words the rest are. */
const without = (title: string, left: readonly Slip[]) => tidy(left.reduce((rest, { said }) => rest.replace(said, ' '), title));

/** Something is told that has happened: "Test results came back", "Call time was 6am". */
const TELLS = word('was|were|had|did|went|came|got|took|said|told');

/** It tells somebody to do something. */
const isOrder = (title: string) => DOES.test(title) && !NO_ORDER.test(title) && !TELLS.test(title);

/** A few words and no sentence: the name of something that is on a day. */
function isName(title: string, most: number): boolean {
  if (SENTENCE.test(title) || BEGINS_SMALL.test(title) || /^[^\s:]+:\s/.test(title) || CLOCK.test(title)) return false;
  const all = wordsOf(title);
  return all.length > 0 && all.length <= most && !all.some(isPast);
}

/** "Friday: …", "12 Sept – …": the day stands in front as a label, the way a diary and a log are written. */
const isLabelled = (words: string, places: readonly Place[]) =>
  places.some(([from, to]) => from === 0 && /^\s*(?:[:–—]|-\s)/.test(words.slice(to)));

/** The day it would come is over, the time of today is, or it is so far away that last year is meant. */
function isOverNow(read: ReadReminder, words: string, now: Date): boolean {
  if (read.repeat || !read.date) return false;
  const today = toIsoDate(now);
  if (read.date < today || (read.date === today && Boolean(read.time) && isOver(read.time, now))) return true;
  return read.date > toIsoDate(addDays(now, FAR_DAYS)) && !/(?:^|\D)(?:19|20)\d\d(?!\d)/.test(words);
}

interface Line {
  words: string;
  kind: LineKind;
  now: Date;
}

/** Plainly something to do: a box to tick, an order, or something that is due. */
const isToDo = ({ words, kind }: Line, rest: string) => kind === 'box' || isOrder(rest) || (DUE.test(words) && !SOMEBODY.test(rest));

/** With a day or a time that the reader is sure of: whether the rest of the line is something to do or to go to. */
function isPlanned(line: Line, read: ReadReminder, rest: string, places: readonly Place[], hasOwnDay: boolean): boolean {
  const { words, now } = line;
  const isLabel = isLabelled(words, places);
  if (isToDo(line, rest)) return !(isLabel && wordsOf(rest).some(isPast));
  // "Budget numbers by Jan 8": a thing and the day it has to be there.
  if (places.some(([from, to]) => /^by\s/i.test(words.slice(from, to)))) return isName(rest, EVENT_WORDS);
  // The name of something needs its own day: "Dentist Friday 3pm". A time alone says how things are: "Store opens at 9am".
  const isAhead = Boolean(read.repeat || read.time) || (read.date ?? '') > toIsoDate(now);
  const isCalendar = EVENT.test(rest);
  if (line.kind === 'title' && !read.time) return false;
  return hasOwnDay && isAhead && isName(rest, isCalendar ? EVENT_WORDS : NAME_WORDS) && (!isLabel || isCalendar);
}

/** A line that asks to be remembered and names no day. Today and tomorrow are one press away, the calendar has the rest. */
function noDay(now: Date): Slip {
  const today = toIsoDate(now);
  return { kind: 'date', said: '', why: 'This line names no day', month: today.slice(0, 7), guesses: [today, toIsoDate(addDays(now, 1))] };
}
const asks = (read: ReadReminder, slips: Slip[]): LineOffer => ({ read, asks: { read, slips } });
const has = (slips: readonly Slip[], kind: Slip['kind']) => slips.some((slip) => slip.kind === kind);

/**
 * What a line of a note would be as a reminder, or null when it should stay a line of a note. `now` is the moment
 * somebody looks at it. Call it again right before the reminder is saved: "in 20 minutes" is later by then.
 */
export function offerFor(line: string, kind: LineKind, now: Date): LineOffer | null {
  const words = tidy(line);
  if (!canBe(words, kind)) return null;
  const slipped = readSlips(words, now);
  const read = slipped ? slipped.read : readReminder(words, now);
  if (!isTitle(read.title) || isOnlyWhen(words, now) || looksBack(words, read.title)) return null;
  const about: Line = { words, kind, now };
  const isAsked = ASKS.test(words);
  // A day or a time that does not exist, like "Jan 38". Home asks about it the same way.
  if (slipped) return isAsked || isToDo(about, read.title) ? { read, asks: slipped } : null;

  const when = findWhen(words, now);
  // The reader took the words out, so they say when and nothing else. Where it left them in, it was in doubt.
  const isSure = when.places.length > 0 && saysWhen(read);
  const hasOwnDay = isSure && (when.date !== null || Boolean(read.repeat));
  const left = leftIn(read.title, words, hasOwnDay, now);
  const rest = without(read.title, left);
  if (isSure) return sure(about, read, { left, rest, places: when.places, hasOwnDay, isAsked });
  if (!isAsked && !(isToDo(about, rest) && left.length > 0)) return null;
  // Nothing in the line says when for sure. What it does say is asked, and a line that asks is asked for its day.
  return asks({ ...read, date: null, time: null }, left.length > 0 ? left : [noDay(now)]);
}

interface Found {
  left: Slip[];
  rest: string;
  places: readonly Place[];
  hasOwnDay: boolean;
  isAsked: boolean;
}

/** A line with a day or a time that the reader is sure of. */
function sure(line: Line, read: ReadReminder, { left, rest, places, hasOwnDay, isAsked }: Found): LineOffer | null {
  if (isOverNow(read, line.words, line.now)) return null;
  if (!isAsked && !isPlanned(line, read, rest, places, hasOwnDay)) return null;
  if (left.length === 0) return { read };
  // What is asked for is not claimed meanwhile: "every morning at 7" is no 9 AM.
  return asks({ ...read, date: has(left, 'date') ? null : read.date, time: has(left, 'time') ? null : read.time }, left);
}
