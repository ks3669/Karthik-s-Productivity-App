import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { NoteItem } from '../../domain/notes/types';
import type { ReminderItem } from '../../domain/reminders/types';
import { getE2eeState, isVaultLockedForUser, subscribeE2eeState } from '../crypto/e2eeSession';
import { isBgeOptedIn } from '../ml/optIn';
import { getActiveUserScopeId } from '../storage/scope';
import { readOnServer, SERVER_SEARCH_LIMITS, wakeServer } from './serverSearch';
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

const available = (server?: string | null) => !document.hidden && (!!server || isBgeOptedIn());

export function useSemanticMatches(query: string, reminders: ReminderItem[], notes?: NoteItem[], enabled = true) {
  return useSemanticSearch(query, reminders, notes, enabled).matches;
}

function canIndex(
  enabled: boolean, visible: boolean, context: ReturnType<typeof useSearchScope>,
  workspace: boolean, eligible: boolean
) {
  const readAhead = workspace && context.vault.status !== 'unlocked';
  return enabled && visible && !context.locked && (!workspace || readAhead || eligible);
}

// An absent notes argument means reminder composition, where the note library
// is loaded lazily. Home and the palette already have an authorized snapshot.
// Changing `revision` starts over, for example after the model was repaired.
// `server` is the account that lets our own server read. Otherwise it all happens on this device.
export function useSemanticSearch(
  query: string, reminders: ReminderItem[], notes?: NoteItem[], enabled = true, revision = 0,
  server: string | null = null
): { matches: DejaVuMatch[]; answered: boolean; readAll: boolean; progress: SemanticProgress } {
  const context = useSearchScope();
  const visible = useSyncExternalStore(subscribe, () => available(server));
  const workspace = !!notes;
  const term = query.trim().slice(0, 360);
  const eligible = term.length >= (workspace ? 3 : 5) && /[a-z]/i.test(term);
  // Workspaces are read before the first keystroke. Vault accounts never store
  // vectors on disk, so reading ahead would repeat all the work on every visit.
  const active = canIndex(enabled, visible, context, workspace, eligible);
  const session = useMemo(
    () => ({ active, notes, reminders, context, revision, server }),
    [active, notes, reminders, context, revision, server]
  );
  const [index, setIndex] = useState<{
    session: typeof session; rows: DejaVuCandidate[]; total: number; whole: boolean;
    status: 'reading' | 'ready' | 'failed';
  }>();
  // `data` is null when our server could not read the search.
  const [vector, setVector] = useState<{ session: typeof session; term: string; data: ArrayLike<number> | null }>();

  useEffect(() => {
    setIndex(undefined);
    if (!active) return;
    const controller = new AbortController();
    const { signal } = controller;
    const publish = (rows: DejaVuCandidate[], total: number, whole: boolean) => {
      if (!signal.aborted) setIndex({ session, rows, total, whole, status: 'reading' });
    };
    const timer = setTimeout(() => {
      const build = server && notes
        ? import('./serverIndex').then(({ buildServerIndex }) =>
          buildServerIndex(server, notes, reminders, signal, publish))
        : import('./semanticIndex').then(async ({ buildSemanticIndex, loadLocalNotes }) => {
          const source = notes ?? await loadLocalNotes();
          return !signal.aborted && buildSemanticIndex(source, reminders, workspace, signal, publish);
        });
      void build.then((complete) => finish(complete ? 'ready' : 'failed'))
        .catch(() => finish('failed')); // Keyword search stays available.
    }, workspace ? 320 : 900);
    // Keep whatever was read, so a late failure never removes earlier matches.
    function finish(status: 'ready' | 'failed') {
      if (signal.aborted) return;
      setIndex(prev => prev?.session === session
        ? { ...prev, status }
        : { session, rows: [], total: 0, whole: true, status });
    }
    return () => { controller.abort(); clearTimeout(timer); };
  }, [active, session, notes, reminders, workspace, server]);

  const typing = active && !!term;
  useEffect(() => {
    if (server && typing) wakeServer(server);
  }, [server, typing]);

  const ready = index?.session === session;
  useEffect(() => {
    setVector(undefined);
    if (!ready || !eligible) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(() => {
      const read = server
        ? readOnServer(server, [term], signal).then((codes) => codes?.[0] ?? null, () => null)
        : import('../ml/embeddings').then(async ({ embedLocalText, searchRuntimeAvailable }) => {
          if (workspace && !await searchRuntimeAvailable()) return;
          if (signal.aborted || !available()) return;
          return await embedLocalText(term) ?? undefined;
        });
      void read.then((data) => {
        if (!signal.aborted && data !== undefined) setVector({ session, term, data });
      }).catch(() => { /* Optional enrichment only. */ });
    }, 320);
    return () => { controller.abort(); clearTimeout(timer); };
  }, [ready, eligible, session, term, workspace, server]);

  const answer = vector?.session === session && vector.term === term ? vector.data : undefined;
  // After a break our server has to start the model first, which takes a few seconds.
  const waiting = !!server && ready && eligible && answer === undefined;
  const [slow, setSlow] = useState(false);
  useEffect(() => {
    if (!waiting) return;
    const timer = setTimeout(() => setSlow(true), 1000);
    return () => { clearTimeout(timer); setSlow(false); };
  }, [waiting, term]);
  const matches = useMemo(() => {
    if (!ready || !index || !answer) return empty;
    return findDejaVuMatches(answer, index.rows, {
      ...(server ? SERVER_SEARCH_LIMITS : workspace ? SEARCH_LIMITS : { minScore: SUGGESTION_MIN_SCORE, limit: 2 }),
      queryTitle: term
    });
  }, [index, ready, answer, term, workspace, server]);

  const readAll = ready && index.status === 'ready' && index.whole && index.rows.length === index.total;
  const progress = useMemo<SemanticProgress>(() => {
    if (!active) return idleProgress;
    if (!ready || !index) return { status: 'reading', done: 0, total: 0 };
    const status = answer === null ? 'failed' : slow && index.status === 'ready' ? 'looking' : index.status;
    return { status, done: index.rows.length, total: index.total };
  }, [active, ready, index, answer, slow]);
  return { matches, answered: !!answer, readAll, progress };
}
