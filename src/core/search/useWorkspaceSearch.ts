import { useEffect, useMemo, useState } from 'react';
import type { Share } from '../contributions/api';
import { SHARED_NOTES_UPDATED_EVENT } from '../contributions/sharedSearchCache';
import { isBgeOptedIn } from '../ml/optIn';
import { createWorkspaceSearch } from './searchEngine';
import { useSearchScope, useSemanticMatches } from './useSemanticMatches';
import {
  loadWorkspaceSearchData,
  readInitialWorkspaceSearchDataSync,
  type WorkspaceSearchData
} from './workspaceSearchData';

export type WorkspaceSearchMode = 'hybrid' | 'disabled' | 'not-cached';

const emptyData: WorkspaceSearchData = {
  notes: [],
  reminders: [],
  sharedById: new Map<string, Share>()
};

const emptyHits = { notes: [], reminders: [] };

export function useWorkspaceSearch(query: string, limit: number, open = true) {
  const context = useSearchScope();
  const [snapshot, setSnapshot] = useState<{ context: typeof context; data: WorkspaceSearchData }>(() => ({
    context,
    data: open && !context.locked ? readInitialWorkspaceSearchDataSync() : emptyData
  }));
  const [semanticMode, setSemanticMode] = useState<WorkspaceSearchMode>(() =>
    isBgeOptedIn() ? 'not-cached' : 'disabled'
  );

  useEffect(() => {
    if (!open || context.locked) {
      setSnapshot({ context, data: emptyData });
      return;
    }
    let ticket = 0;
    const load = () => {
      const id = ++ticket;
      void loadWorkspaceSearchData().then((data) => {
        if (id === ticket) setSnapshot({ context, data });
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

  // Check whether the on-device model is enabled & locally cached on this device (never downloads).
  useEffect(() => {
    if (!open || context.locked) return;
    let cancelled = false;
    const check = () => {
      if (!isBgeOptedIn()) {
        if (!cancelled) setSemanticMode('disabled');
        return;
      }
      void import('../ml/embeddings')
        .then(({ searchRuntimeAvailable }) => searchRuntimeAvailable())
        .then((ok) => {
          if (!cancelled) setSemanticMode(ok ? 'hybrid' : 'not-cached');
        })
        .catch(() => {
          if (!cancelled) setSemanticMode('not-cached');
        });
    };
    check();
    window.addEventListener('playground:local-ml', check);
    return () => {
      cancelled = true;
      window.removeEventListener('playground:local-ml', check);
    };
  }, [open, context.locked]);

  const data = open && context === snapshot.context ? snapshot.data : emptyData;
  const active = !!query.trim() && data !== emptyData;
  const search = useMemo(
    () => (active ? createWorkspaceSearch(data.notes, data.reminders) : null),
    [active, data]
  );
  const keywords = useMemo(() => search?.(query, limit) ?? emptyHits, [search, query, limit]);
  const matches = useSemanticMatches(query, data.reminders, data.notes, active);

  const merged = useMemo(() => {
    const raw = search && matches.length ? search.enrich(keywords, matches, limit) : keywords;
    if (data.sharedById.size === 0) return raw;
    return {
      reminders: raw.reminders,
      notes: raw.notes.map((hit) => {
        const share = data.sharedById.get(hit.id);
        return share ? { ...hit, shared: true, sharedPeer: share.name } : hit;
      })
    };
  }, [search, keywords, matches, limit, data.sharedById]);

  return {
    ...merged,
    sharedById: data.sharedById,
    searchMode: semanticMode
  };
}
