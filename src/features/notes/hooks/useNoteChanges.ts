import { useRef } from 'react';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import { useSay } from '../../../core/ui/useSay';
import type { NoteItem } from '../../../domain/notes/types';
import { noteName } from '../utils/noteSummary';
import type { useNotes } from './useNotes';

type Saved = Pick<
  ReturnType<typeof useNotes>,
  'togglePinNote' | 'moveNoteToTrash' | 'restoreNoteFromTrash' | 'dismissTrashNotice'
>;

interface List {
  isOpen: boolean;
  /** Opens the list where this note is, and lights it up. */
  show: (id: string) => void;
}

/** The page hears of a change a moment after it was saved, so what counts is the saved list. */
async function isSaved(id: string): Promise<boolean> {
  const saved = await localStore.get<NoteItem[]>(STORAGE_KEYS.NOTES, []);
  return Array.isArray(saved) && saved.some((note) => note?.id === id);
}

/**
 * Pinning, deleting and putting back. All of it happens at once and is said in the quiet line, with the
 * way back or the way there. Use it in the page, because the line drops its buttons when that is gone.
 */
export function useNoteChanges(saved: Saved, list: List) {
  const say = useSay();
  const latest = useRef(list);
  latest.current = list;

  const putBack = async (id: string) => {
    await saved.restoreNoteFromTrash(id).catch(() => undefined);
    return isSaved(id);
  };
  const sayPutBack = (note: NoteItem) =>
    say(`Put back: ${noteName(note)}`, { also: { label: 'Show it', run: () => latest.current.show(note.id) } });

  return {
    /** For an open note. In the list everybody sees where it goes. */
    pin(note: NoteItem) {
      const toggle = () => saved.togglePinNote(note.id);
      toggle();
      say(note.pinned ? 'No longer pinned' : 'Pinned to the top of your notes', { undo: toggle });
    },

    remove(note: NoteItem) {
      saved.moveNoteToTrash(note.id);
      say(`Moved to the Recycle Bin: ${noteName(note)}`, {
        undo: async () => {
          const isBack = await putBack(note.id);
          // That one is meant for somebody who looks at the bin.
          saved.dismissTrashNotice();
          if (!isBack) say('It was deleted for good on another device');
          // Whoever reads or writes another note by now stays there.
          else if (latest.current.isOpen) latest.current.show(note.id);
          else sayPutBack(note);
        }
      });
    },

    /** From the Recycle Bin. When it does not work, the bin itself says why. */
    async restore(note: NoteItem) {
      if (await putBack(note.id)) sayPutBack(note);
    }
  };
}
