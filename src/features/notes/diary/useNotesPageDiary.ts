import { useEffect } from 'react';
import { forgetQuiet, onDiaryBreak, record, recordWhenQuiet, safely } from '../../../core/diary/record';
import { justNow, screenClock, secondsOnScreen, where } from '../../../core/diary/where';
import { countWords, noteFacts } from '../../../domain/diary/facts';
import { titleFrom } from '../../../domain/notes/title';
import type { NoteItem } from '../../../domain/notes/types';

/** What the Notes page shows. */
interface NotesPageNow {
  /** The open note. */
  current: NoteItem | null;
  isWriting: boolean;
  /** It is new and still empty, so it is not saved. */
  isDraft: boolean;
  /** The shared note that is open instead. */
  sharedId?: string;
  /** The list, in its order on the screen. */
  rows: readonly { note?: NoteItem; shares: readonly { id: string }[] }[];
  sharedOnly: boolean;
  searchQuery: string;
  binOpen: boolean;
  binCount: number;
}

let page: NotesPageNow | null = null;
let open: { id: string; shared: boolean; empty: boolean; view: 'read' | 'edit'; since: number } | null = null;

/** The title of a new note is what they searched for: they pressed "Write it", as nothing was found. */
export const isSearched = (title: string | undefined): boolean =>
  Boolean(title && page?.rows.length === 0 && title === titleFrom(page.searchQuery));

/**
 * Writes down what people do on the Notes page that does not change a note: opening, reading, looking
 * for one. It only watches what the page shows, so the page needs a single call for all of it.
 */
export function useNotesPageDiary(now: NotesPageNow): void {
  useEffect(safely(() => {
    const was = page;
    page = now;
    watchOpen(was, now);
    if (was) watchList(was, now);
  }));
  useEffect(() => {
    // Hidden is not left. The clock stands still until they are back.
    const stop = onDiaryBreak((why) => { if (why !== 'hide') close(); });
    return () => {
      stop();
      safely(close)();
      page = null;
    };
  }, []);
}

/** They looked at the open note as a diagram. */
export const useDiagramDiary = (id: string, isOpen: boolean): void =>
  useEffect(() => { if (isOpen) record('note.diagram', id); }, [isOpen]);

const openId = (at: NotesPageNow | null) => at?.sharedId ?? (at?.binOpen ? undefined : at?.current?.id);

function watchOpen(was: NotesPageNow | null, now: NotesPageNow): void {
  const id = openId(now);
  if (id === openId(was)) {
    if (!open) return;
    if (now.isWriting) open.view = 'edit';
    open.empty &&= now.isDraft;
    return;
  }
  const fromNote = open && !open.shared;
  close();
  if (!id) return;
  const shared = Boolean(now.sharedId);
  const view = now.isWriting ? 'edit' : 'read';
  open = { id, shared, empty: !shared && now.isDraft, view, since: screenClock() };
  // After a jump, or from another note, the list was not what they chose from.
  const place = fromNote || justNow(where.jumpedAt) ? undefined : placeIn(was, id);
  if (shared) return record('share.open', id, { place });
  // What they just made opens by itself.
  const isMade = open.empty || where.madeNote === id;
  where.madeNote = '';
  if (isMade) return;
  record('note.open', id, {
    ...noteFacts(now.current!, new Date()), view, place, from: fromNote ? 'related' : undefined
  });
}

function placeIn(at: NotesPageNow | null, id: string): number | undefined {
  const place = at?.rows.findIndex(({ note, shares }) => note?.id === id || shares.some((share) => share.id === id));
  return place === undefined || place < 0 ? undefined : place + 1;
}

function close(): void {
  if (!open) return;
  const { id, shared, empty, view, since } = open;
  open = null;
  const seconds = secondsOnScreen(since);
  if (shared) record('share.close', id, { seconds });
  else if (empty) record('draft.drop', null, { kind: 'note', seconds });
  else record('note.close', id, { view, seconds });
}

function watchList(was: NotesPageNow, now: NotesPageNow): void {
  // A new note and a jump to a note show all notes again by themselves.
  if (now.sharedOnly !== was.sharedOnly && openId(now) === openId(was) && !justNow(where.jumpedAt)) {
    record('note.filter', null, { filter: now.sharedOnly ? 'shared' : 'all' });
  }
  if (now.binOpen && !was.binOpen) record('bin.open', null, { kind: 'note', count: now.binCount });

  const search = now.searchQuery.trim();
  if (search === was.searchQuery.trim()) return;
  if (!search) return forgetQuiet('note-search');
  recordWhenQuiet('note-search', () => record('search.run', null, {
    screen: 'notes', words: countWords(search), results: (page ?? now).rows.length
  }));
}
