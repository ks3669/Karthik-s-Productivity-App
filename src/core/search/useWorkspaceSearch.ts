import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Share } from '../contributions/api';
import { refreshSharedNotesForSearch, SHARED_NOTES_UPDATED_EVENT } from '../contributions/sharedSearchCache';
import type { ModelLoadState } from '../ml/embeddings';
import { isBgeOptedIn } from '../ml/optIn';
import { createWorkspaceSearch } from './searchEngine';
import { smartSearchPhase, type WorkspaceSearchMode } from './smartSearchPhase';
import { useSearchScope, useSemanticSearch } from './useSemanticMatches';
import {
  loadWorkspaceSearchData,
  readInitialWorkspaceSearchDataSync,
  type WorkspaceSearchData
} from './workspaceSearchData';

const emptyData: WorkspaceSearchData = {
  notes: [],
  reminders: [],
  sharedById: new Map<string, Share>()
};

const emptyHits = { notes: [], reminders: [] };

export function useWorkspaceSearch(query: string, limit: number, open = true) {
  const context = useSearchScope();
  const [snapshot, setSnapshot] = useState<{
    context: typeof context; data: WorkspaceSearchData; loaded: boolean;
  }>(() => ({
    context,
    loaded: false,
    data: open && !context.locked ? readInitialWorkspaceSearchDataSync() : emptyData
  }));
  const [semanticMode, setSemanticMode] = useState<WorkspaceSearchMode>(() =>
    isBgeOptedIn() ? 'checking' : 'disabled'
  );
  const [model, setModel] = useState<ModelLoadState>({ status: 'disabled' });
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    if (!open || context.locked) {
      setSnapshot({ context, data: emptyData, loaded: false });
      return;
    }
    let ticket = 0;
    const load = () => {
      const id = ++ticket;
      void loadWorkspaceSearchData().then((data) => {
        if (id === ticket) setSnapshot({ context, data, loaded: true });
      });
    };
    load();
    window.addEventListener('playground:notes-updated', load);
    window.addEventListener('playground:reminders-updated', load);
    window.addEventListener(SHARED_NOTES_UPDATED_EVENT, load);
    return () => {
      ticket++;
      window.removeEventListener('playground:notes-updated', load);
      window.removeEventListener('playground:reminders-updated', load);
      window.removeEventListener(SHARED_NOTES_UPDATED_EVENT, load);
    };
  }, [context, open]);

  const searching = open && !context.locked && !!query.trim();
  useEffect(() => {
    if (searching) void refreshSharedNotesForSearch();
  }, [searching, context]);

  // Check whether the on-device model is enabled & locally cached on this device (never downloads).
  useEffect(() => {
    if (!open || context.locked) return;
    let cancelled = false;
    let unsubscribe: (() => void) | undefined;
    const embeddings = import('../ml/embeddings');
    embeddings
      .then(({ subscribeBgeState }) => {
        if (!cancelled) unsubscribe = subscribeBgeState(setModel);
      })
      .catch(() => { /* Keyword search needs no model. */ });
    const check = () => {
      if (!isBgeOptedIn()) {
        setSemanticMode('disabled');
        return;
      }
      void embeddings
        .then(({ searchRuntimeAvailable }) => searchRuntimeAvailable())
        .then((ok) => {
          if (cancelled || !isBgeOptedIn()) return;
          setSemanticMode(ok ? 'hybrid' : 'not-cached');
          // A repaired model needs a fresh read even when the mode is unchanged.
          setRevision((n) => n + 1);
        })
        .catch(() => {
          if (!cancelled) setSemanticMode('not-cached');
        });
    };
    check();
    window.addEventListener('playground:local-ml', check);
    return () => {
      cancelled = true;
      unsubscribe?.();
      window.removeEventListener('playground:local-ml', check);
    };
  }, [open, context.locked]);

  // Runs only from an explicit click: this is the one path that may download.
  const enableSmartSearch = useCallback(() => {
    void import('../ml/embeddings')
      .then(({ warmupBgeModel }) => warmupBgeModel())
      .catch(() => setModel((now) =>
        now.status === 'error' ? now : { status: 'error', message: 'Smart search could not start.' }
      ));
  }, []);

  const data = open && context === snapshot.context ? snapshot.data : emptyData;
  const active = !!query.trim() && data !== emptyData;
  const search = useMemo(
    () => (active ? createWorkspaceSearch(data.notes, data.reminders) : null),
    [active, data]
  );
  const keywords = useMemo(() => search?.(query, limit) ?? emptyHits, [search, query, limit]);
  // The instant snapshot can be partial. Reading it would discard saved work for
  // every note still loading, so wait for the complete workspace.
  const complete = data !== emptyData && snapshot.loaded;
  const { matches, readAll, progress } = useSemanticSearch(
    query, data.reminders, data.notes, complete && semanticMode === 'hybrid', revision
  );
  const phase = useMemo(() => smartSearchPhase(semanticMode, model, progress), [semanticMode, model, progress]);

  const merged = useMemo(() => {
    const raw = search && matches.length ? search.enrich(keywords, matches, limit, readAll) : keywords;
    if (data.sharedById.size === 0) return raw;
    return {
      reminders: raw.reminders,
      notes: raw.notes.map((hit) => {
        const share = data.sharedById.get(hit.id);
        if (!share) return hit;
        const others = (hit.copies ?? 1) - 1;
        return { ...hit, shared: true, sharedPeer: share.name + (others > 0 ? ` +${others}` : '') };
      })
    };
  }, [search, keywords, matches, readAll, limit, data.sharedById]);

  return {
    ...merged,
    sharedById: data.sharedById,
    searchMode: semanticMode,
    phase,
    enableSmartSearch
  };
}
