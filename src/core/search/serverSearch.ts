import { getValidSupabaseAccessToken, refreshSupabaseSession } from '../auth/supabaseAuthAdapter';
import { getE2eeState } from '../crypto/e2eeSession';
import { fromBase64 } from '../crypto/sealedBox';
import { recordModelAnswer } from '../diary/presses';
import { getCloudSyncConfig } from '../storage/cloudSyncAdapter';
import { clearSearchCodes } from '../storage/dejaVuCleanup';
import { getActiveUserScopeId } from '../storage/scope';

/**
 * Smart search with our own model on our own server (api/search-model.js). It only reads for
 * signed-in people who said yes, and never for an account with a vault.
 */
// Codes from two models cannot be compared. Change this together with the server's model.
export const SERVER_MODEL = 'gte-base-1';
const CODE_SIZE = 768;

/** How alike a search and a part of a note must be before the note is shown. */
export const SERVER_SEARCH_LIMITS = { minScore: 0.705, limit: Infinity };

/**
 * `ask` until the person has answered. `resting` once today's free time is used up.
 * `failed` when nobody could be asked. `none` when it does not apply to this account.
 */
export type ServerSearchState = 'checking' | 'ask' | 'on' | 'off' | 'resting' | 'failed' | 'none';
const ANSWERS: Record<string, ServerSearchState> = {
  ask: 'ask', on: 'on', off: 'off', resting: 'resting', vault: 'none', closed: 'none', unavailable: 'none'
};

let known: { uid: string; state: ServerSearchState } | null = null;
let asking: { uid: string; done: Promise<void> } | null = null;
let lastRead = 0;
const listeners = new Set<() => void>();

export function subscribeServerSearch(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getServerSearchState(uid: string): ServerSearchState {
  const vault = getE2eeState();
  if (vault.userId === uid && (vault.status === 'locked' || vault.status === 'unlocked')) return 'none';
  // Wait until it is certain that this account has no vault.
  return vault.userId === uid && vault.status === 'unencrypted' && known?.uid === uid ? known.state : 'checking';
}

function setState(uid: string, state: ServerSearchState) {
  if (uid !== getActiveUserScopeId()) return; // The account changed while waiting.
  if (known?.uid === uid && known.state === state) return;
  known = { uid, state };
  if (state === 'off') void clearSearchCodes(uid);
  if (state === 'resting') {
    setTimeout(() => { if (getServerSearchState(uid) === 'resting') setState(uid, 'on'); }, restEndsAt() - Date.now());
  }
  listeners.forEach((listener) => listener());
}

function takeAnswer(uid: string, answer: string) {
  if (!ANSWERS[answer]) throw new Error('Unexpected answer');
  setState(uid, ANSWERS[answer]);
}

/** The free time is counted by day, and that day ends at midnight UTC. */
export const restEndsAt = (now = Date.now()) => new Date(now).setUTCHours(24, 0, 0, 0);

/** Sends a request as this person. When their sign-in has run out, it renews it and tries once more. */
async function post(uid: string, url: string, body: object, headers = {}): Promise<Response> {
  let token = await getValidSupabaseAccessToken();
  for (let tries = 0; token && uid === getActiveUserScopeId(); tries++) {
    const res = await fetch(url, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(30_000),
      headers: { ...headers, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (res.status !== 401 || tries) return res;
    token = await refreshSupabaseSession();
  }
  throw new Error('Not signed in');
}

/** Calls one of the smart_search functions in the database as this person. */
export async function askDatabase<T>(uid: string, name: string, body: object = {}): Promise<T> {
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  if (!supabaseUrl || !supabaseAnonKey) throw new Error('Not configured');
  const res = await post(uid, `${supabaseUrl}/rest/v1/rpc/smart_search_${name}`, body, { apikey: supabaseAnonKey });
  // A database without smart search. Everything stays as it was before.
  if (res.status === 404) setState(uid, 'none');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

/** Finds out where this account stands, once for each visit. After a problem it tries again. */
export function loadServerSearchState(uid: string): Promise<void> {
  if (asking?.uid === uid) return asking.done;
  if (known?.uid === uid && known.state !== 'failed') return Promise.resolve();
  setState(uid, 'checking');
  const done = askDatabase<string>(uid, 'state')
    .then((answer) => takeAnswer(uid, answer))
    .catch(() => { if (getServerSearchState(uid) === 'checking') setState(uid, 'failed'); })
    .finally(() => { if (asking?.uid === uid) asking = null; });
  asking = { uid, done };
  return done;
}

/** Saves the person's own answer. If that does not work, the state is `failed` until it is loaded again. */
export async function chooseServerSearch(uid: string, allow: boolean): Promise<void> {
  recordModelAnswer('smart_search', allow);
  try {
    takeAnswer(uid, await askDatabase<string>(uid, 'choose', { allow }));
  } catch {
    setState(uid, 'failed');
  }
}

let turn: Promise<unknown> = Promise.resolve();

/**
 * Sends texts to our server and returns a code for each: 768 numbers that stand for its
 * meaning. Returns null when the server may not read for this person right now.
 * One request at a time, because a second one would start the model again on another machine.
 */
export function readOnServer(uid: string, texts: string[], signal?: AbortSignal): Promise<Int8Array[] | null> {
  const result = turn.then(() => (signal?.aborted ? null : send(uid, texts)));
  turn = result.catch(() => { /* Whoever asked hears about it. */ });
  return result;
}

async function send(uid: string, texts: string[]): Promise<Int8Array[] | null> {
  const res = await post(uid, '/api/search-model', { texts });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const { state, model, codes } = await res.json() as { state: string; model?: string; codes?: string };
  if (state !== 'on') {
    takeAnswer(uid, state);
    return null;
  }
  lastRead = Date.now();
  const bytes = fromBase64(codes ?? '');
  if (model !== SERVER_MODEL || bytes.length !== texts.length * CODE_SIZE) throw new Error('Refresh the app');
  return splitCodes(new Int8Array(bytes.buffer));
}

// Codes are kept and sent one after the other.
export const splitCodes = (all: Int8Array): Int8Array[] =>
  Array.from({ length: all.length / CODE_SIZE }, (_, i) => all.subarray(i * CODE_SIZE, (i + 1) * CODE_SIZE));
export function joinCodes(codes: Int8Array[]): Int8Array {
  const all = new Int8Array(codes.length * CODE_SIZE);
  codes.forEach((code, i) => all.set(code, i * CODE_SIZE));
  return all;
}

// Measured on Vercel in December 2026: still awake after 5 quiet minutes, asleep after 8.
const STAYS_AWAKE_MS = 5 * 60_000;
/** Starts the model while someone is still typing, so that their first search waits less. */
export function wakeServer(uid: string): void {
  if (Date.now() - lastRead < STAYS_AWAKE_MS) return;
  lastRead = Date.now();
  void readOnServer(uid, []).catch(() => { /* The search itself will report a problem. */ });
}
