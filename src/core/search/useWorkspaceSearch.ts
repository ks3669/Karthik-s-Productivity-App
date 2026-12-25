import { useCallback, useEffect, useMemo, useState } from 'react';
import type { Share } from '../contributions/api';
import { refreshSharedNotesForSearch, SHARED_NOTES_UPDATED_EVENT } from '../contributions/sharedSearchCache';
import { recordModelAnswer } from '../diary/presses';
import { useSearchDiary } from '../diary/useSearchDiary';
import type { ModelLoadState } from '../ml/embeddings';
import { isBgeOptedIn } from '../ml/optIn';
import { createWorkspaceSearch } from './searchEngine';
import { smartSearchPhase, type WorkspaceSearchMode } from './smartSearchPhase';
import { useSearchScope, useSemanticSearch } from './useSemanticMatches';
import { useServerSearch } from './useServerSearch';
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
  const { uid, state: serverState, choose, retry } = useServerSearch(open && !context.locked);
  // Our own server reads for this account. In every other state, search works as it does without it.
  const server = serverState === 'on' ? uid : null;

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
    // The last one means that another tab or device changed something.
    const events = [
      'playground:notes-updated', 'playground:reminders-updated', SHARED_NOTES_UPDATED_EVENT, 'playground:storage-scope-changed'
    ];
    events.forEach((name) => window.addEventListener(name, load));
    return () => {
      ticket++;
      events.forEach((name) => window.removeEventListener(name, load));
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
    if (serverState === 'ask') return choose(true);
    if (serverState === 'on') return setRevision((n) => n + 1);
    if (serverState === 'failed' && semanticMode !== 'hybrid') return retry();
    recordModelAnswer('smart_search', true);
    void import('../ml/embeddings')
      .then(({ warmupBgeModel }) => warmupBgeModel())
      .catch(() => setModel((now) =>
        now.status === 'error' ? now : { status: 'error', message: 'Smart search could not start.' }
      ));
  }, [serverState, semanticMode, choose, retry]);
  const declineSmartSearch = useCallback(() => choose(false), [choose]);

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
  // Our server never reads notes from other people. Only the writer of a note may allow that.
  const mayRead = useCallback(({ id }: { id: string }) => {
    const share = data.sharedById.get(id);
    return !server || !share || share.owner === true;
  }, [server, data]);
  const readable = useMemo(() => (server ? data.notes.filter(mayRead) : data.notes), [server, data, mayRead]);
  const { matches, answered, readAll, progress } = useSemanticSearch(
    query, data.reminders, readable, complete && (!!server || semanticMode === 'hybrid'), revision, server
  );
  const phase = useMemo(
    () => smartSearchPhase(semanticMode, model, progress, serverState),
    [semanticMode, model, progress, serverState]
  );

  const merged = useMemo(() => {
    const words = { ...keywords, notes: keywords.notes.map((hit) => (mayRead(hit) ? hit : { ...hit, unread: true })) };
    // The model on our server is good enough that "nothing fits" is an answer too.
    const raw = search && (matches.length || (server && answered)) ? search.enrich(words, matches, limit, readAll) : words;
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
  }, [search, keywords, matches, answered, readAll, limit, data.sharedById, server, mayRead]);
  useSearchDiary(query, merged.reminders, merged.notes);

  return {
    ...merged,
    sharedById: data.sharedById,
    searchMode: server ? 'hybrid' as const : semanticMode,
    phase,
    enableSmartSearch,
    declineSmartSearch
  };
}
