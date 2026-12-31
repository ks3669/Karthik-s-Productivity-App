import { useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { onAccountLeft } from '../../../core/storage/scope';
import type { NoteItem } from '../../../domain/notes/types';
import { normalizeReminderKey } from '../../../domain/reminders/dedupe';
import { offerFor, type LineOffer } from '../../../domain/reminders/lineOffer';
import { readReminder } from '../../../domain/reminders/readReminder';
import type { ReminderItem } from '../../../domain/reminders/types';
import { normalizeLegacyNoteHtml } from '../utils/noteHtml';
import { noteLines, type NoteLine } from '../utils/noteLines';

/** So long nobody has typed a letter. Then the line is probably written to its end. */
const PAUSE_MS = 2000;
/** So many new letters at once were pasted. That is something to read, and nobody's plan yet. */
const PASTE_LETTERS = 200;
/** A longer note is left alone, so that no phone has to work for this. */
const LONGEST_NOTE = 200_000;
/** So many are shown at once. The next one comes when one of them is answered. */
const MOST = 3;
/** So many times "no" in a row, and nothing new is offered until the note is opened again. */
const ENOUGH = 2;
/** A note that was made just now. Its title was typed in the line of the list, or on Home. */
const JUST_NOW_MS = 60_000;
/** What was typed last comes back from the store a moment later. */
const LAST_TYPED = 8;

export interface OfferedLine extends LineOffer, NoteLine {
  key: string;
}

/** What is known about the lines of a note as long as the app is open. Nothing of it is saved. */
interface Visit {
  /** Lines that were there already, were pasted or came from another device. They never get an offer. */
  known: Set<string>;
  /** Lines that were typed here. What they offer waits until it is answered, also when the note was closed. */
  mine: Set<string>;
  answered: string[];
  noes: number;
}
const visits = new Map<string, Visit>();
onAccountLeft(() => visits.clear());

const keyOf = (words: string) => words.toLowerCase();

type Text = Pick<NoteItem, 'title' | 'html'>;
const textOf = ({ title, html }: NoteItem): Text => ({ title, html: html || '' });

function linesOf({ title, html }: Text): NoteLine[] {
  const words = title.replace(/\s+/g, ' ').trim();
  // Nothing of it is shown, so only the checklists of old notes have to be brought into today's form.
  const today = html.includes('note-check-row') ? normalizeLegacyNoteHtml(html) : html;
  const inText = html.length > LONGEST_NOTE ? [] : noteLines(today);
  return words ? [{ words, kind: 'title' }, ...inText] : inText;
}

/** Everything that is not known yet belongs to one side: typed here, or not. */
function sort({ known, mine }: Visit, lines: readonly NoteLine[], isTyped: boolean): void {
  for (const { words } of lines) {
    const key = keyOf(words);
    if (!known.has(key) && !mine.has(key)) (isTyped ? mine : known).add(key);
  }
}

/** The same line with a word more or less is no new one: it was answered. */
const isAnswered = ({ answered }: Visit, key: string) => answered.some((one) => one.startsWith(key) || key.startsWith(one));

const waitingIn = (visit: Visit, lines: readonly NoteLine[]) =>
  lines.filter(({ words }) => visit.mine.has(keyOf(words)) && !isAnswered(visit, keyOf(words)));

function visitOf(note: NoteItem): Visit {
  const before = visits.get(note.id);
  const visit = before ?? { known: new Set(), mine: new Set(), answered: [], noes: 0 };
  visit.noes = 0;
  const isNew = !before && Date.now() - (note.createdAt ?? 0) < JUST_NOW_MS;
  if (isNew) sort(visit, linesOf({ title: note.title, html: '' }), true);
  visits.set(note.id, visit);
  return visit;
}

/** What waits when the note is opened. Mostly nothing does, and then its text is not even read. */
function waitingAtFirst(visit: Visit, text: Text): NoteLine[] {
  if (visit.mine.size === 0) return [];
  const lines = linesOf(text);
  sort(visit, lines, false);
  return waitingIn(visit, lines);
}

/** The names of the reminders that need no second one: all open ones, and what was done and came from this note. */
const namesOf = (noteId: string, reminders: readonly ReminderItem[]) =>
  new Set(reminders.filter((one) => !one.completed || one.sourceNoteId === noteId).map(({ title }) => normalizeReminderKey(title)));

function offersOf(lines: readonly NoteLine[], names: ReadonlySet<string>, now: Date): OfferedLine[] {
  const offers = new Map<string, OfferedLine>();
  for (const line of lines) {
    const offer = offerFor(line.words, line.kind, now);
    if (!offer) continue;
    const titles = [offer.read.title, readReminder(line.words, now).title].map(normalizeReminderKey);
    if (!titles.some((title) => names.has(title))) offers.set(keyOf(line.words), { ...line, ...offer, key: keyOf(line.words) });
  }
  return [...offers.values()];
}

const letters = (html: string) => html.replace(/<[^>]*>/g, '').length;
const isPaste = (before: string, after: string) =>
  after.length - before.length > PASTE_LETTERS && letters(after) - letters(before) > PASTE_LETTERS;

/**
 * Which lines of an open note could be a reminder. Only what somebody types here counts, and it is read when they pause
 * or are done, never while they type. Nothing leaves the device and nothing is saved.
 */
export function useLineOffers(note: NoteItem, reminders: readonly ReminderItem[] | undefined, isWriting: boolean) {
  const [visit] = useState(() => visitOf(note));
  const [waiting, setWaiting] = useState(() => waitingAtFirst(visit, textOf(note)));
  const text = useRef<Text>(textOf(note));
  /** The note as it was before the first letter. It is read together with what was typed, in the first pause. */
  const old = useRef<Text | null>(null);
  const typedLast = useRef<Text[]>([]);
  const wasPasted = useRef(false);
  const pause = useRef(0);

  const offers = useMemo(
    () => (reminders && waiting.length > 0 ? offersOf(waiting, namesOf(note.id, reminders), new Date()) : []),
    [waiting, reminders, note.id]
  );
  /** After enough noes only what stands there already goes on standing there. */
  const [only, setOnly] = useState<ReadonlySet<string> | null>(null);
  const shown = useMemo(() => offers.filter(({ key }) => !only || only.has(key)).slice(0, MOST), [offers, only]);

  /** Sorts everything up to this moment. */
  const read = () => {
    window.clearTimeout(pause.current);
    if (old.current) sort(visit, linesOf(old.current), false);
    old.current = null;
    const lines = linesOf(text.current);
    sort(visit, lines, !wasPasted.current);
    wasPasted.current = false;
    return lines;
  };
  const look = () => setWaiting(waitingIn(visit, read()));
  const hasTyped = () => typedLast.current.length > 0;

  const lookNow = useEffectEvent(look);
  const readNow = useEffectEvent(read);
  useEffect(() => {
    if (!isWriting && hasTyped()) lookNow();
  }, [isWriting]);
  // Whoever closes the note right after the last word finds the offer when they come back.
  useEffect(() => () => {
    if (hasTyped()) readNow();
  }, []);

  // It was changed in another tab or on another device. Nobody typed that here.
  const changedElsewhere = useEffectEvent((title: string, html: string) => {
    if ([text.current, ...typedLast.current].some((one) => one.title === title && one.html === html)) return;
    const isRead = hasTyped() || visit.mine.size > 0;
    if (isRead) read();
    text.current = { title, html };
    if (!isRead) return;
    sort(visit, linesOf(text.current), false);
    look();
  });
  useLayoutEffect(() => changedElsewhere(note.title, note.html || ''), [note.title, note.html]);

  const typed = (patch: Partial<Text>) => {
    const next = { ...text.current, ...patch };
    if (!hasTyped()) old.current = text.current;
    if (isPaste(text.current.html, next.html)) {
      // What was written before that is still somebody's own.
      read();
      wasPasted.current = true;
    }
    typedLast.current = [...typedLast.current, next].slice(-LAST_TYPED);
    text.current = next;
    window.clearTimeout(pause.current);
    pause.current = window.setTimeout(look, PAUSE_MS);
  };

  const answer = (key: string, isYes: boolean) => {
    visit.answered.push(key);
    visit.noes = isYes ? 0 : visit.noes + 1;
    if (visit.noes >= ENOUGH) setOnly(new Set(shown.map((one) => one.key)));
    look();
  };

  return {
    offers: shown,
    typed,
    /** What the line offers at this very moment, or null when somebody has changed it or its time has come. */
    readAgain: ({ key, words, kind, read: was }: OfferedLine): LineOffer | null => {
      const isThere = linesOf(text.current).some((line) => keyOf(line.words) === key);
      const offer = isThere ? offerFor(words, kind, new Date()) : null;
      if (offer && JSON.stringify(offer.read) === JSON.stringify(was)) return offer;
      look();
      return null;
    },
    answer
  };
}
