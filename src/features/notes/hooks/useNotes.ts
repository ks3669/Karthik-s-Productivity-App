import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { localBridgeFetch } from '../../../core/bridge/localBridge';
import {
  createNotesSearchIndex,
  type NoteSearchHit
} from '../../../core/search/searchEngine';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import {
  getActiveUserScopeId,
  getLocalStorageJson,
  getScopedStorageKey
} from '../../../core/storage/scope';
import { isVisibleTrashItem } from '../../../core/storage/syncMerge';
import { useSavedLists } from '../../../core/storage/useSavedLists';
import { useTrashActions } from '../../../core/storage/useTrashActions';
import { uid } from '../../../core/utils/uid';
import { SEED_NOTES_10 } from '../../../domain/notes/seedNotes';
import type { NoteItem, TrashedNoteItem } from '../../../domain/notes/types';
import { isNoteEffectivelyEmpty } from '../utils/noteSummary';

function createBlankNoteItem(): NoteItem {
  const now = Date.now();
  return {
    id: uid(),
    title: '',
    html: '',
    createdAt: now,
    updatedAt: now
  };
}

/** A first-time guest starts with sample notes. Accounts start empty. */
function addSampleNotesOnce(): void {
  if (getActiveUserScopeId()) return;
  try {
    const seedKey = getScopedStorageKey(STORAGE_KEYS.NOTES_SEED_VERSION);
    if (window.localStorage.getItem(seedKey) === 'done') return;
    window.localStorage.setItem(seedKey, 'done');
    const saved = getLocalStorageJson<unknown>(STORAGE_KEYS.NOTES, []);
    const items = Array.isArray(saved) ? (saved as NoteItem[]) : [];
    const known = new Set(items.map((n) => n.id));
    const samples = SEED_NOTES_10.filter((seed) => !known.has(seed.id));
    void localStore.change(STORAGE_KEYS.NOTES, { items }, { items: [...items, ...samples] }).catch(() => {});
  } catch {
    // Without storage there are no samples.
  }
}

const NO_NOTES: NoteItem[] = [];

export function useNotes() {
  // Only on the first render, and before the list below is read, so that it has the samples.
  useState(addSampleNotesOnce);
  const { items: notes, bin: trashedNotes, loaded, change } =
    useSavedLists<NoteItem, TrashedNoteItem>(STORAGE_KEYS.NOTES, NO_NOTES);

  const [activeNoteId, setActiveNoteId] = useState<string>(() => notes[0]?.id ?? '');
  const [searchQuery, setSearchQuery] = useState('');
  const [savedLabel, setSavedLabel] = useState('Saved locally');
  const [draftNote, setDraftNote] = useState<NoteItem | null>(null);
  const draftNoteRef = useRef<NoteItem | null>(null);

  const restoreNoteMapper = useCallback((trashed: TrashedNoteItem, restoredAt: number): NoteItem => {
    const { deletedAt: _d, purged: _p, purgedAt: _pa, ...restored } = trashed;
    return { ...restored, updatedAt: restoredAt };
  }, []);

  const {
    pendingTrashIds,
    trashNotice,
    dismissTrashNotice,
    restoreItem: restoreNoteFromTrash,
    deleteItemPermanently: deleteNotePermanently
  } = useTrashActions<NoteItem, TrashedNoteItem>({
    activeKey: STORAGE_KEYS.NOTES,
    trashKey: STORAGE_KEYS.NOTES_TRASH,
    toActiveItem: restoreNoteMapper,
    onRestored: setActiveNoteId
  });

  const save = useCallback(
    (...args: Parameters<typeof change>) => {
      void change(...args);
      setSavedLabel('Saved');
    },
    [change]
  );

  useEffect(() => {
    if (!loaded) return;
    void localBridgeFetch('/api/notes', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes })
    });
  }, [loaded, notes]);

  // Stay on the open note, and on a new one that is still empty, when something else changes.
  useEffect(() => {
    setActiveNoteId((current) =>
      current === draftNoteRef.current?.id || notes.some((n) => n.id === current) ? current : notes[0]?.id ?? ''
    );
  }, [notes]);

  useEffect(() => {
    const onUpdate = (event: Event) => {
      const id = (event as CustomEvent<{ activeId?: string }>).detail?.activeId;
      if (id) setActiveNoteId(id);
    };
    window.addEventListener('playground:notes-updated', onUpdate);
    return () => window.removeEventListener('playground:notes-updated', onUpdate);
  }, []);

  const activeNote = useMemo(() => {
    if (draftNote && activeNoteId === draftNote.id) {
      return draftNote;
    }
    return notes.find((n) => n.id === activeNoteId) || notes[0];
  }, [activeNoteId, draftNote, notes]);

  const [indexedNotes, setIndexedNotes] = useState<NoteItem[]>(notes);
  const indexTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (searchQuery.trim().length > 0) {
      if (indexTimerRef.current !== null) {
        window.clearTimeout(indexTimerRef.current);
        indexTimerRef.current = null;
      }
      setIndexedNotes(notes);
      return;
    }
    if (indexTimerRef.current !== null) {
      window.clearTimeout(indexTimerRef.current);
    }
    indexTimerRef.current = window.setTimeout(() => {
      indexTimerRef.current = null;
      setIndexedNotes(notes);
    }, 1000);
    return () => {
      if (indexTimerRef.current !== null) {
        window.clearTimeout(indexTimerRef.current);
        indexTimerRef.current = null;
      }
    };
  }, [notes, searchQuery]);

  const notesSearchIndex = useMemo(() => createNotesSearchIndex(indexedNotes), [indexedNotes]);

  const { filteredNotes, searchHitsById } = useMemo(() => {
    const q = searchQuery.trim();
    if (!q) {
      const sorted = [...notes].sort(
        (a, b) => Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
      );
      return { filteredNotes: sorted, searchHitsById: {} as Record<string, NoteSearchHit> };
    }

    const hits = notesSearchIndex.search(q);
    const byId: Record<string, NoteSearchHit> = {};
    const scoreById = new Map<string, number>();
    hits.forEach((h) => {
      byId[h.id] = h;
      scoreById.set(h.id, h.score);
    });

    const matched = notes
      .filter((n) => byId[n.id])
      .sort((a, b) => {
        const pinDiff = Number(Boolean(b.pinned)) - Number(Boolean(a.pinned));
        if (pinDiff !== 0) return pinDiff;
        return (scoreById.get(b.id) ?? 0) - (scoreById.get(a.id) ?? 0);
      });

    return { filteredNotes: matched, searchHitsById: byId };
  }, [notes, notesSearchIndex, searchQuery]);

  const updateNote = useCallback(
    (id: string, patch: Partial<Pick<NoteItem, 'title' | 'html'>>) => {
      const draft = draftNoteRef.current;
      if (draft?.id === id) {
        const written: NoteItem = { ...draft, ...patch, updatedAt: Date.now() };
        const empty = isNoteEffectivelyEmpty(written.title, written.html);
        draftNoteRef.current = empty ? written : null;
        setDraftNote(draftNoteRef.current);
        if (!empty) save(({ items }) => ({ items: [written, ...items] }), id);
        return;
      }
      save(({ items }) => ({
        items: items.map((n) => (n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n))
      }), id);
    },
    [save]
  );

  const linkShare = (id: string, shareId: string) => {
    save(({ items }) => ({
      items: items.map((note) => note.id === id && !note.shareIds?.includes(shareId)
        ? { ...note, shareIds: [...(note.shareIds ?? []), shareId] }
        : note)
    }));
  };

  const createBlankNote = useCallback(() => {
    const blank = createBlankNoteItem();
    draftNoteRef.current = blank;
    setDraftNote(blank);
    setActiveNoteId(blank.id);
    return blank.id;
  }, []);

  const importCreatedNote = useCallback(
    (payload: { title: string; html: string }) => {
      const now = Date.now();
      const created: NoteItem = {
        id: uid(),
        title: payload.title.trim() || 'Imported Note',
        html: payload.html,
        createdAt: now,
        updatedAt: now
      };
      draftNoteRef.current = null;
      setDraftNote(null);
      save(({ items }) => ({ items: [created, ...items] }));
      setActiveNoteId(created.id);
      return created.id;
    },
    [save]
  );

  const discardDraft = useCallback(() => {
    const draft = draftNoteRef.current;
    if (!draft) return;
    draftNoteRef.current = null;
    setDraftNote(null);
    setActiveNoteId((cur) => (cur === draft.id ? notes[0]?.id ?? '' : cur));
  }, [notes]);

  const togglePinNote = useCallback(
    (id: string) =>
      save(({ items }) => ({ items: items.map((n) => (n.id === id ? { ...n, pinned: !n.pinned } : n)) })),
    [save]
  );

  const moveNoteToTrash = useCallback(
    (id: string) =>
      save(({ items, bin }) => {
        const target = items.find((n) => n.id === id);
        if (!target) return {};
        return {
          items: items.filter((n) => n.id !== id),
          bin: [{ ...target, deletedAt: Date.now() }, ...bin.filter((t) => t.id !== id)]
        };
      }),
    [save]
  );

  const visibleTrashedNotes = useMemo(
    () => trashedNotes.filter(isVisibleTrashItem),
    [trashedNotes]
  );

  return {
    notes,
    trashedNotes: visibleTrashedNotes,
    pendingTrashIds,
    trashNotice,
    dismissTrashNotice,
    filteredNotes,
    searchHitsById,
    notesSearchIndex,
    activeNote,
    activeNoteId,
    setActiveNoteId,
    searchQuery,
    setSearchQuery,
    savedLabel: draftNote && activeNoteId === draftNote.id ? 'Draft (empty)' : savedLabel,
    isDraftActive: Boolean(draftNote && activeNoteId === draftNote.id),
    linkShare,
    updateNote,
    createBlankNote,
    importCreatedNote,
    discardDraft,
    togglePinNote,
    moveNoteToTrash,
    restoreNoteFromTrash,
    deleteNotePermanently
  };
}
