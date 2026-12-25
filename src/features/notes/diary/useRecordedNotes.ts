import { detailsJustNow, record, recordWhenQuiet, withDetails } from '../../../core/diary/record';
import { useRecorded, type Recorders } from '../../../core/diary/useRecorded';
import { where } from '../../../core/diary/where';
import type { DiaryDetails } from '../../../domain/diary/actions';
import { countWords, noteFacts, noteLength, noteTicks } from '../../../domain/diary/facts';
import type { NoteItem, TrashedNoteItem } from '../../../domain/notes/types';
import { isNoteEffectivelyEmpty } from '../utils/noteSummary';
import { isSearched } from './useNotesPageDiary';

type Patch = Partial<Pick<NoteItem, 'title' | 'html'>>;

/** The parts of `useNotes` that change something because someone pressed or wrote something. */
interface Notes {
  notes: NoteItem[];
  trashedNotes: TrashedNoteItem[];
  activeNote?: NoteItem;
  createBlankNote: () => string;
  updateNote: (id: string, patch: Patch) => void;
  importCreatedNote: (payload: { title: string; html: string }) => string;
  togglePinNote: (id: string) => void;
  moveNoteToTrash: (id: string) => void;
  restoreNoteFromTrash: (id: string) => Promise<void>;
  deleteNotePermanently: (id: string, forcePurge?: boolean) => Promise<void>;
}

/** Writes a line in the action diary for each press that changes a note, and one for each sitting of writing. */
export const useRecordedNotes = <T extends Notes>(notes: T): T => useRecorded(notes, recorders);

const facts = (note: NoteItem | undefined): DiaryDetails => (note ? noteFacts(note, new Date()) : {});

/** The last empty note they opened. It is saved with its first words, and only then it is a new note. */
let begun: { note: NoteItem; isAdded: boolean } | null = null;

function recorders(notes: () => Notes): Recorders<Notes> {
  const find = (id: string) => notes().notes.find((one) => one.id === id);
  const inBin = (id: string) => notes().trashedNotes.find((one) => one.id === id);
  return {
    createBlankNote: () => (id) => {
      const now = Date.now();
      begun = { note: { id, title: '', html: '', createdAt: now, updatedAt: now }, isAdded: false };
    },
    updateNote: (id, patch) => {
      const mine = begun?.note.id === id ? begun : null;
      const note = find(id) ?? mine?.note;
      if (!note) return;
      if (mine && !mine.isAdded) {
        const next = { ...note, ...patch };
        if (isNoteEffectivelyEmpty(next.title, next.html)) return;
        mine.isAdded = true;
        record('note.add', id, { ...facts(next), how: 'typed', from: isSearched(patch.title) ? 'search' : undefined });
        // It opens with its first words in it, so these are not written again.
        if (notes().activeNote?.id !== id) {
          mine.note = next;
          where.madeNote = id;
          return;
        }
      }
      recordWriting(note, patch);
    },
    importCreatedNote: ({ title, html }) => (id) => {
      record('note.add', id, { words: countWords(title), chars: noteLength(html), how: 'file' });
      where.madeNote = id;
    },
    togglePinNote: (id) => {
      const note = find(id);
      if (note) record(note.pinned ? 'note.unpin' : 'note.pin', id, facts(note));
    },
    moveNoteToTrash: (id) => {
      const note = find(id);
      if (note) record('note.bin', id, facts(note));
    },
    restoreNoteFromTrash: (id) => record('note.restore', id, facts(inBin(id))),
    deleteNotePermanently: (id, forcePurge) =>
      record('note.erase', id, { ...facts(inBin(id)), again: forcePurge || undefined })
  };
}

/** After a longer pause, writing on is another sitting. */
const PAUSE_MS = 120_000;
interface Size { letters: number; steps: number; steps_done: number }
interface Sitting {
  was: NoteItem; now: NoteItem; size: Size; since: number; last: number; added: number; removed: number; changes: number;
  isSpoken: boolean;
}
let sitting: Sitting | null = null;
const measure = (html: string | undefined): Size => ({ letters: noteLength(html), ...noteTicks(html) });

/** What this writes was said, and not typed. */
export const asSpoken = <T>(write: (words: string) => T) => (words: string): T =>
  withDetails({ how: 'voice' }, () => write(words));

/** Comes with every letter. It becomes one line when they stop, or do something else. */
function recordWriting(note: NoteItem, patch: Patch): void {
  const at = Date.now();
  const mine: Sitting = sitting?.now.id === note.id ? sitting : {
    was: note, now: note, size: measure(note.html), since: at, last: at, added: 0, removed: 0, changes: 0, isSpoken: false
  };
  const before = mine.size;
  const now = { ...mine.now, ...patch };
  const size = patch.html === undefined ? before : measure(patch.html);
  if (before.steps === size.steps && Math.abs(before.steps_done - size.steps_done) === 1) {
    return record(size.steps_done > before.steps_done ? 'note.tick' : 'note.untick', note.id, facts(now));
  }

  sitting = Object.assign(mine, {
    now, size, last: at, changes: mine.changes + 1, added: mine.added + Math.max(0, size.letters - before.letters),
    removed: mine.removed + Math.max(0, before.letters - size.letters),
    isSpoken: mine.isSpoken || detailsJustNow().how === 'voice'
  });
  recordWhenQuiet('note-edit', () => {
    if (sitting === mine) sitting = null;
    const renamed = mine.now.title !== mine.was.title;
    // The editor can put a note in order when it is closed. That is not writing.
    if (!mine.added && !mine.removed && !renamed && mine.changes < 2) return;
    record('note.edit', note.id, {
      ...facts(mine.now), words_was: renamed ? countWords(mine.was.title) : undefined,
      chars_added: mine.added || undefined, chars_removed: mine.removed || undefined,
      seconds: (mine.last - mine.since) / 1000, how: mine.isSpoken ? 'voice' : undefined
    });
  }, PAUSE_MS);
}
