import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { NoteItem } from '../../domain/notes/types';
import type { ReminderItem } from '../../domain/reminders/types';
import { getE2eeState, isVaultLockedForUser, subscribeE2eeState } from '../crypto/e2eeSession';
import { isBgeOptedIn } from '../ml/optIn';
import { getActiveUserScopeId } from '../storage/scope';
import {
  findDejaVuMatches, SEARCH_LIMITS, SUGGESTION_MIN_SCORE, type DejaVuCandidate, type DejaVuMatch
} from './similarity';
import type { SemanticProgress } from './smartSearchPhase';

const empty: DejaVuMatch[] = [];
const idleProgress: SemanticProgress = { status: 'idle', done: 0, total: 0 };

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

export function useSemanticMatches(query: string, reminders: ReminderItem[], notes?: NoteItem[], enabled = true) {
  return useSemanticSearch(query, reminders, notes, enabled).matches;
}

// An absent notes argument means reminder composition, where the note library
// is loaded lazily. Home and the palette already have an authorized snapshot.
// Changing `revision` starts over, for example after the model was repaired.
export function useSemanticSearch(
  query: string, reminders: ReminderItem[], notes?: NoteItem[], enabled = true, revision = 0
): { matches: DejaVuMatch[]; readAll: boolean; progress: SemanticProgress } {
  const context = useSearchScope();
  const visible = useSyncExternalStore(subscribe, available);
  const workspace = !!notes;
  const term = query.trim().slice(0, 360);
  const eligible = term.length >= (workspace ? 3 : 5) && /[a-z]/i.test(term);
  // Workspaces are read before the first keystroke. Vault accounts never store
  // vectors on disk, so reading ahead would repeat all the work on every visit.
  const readAhead = workspace && context.vault.status !== 'unlocked';
  const active = enabled && visible && !context.locked && (!workspace || readAhead || eligible);
  const session = useMemo(
    () => ({ active, notes, reminders, context, revision }),
    [active, notes, reminders, context, revision]
  );
  const [index, setIndex] = useState<{
    session: typeof session; rows: DejaVuCandidate[]; total: number; whole: boolean;
    status: 'reading' | 'ready' | 'failed';
  }>();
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
        const complete = await buildSemanticIndex(source, reminders, workspace, signal, (rows, total, whole) => {
          if (!signal.aborted) setIndex({ session, rows, total, whole, status: 'reading' });
        });
        finish(complete ? 'ready' : 'failed');
      }).catch(() => finish('failed')); // Keyword search stays available.
    }, workspace ? 320 : 900);
    // Keep whatever was read, so a late failure never removes earlier matches.
    function finish(status: 'ready' | 'failed') {
      if (signal.aborted) return;
      setIndex(prev => prev?.session === session
        ? { ...prev, status }
        : { session, rows: [], total: 0, whole: true, status });
    }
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

  const matches = useMemo(() => {
    if (!ready || !index || vector?.session !== session || vector.term !== term) return empty;
    return findDejaVuMatches(vector.data, index.rows, {
      ...(workspace ? SEARCH_LIMITS : { minScore: SUGGESTION_MIN_SCORE, limit: 2 }),
      queryTitle: term
    });
  }, [index, ready, vector, session, term, workspace]);

  const readAll = ready && index.status === 'ready' && index.whole && index.rows.length === index.total;
  const progress = useMemo<SemanticProgress>(() => {
    if (!active) return idleProgress;
    if (!ready || !index) return { status: 'reading', done: 0, total: 0 };
    return { status: index.status, done: index.rows.length, total: index.total };
  }, [active, ready, index]);
  return { matches, readAll, progress };
}
