import { useEffect, useMemo, useState } from 'react';
import {
  readSharedNoteCache, SHARED_NOTES_UPDATED_EVENT, sharedEntriesToSearchNotes, type CachedSharedNote
} from '../contributions/sharedSearchCache';
import { groupCopies } from '../contributions/api';
import { createNotesSearchIndex, type NoteSearchHit } from './searchEngine';
import { useSearchScope } from './useSemanticMatches';

export interface SharedTextHit {
  /** False until the shared copy has been opened on this device. */
  read: boolean;
  hit?: NoteSearchHit;
}

/** Searches the text of shared copies already opened on this device, keyed by share. */
export function useSharedTextHits(query: string): Map<string, SharedTextHit> {
  const context = useSearchScope();
  const [saved, setSaved] = useState<{ context: typeof context; entries: CachedSharedNote[] }>();
  useEffect(() => {
    if (context.locked) return;
    let ticket = 0;
    const load = () => {
      const id = ++ticket;
      void readSharedNoteCache().then((entries) => {
        if (id === ticket) setSaved({ context, entries });
      });
    };
    load();
    window.addEventListener(SHARED_NOTES_UPDATED_EVENT, load);
    return () => {
      ticket = -1;
      window.removeEventListener(SHARED_NOTES_UPDATED_EVENT, load);
    };
  }, [context]);

  // Never show one account's shared text to the next one on this browser.
  const entries = saved?.context === context && !context.locked ? saved.entries : undefined;
  const active = !!query.trim();
  const source = useMemo(() => {
    if (!active || !entries?.length) return null;
    const { notes, shareById } = sharedEntriesToSearchNotes(entries);
    const groups = new Map(groupCopies(entries).flatMap((group) => group.map(({ id }) => [id, group])));
    return { notes, shareById, groups, index: createNotesSearchIndex(notes) };
  }, [active, entries]);
  return useMemo(() => {
    const result = new Map<string, SharedTextHit>();
    if (!source) return result;
    const hits = new Map(source.index.search(query).map((hit) => [hit.id, hit]));
    for (const note of source.notes) {
      // Everyone on one shared copy finds the same text.
      for (const { id } of source.groups.get(source.shareById.get(note.id)!.id)!)
        result.set(id, { read: !!note.html, hit: hits.get(note.id) });
    }
    return result;
  }, [source, query]);
}
