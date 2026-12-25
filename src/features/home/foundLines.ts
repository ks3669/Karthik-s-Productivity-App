import { isOneSlipAway, type UniversalNoteHit, type UniversalReminderHit } from '../../core/search/searchEngine';
import { heardSchedule, parseSpokenReminder, saysWhen } from '../../core/voice/voiceCleaner';
import { SEED_NOTES_10 } from '../../domain/notes/seedNotes';
import { titleFrom } from '../../domain/notes/title';
import { DEFAULT_REMINDERS } from '../../domain/reminders/defaultReminders';
import { scheduleWords, whenFound } from '../../domain/reminders/inWords';
import type { ReminderItem } from '../../domain/reminders/types';

/** One line below the white line on Home: something that was found, or an offer to do something with the words. */
export interface FoundLine {
  id: string;
  kind: 'reminder' | 'note' | 'add' | 'write';
  title: string;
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

type Hit = UniversalReminderHit | UniversalNoteHit;
const isComplete = (hit: Hit) => !hit.related && !hit.partial;

/** What somebody new finds here. The words of nearly every task stand somewhere in it, so only the title counts. */
const EXAMPLES = new Set([...SEED_NOTES_10, ...DEFAULT_REMINDERS].map(({ title }) => title));
const wordsOf = (text: string) => text.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean);
const isOnlyExample = ({ title }: Hit, typed: string) => EXAMPLES.has(title) &&
  !wordsOf(typed).every((word) => wordsOf(title).some((own) => own.startsWith(word) || isOneSlipAway(word, own)));

function reminderLine(hit: UniversalReminderHit, now: Date, saved?: ReminderItem): FoundLine {
  // Without a day it counts for today when it is marked Today or Urgent, or else any day is fine.
  const noDay = hit.completed ? 'Done' : hit.tag === 'General' ? 'Any day' : 'Today';
  const when = (saved ? whenFound(saved, now) : hit.scheduleLabel.replaceAll(' · ', ', ')) || noDay;
  const tag = hit.tag === 'General' || when.startsWith(hit.tag) ? '' : hit.tag;
  const below = hit.subMatch?.replace(RELATED, '').replace(/^Sub-task: /, 'Step: ');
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
  const below = hit.excerpt.replace(RELATED, '');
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

/**
 * Everything that fits what was typed. Enter adds it, unless something has all of these words: then it
 * was a search, and Enter opens that. Only the words decide. What fits by its meaning comes a moment
 * later, and Enter must not do something else by then. To write a note about it is always the last thing
 * to choose. Only the search knows the examples for somebody new, so its own words say when one of those is.
 */
export function foundLines(
  typed: string,
  found: { reminders: UniversalReminderHit[]; notes: UniversalNoteHit[] },
  now: Date,
  saved: readonly ReminderItem[]
): {
  reminders: FoundLine[];
  notes: FoundLine[];
  add: FoundLine | null;
  addFirst: boolean;
  write: FoundLine | null;
  /** The line that was searched for. Something with only some of the words can stand above it. */
  meant?: string;
} {
  const words = typed.trim();
  const reminders = found.reminders.map((hit) => reminderLine(hit, now, saved.find(({ id }) => id === hit.id)));
  const notes = found.notes.map(noteLine);
  if (words.length < 2) return { reminders, notes, add: null, addFirst: false, write: null };

  const heard = parseSpokenReminder(words, now);
  const isMore = saysWhen(heard) && heard.title.toLowerCase() !== words.toLowerCase();
  const hits = [...found.reminders, ...found.notes];
  const meant = hits.findIndex((hit) => (hit.exact || hit.typo) && !isOnlyExample(hit, words));
  return {
    reminders,
    notes,
    add: { id: 'add', kind: 'add', title: `Remind me: ${heard.title || words}`, side: scheduleWords(heardSchedule(heard, now), now) },
    addFirst: isMore ? !hits.some((hit) => isComplete(hit) && !isOnlyExample(hit, words)) : meant < 0,
    write: { id: 'write', kind: 'write', title: `Start a note: ${titleFrom(words)}` },
    meant: [...reminders, ...notes][meant]?.id
  };
}
