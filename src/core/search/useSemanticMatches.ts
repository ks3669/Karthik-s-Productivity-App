import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { NoteItem } from '../../domain/notes/types';
import type { ReminderItem } from '../../domain/reminders/types';
import { getE2eeState, isVaultLockedForUser, subscribeE2eeState } from '../crypto/e2eeSession';
import { isBgeOptedIn } from '../ml/optIn';
import { getActiveUserScopeId } from '../storage/scope';
import { findDejaVuMatches, type DejaVuCandidate, type DejaVuMatch } from './similarity';

const empty: DejaVuMatch[] = [];

function subscribe(refresh: () => void) {
  const events = ['playground:local-ml', 'playground:storage-scope-changed', 'storage'];
  events.forEach(name => window.addEventListener(name, refresh));
  document.addEventListener('visibilitychange', refresh);
  return () => {
    events.forEach(name => window.removeEventListener(name, refresh));
    document.removeEventListener('visibilitychange', refresh);
  };
}

export function useSearchScope() {
  const scope = useSyncExternalStore(subscribe, getActiveUserScopeId);
  const vault = useSyncExternalStore(subscribeE2eeState, getE2eeState);
  return useMemo(() => ({ scope, vault, locked: !!scope && isVaultLockedForUser(scope) }), [scope, vault]);
}

function available() {
  return !document.hidden && isBgeOptedIn();
}

// An absent notes argument means reminder composition, where the note library
// is loaded lazily. Home and the palette already have an authorized snapshot.
export function useSemanticMatches(query: string, reminders: ReminderItem[], notes?: NoteItem[], enabled = true) {
  const context = useSearchScope();
  const visible = useSyncExternalStore(subscribe, available);
  const workspace = !!notes;
  const term = query.trim().slice(0, 360);
  const eligible = term.length >= (workspace ? 3 : 5) && /[a-z]/i.test(term);
  const active = enabled && visible && !context.locked && (!workspace || eligible);
  const session = useMemo(() => ({ active, notes, reminders, context }), [active, notes, reminders, context]);
  const [index, setIndex] = useState<{ session: typeof session; rows: DejaVuCandidate[] }>();
  const [vector, setVector] = useState<{ session: typeof session; term: string; data: number[] }>();

  useEffect(() => {
    setIndex(undefined);
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      void import('./semanticIndex').then(async ({ buildSemanticIndex, loadLocalNotes }) => {
        const source = notes ?? await loadLocalNotes();
        if (signal.aborted) return;
        await buildSemanticIndex(source, reminders, workspace, signal, rows => {
          if (!signal.aborted) setIndex({ session, rows });
        });
      }).catch(() => { /* Keyword search stays available offline. */ });
    }, workspace ? 320 : 900);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [active, session, notes, reminders, workspace]);

  const ready = index?.session === session;
  useEffect(() => {
    setVector(undefined);
    if (!ready || !eligible) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      void import('../ml/embeddings').then(async ({ embedLocalText, searchRuntimeAvailable }) => {
        if (workspace && !await searchRuntimeAvailable()) return;
        if (cancelled || !available()) return;
        const data = await embedLocalText(term);
        if (!cancelled && data) setVector({ session, term, data });
      }).catch(() => { /* Optional enrichment only. */ });
    }, 320);
    return () => { cancelled = true; clearTimeout(timer); };
  }, [ready, eligible, session, term, workspace]);

  return useMemo(() => {
    if (!ready || !index || vector?.session !== session || vector.term !== term) return empty;
    return findDejaVuMatches(vector.data, index.rows, {
      minScore: 0.68, limit: workspace ? 16 : 2, queryTitle: term
    });
  }, [index, ready, vector, session, term, workspace]);
}
