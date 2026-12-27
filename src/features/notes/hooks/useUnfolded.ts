import { useState } from 'react';
import type { NoteItem } from '../../../domain/notes/types';
import { foldOlder } from '../utils/foldOlder';

/** Which months of the list are open. They stay open while a note is read, and close when the page is left. */
export function useUnfolded(notes: NoteItem[]) {
  const [unfolded, setUnfolded] = useState<ReadonlySet<string>>(new Set());
  return {
    unfolded,
    toggle: (id: string) =>
      setUnfolded((open) => {
        const next = new Set(open);
        if (!next.delete(id)) next.add(id);
        return next;
      }),
    /** An older note that is asked for is not left behind its month. */
    unfoldFor: (noteId: string) => {
      const { folds } = foldOlder(notes.map((note) => ({ note, shares: [] })));
      const month = folds.find(({ rows }) => rows.some(({ note }) => note?.id === noteId));
      if (month) setUnfolded((open) => new Set(open).add(month.id));
    }
  };
}
