import { readToken } from '../auth/accountDeletion';
import { getValidSupabaseAccessToken, refreshSupabaseSession } from '../auth/supabaseAuthAdapter';
import { getE2eeState, subscribeE2eeState } from '../crypto/e2eeSession';
import { fromBase64 } from '../crypto/sealedBox';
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

/** How long the database's answer counts, from the moment it was asked. After that it says nothing about now. */
const ANSWER_COUNTS_MS = 5000;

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

// Every change makes a new object. So whoever kept the old one can tell that it is out of date.
let known: { uid: string; state: ServerSearchState } | null = null;
let asking: { uid: string; done: Promise<void> } | null = null;
/** Whose no could not be saved yet. The database still has the old answer, so it must not be asked before that. */
let unsavedNo: string | null = null;
/** The request that is on its way to our server. */
let sending: { uid: string; stop: AbortController } | null = null;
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
  stopSending();
  if (state === 'off') void clearSearchCodes(uid);
  if (state === 'resting') {
    setTimeout(() => { if (getServerSearchState(uid) === 'resting') setState(uid, 'on'); }, restEndsAt() - Date.now());
  }
  listeners.forEach((listener) => listener());
}

function stateFor(answer: string): ServerSearchState {
  if (!ANSWERS[answer]) throw new Error('Unexpected answer');
  return ANSWERS[answer];
}

/** Takes back a request that has not left this device yet, once this account may no longer be read. */
function stopSending() {
  if (sending && getServerSearchState(sending.uid) !== 'on') sending.stop.abort();
}
subscribeE2eeState(stopSending);

/** The other tabs of this browser. Without this channel, each tab still asks the database before every text. */
const tabs = (() => {
  try {
    return new BroadcastChannel('playground-smart-search-v1');
  } catch {
    return null;
  }
})();
if (tabs) {
  tabs.onmessage = ({ data: { uid, state } }: MessageEvent<{ uid: string; state: ServerSearchState }>) => {
    if (unsavedNo === uid) unsavedNo = null; // This answer is newer.
    setState(uid, state);
  };
}

/** Takes over what is new here, and tells the other tabs. They hear it at once and need no network for it. */
function share(uid: string, state: ServerSearchState) {
  setState(uid, state);
  // An answer of the person, or that this account does not use it at all. The rest is for each tab to find out.
  if (['on', 'off', 'none'].includes(state)) tabs?.postMessage({ uid, state });
}

/** The free time is counted by day, and that day ends at midnight UTC. */
export const restEndsAt = (now = Date.now()) => new Date(now).setUTCHours(24, 0, 0, 0);

function endAfter(ms: number): AbortController {
  const stop = new AbortController();
  setTimeout(() => stop.abort(new DOMException('No answer in time', 'TimeoutError')), ms);
  return stop;
}

/**
 * Sends a request as this person. When their sign-in has run out, it renews it and tries once more.
 * `mayLeave` has the last word before each try. After a no, nothing is sent and the result is null.
 */
async function post(
  uid: string, url: string, body: object, { headers, ...init }: RequestInit = {}, mayLeave?: () => Promise<boolean>
): Promise<Response | null> {
  let token = await getValidSupabaseAccessToken();
  for (let tries = 0; token && uid === getActiveUserScopeId(); tries++) {
    // The sign-in has to be theirs, as in `contributions/api.ts`.
    const { sub = uid } = readToken(token);
    if (sub !== uid) break;
    if (mayLeave && !(await mayLeave())) return null;
    const res = await fetch(url, {
      method: 'POST', cache: 'no-store', signal: endAfter(30_000).signal, ...init,
      headers: { ...headers, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (res.status !== 401 || tries) return res;
    token = await refreshSupabaseSession();
  }
  throw new Error('Not signed in');
}

/** Calls one of the smart_search functions in the database as this person. */
export async function askDatabase<T>(uid: string, name: string, body: object = {}, init: RequestInit = {}): Promise<T> {
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  if (!supabaseUrl || !supabaseAnonKey) throw new Error('Not configured');
  const res = (await post(uid, `${supabaseUrl}/rest/v1/rpc/smart_search_${name}`, body, {
    ...init, headers: { apikey: supabaseAnonKey }
  }))!;
  // A database without smart search. Everything stays as it was before.
  if (res.status === 404) setState(uid, 'none');
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json() as Promise<T>;
}

/** Finds out where this account stands, once for each visit. After a problem it tries again. */
export function loadServerSearchState(uid: string): Promise<void> {
  if (asking?.uid === uid) return asking.done;
  if (known?.uid === uid && known.state !== 'failed') return Promise.resolve();
  if (unsavedNo === uid) return chooseServerSearch(uid, false);
  setState(uid, 'checking');
  const before = known;
  const done = askDatabase<string>(uid, 'state')
    .then((answer) => { if (known === before) setState(uid, stateFor(answer)); })
    .catch(() => { if (getServerSearchState(uid) === 'checking') setState(uid, 'failed'); })
    .finally(() => { if (asking?.uid === uid) asking = null; });
  asking = { uid, done };
  return done;
}

let choices = 0;
let saving: Promise<void> = Promise.resolve();

/**
 * Saves the person's own answer. If that does not work, the state is `failed` until it is loaded again.
 * A no counts at once, here and in the other tabs, not only when it is saved.
 */
export function chooseServerSearch(uid: string, allow: boolean): Promise<void> {
  const choice = ++choices;
  unsavedNo = allow ? null : uid;
  if (!allow) share(uid, 'off');
  // One after the other, so that the last answer is the one that stays. It arrives even if the page is closed now.
  saving = saving.then(async () => {
    const state = await askDatabase<string>(uid, 'choose', { allow }, { keepalive: true })
      .then(stateFor).catch((): ServerSearchState => 'failed');
    if (choice !== choices) return;
    if (state === 'failed') return setState(uid, state);
    unsavedNo = null;
    share(uid, state);
  });
  return saving;
}
// A no that could not be saved goes out as soon as the network is back.
globalThis.addEventListener?.('online', () => { if (unsavedNo) void chooseServerSearch(unsavedNo, false); });

let turn: Promise<unknown> = Promise.resolve();

/**
 * Sends texts to our server and returns a code for each: 768 numbers that stand for its
 * meaning. Returns null when the server may not read for this person right now.
 * One request at a time, because a second one would start the model again on another machine.
 */
export function readOnServer(uid: string, texts: string[], signal?: AbortSignal): Promise<Int8Array[] | null> {
  // What waits for its turn belongs to the answer of now. After another one it is thrown away, not sent later.
  const yes = known;
  const result = turn.then(() => send(uid, texts, () => (
    known === yes && uid === getActiveUserScopeId() && getServerSearchState(uid) === 'on' && !signal?.aborted
  )));
  turn = result.catch(() => { /* Whoever asked hears about it. */ });
  return result;
}

async function send(uid: string, texts: string[], wanted: () => boolean): Promise<Int8Array[] | null> {
  const mine = { uid, stop: endAfter(30_000) };
  sending = mine;
  try {
    // An empty list only wakes the model up, so there is nothing to ask for.
    const res = await post(uid, '/api/search-model', { texts }, { signal: mine.stop.signal },
      async () => wanted() && (!texts.length || await stillOn(uid)) && wanted());
    if (!res) return null;
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const { state, model, codes } = await res.json() as { state: string; model?: string; codes?: string };
    if (state !== 'on') {
      share(uid, stateFor(state));
      return null;
    }
    lastRead = Date.now();
    const bytes = fromBase64(codes ?? '');
    if (model !== SERVER_MODEL || bytes.length !== texts.length * CODE_SIZE) throw new Error('Refresh the app');
    return splitCodes(new Int8Array(bytes.buffer));
  } catch (err) {
    if (mine.stop.signal.aborted && !wanted()) return null; // Taken back.
    throw err;
  } finally {
    sending = null;
  }
}

/**
 * Asks the database right before texts leave this device, because the person may have said no in another place a
 * moment ago. Only a clear yes counts, and only if it was asked for just now.
 */
async function stillOn(uid: string): Promise<boolean> {
  const before = known, askedAt = Date.now();
  const answer = await askDatabase<string>(uid, 'state', {}, { signal: endAfter(ANSWER_COUNTS_MS).signal });
  // Somebody answered here or in another tab meanwhile. That is newer than this.
  if (known !== before) return false;
  if (answer !== 'on') {
    share(uid, stateFor(answer));
    return false;
  }
  // Timers rest while a computer sleeps, so the clock has to tell how old this is.
  const age = Date.now() - askedAt;
  if (age < 0 || age >= ANSWER_COUNTS_MS) throw new Error('No answer in time');
  return true;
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
