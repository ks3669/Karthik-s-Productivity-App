import type { UniversalNoteHit, UniversalReminderHit } from '../../core/search/searchEngine';
import { dayTitle } from '../../domain/reminders/inWords';
import { linesOf, tasksIn } from '../../domain/reminders/pasted';
import { dayAlone, namesDay, readReminder, type ReadReminder } from '../../domain/reminders/readReminder';
import { toIsoDate } from '../../domain/reminders/schedule';
import { readSlips, type SlippedReminder } from '../../domain/reminders/slips';
import type { ReminderItem } from '../../domain/reminders/types';
import { isTooLong } from '../../domain/reminders/title';
import { AS_NOTE, dayLines, foundLines, type FoundLine } from './foundLines';

/** Some lines under a small heading. */
export interface Group {
  name: string;
  /** A picture says which of them are notes. Somebody who hears the page is told that by the name of the part. */
  parts: Array<{ name?: string; lines: FoundLine[] }>;
}

/** All that is said about the words in the line. */
export interface Fits {
  groups: Group[];
  /** The day it is for, when the next days stand above the lines. Without one it is for today. */
  day?: string;
  /** A day or a time that does not exist. While it is asked for, nothing else is said. */
  asks?: SlippedReminder;
  /** What the reminder will be when a day was pressed. */
  chosen?: ReadReminder;
  /** Nobody named a day or a time, so they may only be looking for something. */
  isLooking: boolean;
}

const NOTHING_HEARD: ReadReminder = { title: '', tag: 'General', date: null, time: null };
export const isOffer = ({ kind }: FoundLine) => kind === 'add' || kind === 'write';
const group = (name: string, ...lines: FoundLine[]): Group => ({ name, parts: [{ lines }] });

/** What was found, with the one that is called like that above the others. */
function hitsOf(first: FoundLine | null, reminders: FoundLine[], notes: FoundLine[]): Group {
  const called = first && !isOffer(first) ? [{ name: first.kind === 'note' ? 'Note' : 'Reminder', lines: [first] }] : [];
  return {
    name: 'Found',
    parts: [
      ...called,
      { name: `Reminders (${reminders.length})`, lines: reminders },
      { name: `Notes (${notes.length})`, lines: notes }
    ]
  };
}

/** What many pasted lines can become. A note comes first, because it keeps all of them together. */
export function listFits(text: string): Fits {
  const [first = ''] = linesOf(text);
  const count = tasksIn(text).length;
  const lines: FoundLine[] = [{ id: 'write', kind: 'write', title: 'Save as one note', below: `Begins with “${first.slice(0, 120)}”` }];
  if (count > 0) lines.push({ id: 'many', kind: 'many', title: `Make ${count.toLocaleString('en-US')} reminders` });
  return { groups: [group('Add', ...lines)], isLooking: false };
}

/** The day that the words name, if they do. */
export const dayIn = (words: string, now: Date) => (!isTooLong(words) && namesDay(words, now) ? readReminder(words, now).date : null);

/**
 * What to look for. A day or a time stands in everything that is planned for it, so "Dentist Friday 3 PM" would also find
 * the lunch on Friday. Only the words without them say what it is about.
 */
export function toLookFor(words: string, now: Date): string {
  if (isTooLong(words) || dayAlone(words, now)) return words;
  const { title, date, time, repeat } = readReminder(words, now);
  return date || time || repeat ? title : words;
}

/** What the words can become and what was found, in the order of the lines. `pressed` is a day that was chosen by hand. */
export function whatFits(
  words: string,
  results: { reminders: UniversalReminderHit[]; notes: UniversalNoteHit[] },
  now: Date,
  saved: readonly ReminderItem[],
  pressed: string | null
): Fits {
  // A whole page in one line can only become a note. Nobody looks for a day in it.
  const heard = isTooLong(words) ? NOTHING_HEARD : readReminder(words, now);
  const reminder = pressed ? { ...heard, date: pressed } : heard;
  const day = reminder.date ?? undefined;
  const { first, reminders, notes, offers } = foundLines(words, results, now, saved, reminder);

  if (day && dayAlone(words, now)) {
    const its = dayLines(day, saved);
    const isNew = ({ id }: FoundLine) => its.every((one) => one.id !== id);
    return {
      day,
      groups: [
        group(`On ${dayTitle(day, now)}`, ...its),
        hitsOf(first && isNew(first) ? first : null, reminders.filter(isNew), notes),
        group('Add', AS_NOTE)
      ],
      isLooking: false
    };
  }

  const chosen = pressed ? reminder : undefined;
  const hits = hitsOf(first, reminders, notes);
  const isLooking = !reminder.date && !reminder.time && !heard.repeat;
  if (!first || !isOffer(first)) return { groups: [hits, group('Add', ...offers)], chosen, isLooking };
  // Whoever wrote exactly that somewhere else means it.
  const isMeant = [...results.reminders, ...results.notes].some(({ exact }) => exact);
  const asks = (first.kind === 'add' && !isMeant && readSlips(words, now)) || undefined;
  if (asks) return { groups: [], asks, isLooking: false };
  const hasDays = first.kind === 'add' && !heard.repeat;
  return { groups: [group('Add', first, ...offers), hits], day: hasDays ? day ?? toIsoDate(now) : undefined, chosen, isLooking };
}
