import { useEffect, useState } from 'react';
import type { NoteItem } from '../../domain/notes/types';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { getActiveUserScopeId } from '../storage/scope';

/**
 * One saved note, for a part of the app that only shows it. Undefined until it was read, and null when it is not
 * there: deleted, or written by another account.
 */
export function useSavedNote(id: string): NoteItem | null | undefined {
  const [saved, setSaved] = useState<{ owner: string | null; id: string; note: NoteItem | null }>();
  useEffect(() => {
    let asked = 0;
    const read = () => {
      const mine = ++asked;
      const owner = getActiveUserScopeId();
      localStore.get<unknown>(STORAGE_KEYS.NOTES, null).then(
        (all) => {
          // A slow answer must not take the place of a newer one.
          if (mine !== asked) return;
          const note = (Array.isArray(all) ? all : []).find((one) => one?.id === id && !one.purged) ?? null;
          setSaved({ owner, id, note });
        },
        () => {}
      );
    };
    read();
    window.addEventListener('playground:notes-updated', read);
    window.addEventListener('playground:storage-scope-changed', read);
    return () => {
      asked = -1;
      window.removeEventListener('playground:notes-updated', read);
      window.removeEventListener('playground:storage-scope-changed', read);
    };
  }, [id]);
  // What was read for one account is never shown to the next.
  return saved?.owner === getActiveUserScopeId() && saved?.id === id ? saved.note : undefined;
}
