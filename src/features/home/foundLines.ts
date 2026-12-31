import { splitTextByMatchedTerms, type UniversalNoteHit, type UniversalReminderHit } from '../../core/search/searchEngine';
import { dueOn } from '../../domain/reminders/dayPlan';
import { heardSchedule, readReminder, type ReadReminder } from '../../domain/reminders/readReminder';
import { clockTime, scheduleWords, whenFound } from '../../domain/reminders/inWords';
import { parseIsoDate } from '../../domain/reminders/schedule';
import { isTooLong } from '../../domain/reminders/title';
import type { ReminderItem } from '../../domain/reminders/types';

/** One line below the white line on Home: something that was found, or an offer to do something with the words. */
export interface FoundLine {
  id: string;
  /** `day` leads to a day of the calendar, and `many` makes a reminder of every pasted line. */
  kind: 'reminder' | 'note' | 'add' | 'write' | 'day' | 'many';
  title: string;
  /** What the heading above says to the eyes. Somebody who hears the page hears it with the line. */
  spoken?: string;
  /** The words that were searched for and are in the line. */
  terms?: string[];
  isDone?: boolean;
  /** Said in pink for one that was found by what it means and not by its words. */
  related?: string;
  /** Right behind the title: when it is, or whose. */
  side?: string;
  sideHint?: string;
  /** Below it: the step or the part of a note that has the words. */
  below?: string;
}

/** A done one is struck through for the eyes. Somebody who hears the page has to be told as well. */
export const needsDone = ({ isDone, side }: FoundLine) => Boolean(isDone) && side !== 'Done';

/** What the search writes before the words below. It is said behind the title instead. */
const RELATED = /^Related (by meaning|· )/;
/** A part of the note below it shows what it is about, so one word is enough then. */
const relatedWords = (hit: { related?: boolean }, below = '') =>
  hit.related ? (below ? 'Related' : 'Related by meaning') : undefined;

/** About three words. With no more than that before it, a found word is in sight on a small phone too. */
const LEAD = 18;

/** What stands below a title has a single line, so it begins shortly before the first found word. */
function fromFoundWord(text: string, terms: string[]): string {
  const [first, marked] = splitTextByMatchedTerms(text, terms);
  if (!first || first.matched) return text;
  // A part of a longer word is found as well, but it is not marked.
  const inside = terms.map((term) => text.toLowerCase().indexOf(term.toLowerCase())).filter((place) => place >= 0);
  const at = marked ? first.text.length : Math.min(...inside, text.length);
  if (at <= LEAD || at === text.length) return text;
  // It begins with a whole word, unless a single one is longer than that.
  const near = at - LEAD - 1;
  return `…${text.slice(near + text.slice(near, at).search(/\s(\S|$)/) + 1)}`;
}

type Hit = UniversalReminderHit | UniversalNoteHit;
/** An accent or a vowel sign belongs to its letter. */
const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{M}\p{N}]+/u).filter(Boolean);

/**
 * Whether something is called what was typed: every typed word begins a word in its title. A slip does
 * not count, and neither do words from inside a note, a step or what only fits by its meaning. A done
 * one does not count either: to buy milk again is a new task.
 */
function isCalled(hit: Hit, typed: string[]): boolean {
  if (typed.length === 0 || hit.related || ('completed' in hit && hit.completed)) return false;
  const title = wordsOf(hit.title);
  return typed.every((word) => title.some((own) => own.startsWith(word)));
}

function reminderLine(hit: UniversalReminderHit, now: Date, saved?: ReminderItem): FoundLine {
  // Without a day it counts for today when it is marked Today or Urgent, or else any day is fine.
  const noDay = hit.completed ? 'Done' : hit.tag === 'General' ? 'Any day' : 'Today';
  const when = (saved ? whenFound(saved, now) : hit.scheduleLabel.replaceAll(' · ', ', ')) || noDay;
  const tag = hit.tag === 'General' || when.startsWith(hit.tag) ? '' : hit.tag;
  const below = hit.subMatch
    ?.replace(RELATED, '')
    .replace(/^(Sub-task|From note): (.*)$/s, (_, from: string, words: string) =>
      `${from === 'Sub-task' ? 'Step' : from}: ${fromFoundWord(words, hit.matchedTerms)}`);
  return {
    id: `reminder-${hit.id}`,
    kind: 'reminder',
    title: hit.title,
    terms: hit.matchedTerms,
    isDone: hit.completed,
    related: relatedWords(hit, below),
    side: [when, tag].filter(Boolean).join(', '),
    below
  };
}

function noteLine(hit: UniversalNoteHit): FoundLine {
  const below = fromFoundWord(hit.excerpt.replace(RELATED, ''), hit.matchedTerms);
  return {
    id: `note-${hit.id}`,
    kind: 'note',
    title: hit.title,
    terms: hit.matchedTerms,
    related: relatedWords(hit, below),
    side: hit.shared ? `Shared${hit.sharedPeer ? ` · @${hit.sharedPeer}` : ''}` : hit.privateOriginal ? 'Private original' : '',
    sideHint: hit.privateOriginal ? 'Only you can see this version' : undefined,
    below
  };
}

/** To write a note about it. What it will be called is what stands in the line above. */
export const AS_NOTE: FoundLine = { id: 'write', kind: 'write', title: 'Write it as a note' };

/** So many of a day are named. The others are in the calendar, one press away. */
const OF_A_DAY = 4;
const things = (count: number) => (count === 0 ? 'nothing yet' : count === 1 ? '1 thing' : `${count} things`);

/** For somebody who typed only a day: the way into the calendar, and what is there already. */
export function dayLines(day: string, saved: readonly ReminderItem[]): [FoundLine, ...FoundLine[]] {
  const due = dueOn(saved, parseIsoDate(day));
  return [
    { id: `day-${day}`, kind: 'day', title: 'Open this day', side: things(due.length) },
    ...due.slice(0, OF_A_DAY).map(({ reminder, minutes }): FoundLine => ({
      id: `reminder-${reminder.id}`,
      kind: 'reminder',
      title: reminder.title.trim() || 'Untitled',
      side: minutes === null ? 'any time' : clockTime(minutes)
    }))
  ];
}

/**
 * Everything that fits what was typed, in its order. Enter always does the first line: it adds what was
 * typed, unless something is called that. To open something by mistake loses the typed words, and to add
 * something by mistake can be undone. What fits by its meaning comes a moment later and only moves the
 * lines below. Only the search knows the examples for somebody new, so its own words say when one of
 * those is.
 */
export function foundLines(
  typed: string,
  found: { reminders: UniversalReminderHit[]; notes: UniversalNoteHit[] },
  now: Date,
  saved: readonly ReminderItem[],
  heard: ReadReminder = readReminder(typed.trim(), now)
): {
  /** What Enter does. A single letter is nothing to add, so it can be missing then. */
  first: FoundLine | null;
  reminders: FoundLine[];
  notes: FoundLine[];
  /**
   * What else can be done with the words. To write a note about it is always the last thing to choose, and
   * the only one when they are too long for a reminder.
   */
  offers: FoundLine[];
} {
  const words = typed.trim();
  const reminders = found.reminders.map((hit) => reminderLine(hit, now, saved.find(({ id }) => id === hit.id)));
  const notes = found.notes.map(noteLine);

  const offers: FoundLine[] = [];
  // Somebody who pastes a whole page wants a note, and only there is room for all of it.
  if (words.length > 1 && !isTooLong(words)) {
    offers.push({ id: 'add', kind: 'add', spoken: 'Remind me: ', title: heard.title, side: scheduleWords(heardSchedule(heard, now), now) });
  }
  if (words.length > 1) offers.push(AS_NOTE);

  const hits = [...found.reminders, ...found.notes];
  const called = hits.filter((hit) => isCalled(hit, wordsOf(words)));
  // The one with the words as they were typed comes first. The search moves it there as well, but later.
  const best = called.find((hit) => hit.exact) ?? called[0];
  const first = (best && [...reminders, ...notes][hits.indexOf(best)]) ?? offers.shift() ?? null;
  const isBelow = (line: FoundLine) => line !== first;
  return { first, reminders: reminders.filter(isBelow), notes: notes.filter(isBelow), offers };
}
