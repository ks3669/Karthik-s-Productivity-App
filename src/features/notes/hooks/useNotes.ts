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

function mergeSeedNotesOnce(existing: NoteItem[]): { merged: NoteItem[]; changed: boolean } {
  // Only seed sample notes for Guest workspace so signed-up accounts stay cleanly isolated.
  if (getActiveUserScopeId()) {
    return { merged: existing, changed: false };
  }
  try {
    const seedKey = getScopedStorageKey(STORAGE_KEYS.NOTES_SEED_VERSION);
    if (window.localStorage.getItem(seedKey) === 'done') {
      return { merged: existing, changed: false };
    }
    const existingIds = new Set(existing.map((n) => n.id));
    const missingSeeds = SEED_NOTES_10.filter((seed) => !existingIds.has(seed.id));
    window.localStorage.setItem(seedKey, 'done');
    if (missingSeeds.length === 0) {
      return { merged: existing, changed: false };
    }
    return { merged: [...existing, ...missingSeeds], changed: true };
  } catch {
    return { merged: existing, changed: false };
  }
}

export function useNotes() {
  const [notes, setNotes] = useState<NoteItem[]>(() => {
    const raw = getLocalStorageJson<unknown>(STORAGE_KEYS.NOTES, []);
    const base = Array.isArray(raw) ? (raw as NoteItem[]) : [];
    const { merged, changed } = mergeSeedNotesOnce(base);
    if (changed) {
      try {
        window.localStorage.setItem(getScopedStorageKey(STORAGE_KEYS.NOTES), JSON.stringify(merged));
      } catch {
        // Quota fallback.
      }
    }
    return merged;
  });

  const [activeNoteId, setActiveNoteId] = useState<string>(() => notes[0]?.id ?? '');
  const [searchQuery, setSearchQuery] = useState('');
  const [savedLabel, setSavedLabel] = useState('Saved locally');
  const [draftNote, setDraftNote] = useState<NoteItem | null>(null);
  const draftNoteRef = useRef<NoteItem | null>(null);
  const [trashedNotes, setTrashedNotes] = useState<TrashedNoteItem[]>(() => {
    const raw = getLocalStorageJson<unknown>(STORAGE_KEYS.NOTES_TRASH, []);
    return Array.isArray(raw) ? (raw as TrashedNoteItem[]) : [];
  });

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

  const pendingSaveRef = useRef<NoteItem[] | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const flushNotesPersist = useCallback(() => {
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const pending = pendingSaveRef.current;
    if (!pending) return;
    pendingSaveRef.current = null;
    void localStore.set(STORAGE_KEYS.NOTES, pending);
    void localBridgeFetch('/api/notes', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ notes: pending })
    });
    setSavedLabel('Saved');
  }, []);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushNotesPersist();
    };
    window.addEventListener('playground:before-vault-lock', flushNotesPersist);
    window.addEventListener('pagehide', flushNotesPersist);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('playground:before-vault-lock', flushNotesPersist);
      window.removeEventListener('pagehide', flushNotesPersist);
      document.removeEventListener('visibilitychange', onVisibility);
      flushNotesPersist();
    };
  }, [flushNotesPersist]);

  useEffect(() => {
    let mounted = true;
    const loadFromStore = (preferredId?: string) => {
      localStore.get<NoteItem[]>(STORAGE_KEYS.NOTES, []).then((loaded) => {
        if (!mounted) return;
        const base = Array.isArray(loaded) ? loaded : [];
        const existingIds = new Set(base.map((n) => n.id));
        // Also merge any missing seed notes if IndexedDB already had an older list.
        setNotes((current) => {
          const extras = current.filter((n) => !existingIds.has(n.id));
          const combined = base.length > 0 ? [...base, ...extras] : current;
          if (extras.length > 0 && combined.length > base.length) {
            void localStore.set(STORAGE_KEYS.NOTES, combined);
          }
          if (preferredId && combined.some((n) => n.id === preferredId)) {
            setActiveNoteId(preferredId);
          } else if (combined[0]) {
            setActiveNoteId((cur) => (combined.some((n) => n.id === cur) ? cur : combined[0].id));
          }
          if (combined.length > 0) {
            void localBridgeFetch('/api/notes', {
              method: 'PUT',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ notes: combined })
            });
          }
          return combined;
        });
      });
      localStore.get<TrashedNoteItem[]>(STORAGE_KEYS.NOTES_TRASH, []).then((loadedTrash) => {
        if (!mounted) return;
        if (Array.isArray(loadedTrash)) {
          setTrashedNotes(loadedTrash);
        }
      });
    };

    loadFromStore();

    const onExternalUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ external?: boolean; activeId?: string }>).detail;
      if (detail?.external) {
        loadFromStore(detail.activeId);
      }
    };
    const onScopeChange = () => {
      localStore.get<NoteItem[]>(STORAGE_KEYS.NOTES, []).then((loaded) => {
        if (!mounted) return;
        const next = Array.isArray(loaded) ? loaded : [];
        setNotes(next);
        // Stay on the open note when another tab or device changed something.
        setActiveNoteId((current) => next.some((n) => n.id === current) ? current : next[0]?.id ?? '');
      });
      localStore.get<TrashedNoteItem[]>(STORAGE_KEYS.NOTES_TRASH, []).then((loadedTrash) => {
        if (mounted) setTrashedNotes(Array.isArray(loadedTrash) ? loadedTrash : []);
      });
    };

    window.addEventListener('playground:notes-updated', onExternalUpdate);
    window.addEventListener('playground:storage-scope-changed', onScopeChange);

    return () => {
      mounted = false;
      window.removeEventListener('playground:notes-updated', onExternalUpdate);
      window.removeEventListener('playground:storage-scope-changed', onScopeChange);
    };
  }, []);

  const persistNotes = useCallback(
    (nextNotes: NoteItem[], { immediate = false } = {}) => {
      pendingSaveRef.current = nextNotes;
      if (immediate) {
        flushNotesPersist();
        return;
      }
      setSavedLabel('Saving...');
      if (saveTimerRef.current !== null) {
        window.clearTimeout(saveTimerRef.current);
      }
      saveTimerRef.current = window.setTimeout(() => {
        flushNotesPersist();
      }, 250);
    },
    [flushNotesPersist]
  );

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
      const pendingDraft = draftNoteRef.current;
      if (pendingDraft && pendingDraft.id === id) {
        const merged: NoteItem = { ...pendingDraft, ...patch, updatedAt: Date.now() };
        if (isNoteEffectivelyEmpty(merged.title, merged.html)) {
          draftNoteRef.current = merged;
          setDraftNote(merged);
          return;
        }
        draftNoteRef.current = null;
        setDraftNote(null);
        setNotes((prev) => {
          const next = [merged, ...prev];
          persistNotes(next, { immediate: true });
          return next;
        });
        return;
      }

      setNotes((prev) => {
        const next = prev.map((n) =>
          n.id === id ? { ...n, ...patch, updatedAt: Date.now() } : n
        );
        persistNotes(next, { immediate: true });
        return next;
      });
    },
    [persistNotes]
  );

  const linkShare = (id: string, shareId: string) => {
    setNotes(current => {
      const source = current.find(note => note.id === id);
      if (!source || source.shareIds?.includes(shareId)) return current;
      const next = current.map(note => note.id === id
        ? { ...note, shareIds: [...(note.shareIds ?? []), shareId] }
        : note);
      persistNotes(next, { immediate: true });
      return next;
    });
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
      setNotes((prev) => {
        const next = [created, ...prev];
        persistNotes(next, { immediate: true });
        return next;
      });
      setActiveNoteId(created.id);
      return created.id;
    },
    [persistNotes]
  );

  const discardDraft = useCallback(() => {
    const draft = draftNoteRef.current;
    if (!draft) return;
    draftNoteRef.current = null;
    setDraftNote(null);
    setActiveNoteId((cur) => (cur === draft.id ? notes[0]?.id ?? '' : cur));
  }, [notes]);

  const togglePinNote = useCallback(
    (id: string) => {
      setNotes((prev) => {
        const next = prev.map((n) => (n.id === id ? { ...n, pinned: !n.pinned } : n));
        persistNotes(next, { immediate: true });
        return next;
      });
    },
    [persistNotes]
  );

  const persistTrash = useCallback((nextTrash: TrashedNoteItem[]) => {
    void localStore.set(STORAGE_KEYS.NOTES_TRASH, nextTrash);
  }, []);

  const moveNoteToTrash = useCallback(
    (id: string) => {
      const target = notes.find((n) => n.id === id);
      if (!target) return;

      const nextNotes = notes.filter((n) => n.id !== id);
      setNotes(nextNotes);
      persistNotes(nextNotes, { immediate: true });

      if (activeNoteId === id) {
        setActiveNoteId(nextNotes[0]?.id ?? '');
      }

      const nextTrash: TrashedNoteItem[] = [
        { ...target, deletedAt: Date.now() },
        ...trashedNotes.filter((t) => t.id !== id)
      ];
      setTrashedNotes(nextTrash);
      persistTrash(nextTrash);
    },
    [activeNoteId, notes, persistNotes, persistTrash, trashedNotes]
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
