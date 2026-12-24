import type { UniversalNoteHit, UniversalReminderHit } from '../../core/search/searchEngine';
import { parseSpokenReminder } from '../../core/voice/voiceCleaner';
import { titleFrom } from '../../domain/notes/title';
import { scheduleWords } from '../../domain/reminders/inWords';
import { groupByDay, inOneList } from '../../domain/reminders/listGroups';
import { createEmptySchedule, toIsoDate } from '../../domain/reminders/schedule';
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

const isComplete = (hit: { related?: boolean; partial?: boolean }) => !hit.related && !hit.partial;

/** "Yesterday, 5:00 PM". One that repeats has the day it is due, and not the one on which it began. */
function whenFound(reminder: ReminderItem, now: Date): string {
  const [listed] = inOneList(groupByDay([reminder], now));
  const { schedule } = reminder;
  return scheduleWords(listed?.day ? { ...createEmptySchedule(), ...schedule, date: listed.day } : schedule, now);
}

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
 * Everything that fits what was typed, the way Cmd+K sorts it. "Call mom Friday 3pm" is something to
 * add and not to find, so the offer to add it comes first, unless something has all of these words.
 * To write a note about it is always the last thing to choose. Only the search knows the examples for
 * somebody new, so its own words say when one of those is.
 */
export function foundLines(
  typed: string,
  found: { reminders: UniversalReminderHit[]; notes: UniversalNoteHit[] },
  now: Date,
  saved: readonly ReminderItem[]
): { reminders: FoundLine[]; notes: FoundLine[]; add: FoundLine | null; addFirst: boolean; write: FoundLine | null } {
  const words = typed.trim();
  const reminders = found.reminders.map((hit) => reminderLine(hit, now, saved.find(({ id }) => id === hit.id)));
  const notes = found.notes.map(noteLine);
  if (words.length < 2) return { reminders, notes, add: null, addFirst: false, write: null };

  const { title, date, time } = parseSpokenReminder(words, now);
  // One without a day counts for today.
  const schedule = { ...createEmptySchedule(), date: date ?? toIsoDate(now), time };
  const saysWhen = Boolean(date || time) && title.toLowerCase() !== words.toLowerCase();
  return {
    reminders,
    notes,
    add: { id: 'add', kind: 'add', title: `Remind me: ${title || words}`, side: scheduleWords(schedule, now) },
    addFirst: saysWhen && ![...found.reminders, ...found.notes].some(isComplete),
    write: { id: 'write', kind: 'write', title: `Start a note: ${titleFrom(words)}` }
  };
}
