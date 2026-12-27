import { RealtimeClient } from '@supabase/realtime-js';
import { getValidSupabaseAccessToken } from '../auth/supabaseAuthAdapter';
import { getCloudSyncConfig } from './cloudSyncAdapter';
import { isCloudSyncableKey } from './deviceStore';
import { E2EE_KEYRING_KEY } from './keys';
import { syncUserWorkspaceNow, uploadsSettled } from './localStore';
import { getActiveUserScopeId } from './scope';
import { isNewVersion } from './serverCopy';

/**
 * Shows what another device saved about a second later. The database tells every open device of an
 * account that a row has a new version (`supabase/instant-devices.sql`), never what is in it. This one
 * then downloads in the usual way. Signals can get lost, so the app also goes on looking once a minute.
 */
interface News { version: string; size: number; tries: number }

/** A list and its Recycle Bin are saved right after each other. One download brings both. */
const TOGETHER_MS = 100;
/**
 * While somebody writes, a list is saved every few seconds, and each time the others download all of it.
 * The free plan has 5 GB a month. So a longer list waits longer for the next time, but never the first time.
 */
const BYTES_PER_MS = 10;
const SHORTEST_GAP_MS = 1000;
const LONGEST_GAP_MS = 60_000;
const TRIES = 3;
/** The free plan allows 200 open connections. A page that nobody sees gives its own back, and looks once it is seen again. */
const HIDDEN_MS = 60_000;
/** After a refusal or a lost connection. Each time in a row the wait is twice as long. */
const FIRST_RETRY_MS = 5000;
const LAST_RETRY_MS = 10 * 60_000;
const STEADY_MS = 60_000;

/** Listens until the function that it gives back is called. */
export function followOtherDevices(uid: string): () => void {
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  if (!supabaseUrl || !supabaseAnonKey) return () => {};
  const news = new Map<string, News>();
  let client: RealtimeClient | undefined;
  let isOver = false;
  let isLooking = false;
  /** Something may have been saved while nobody listened. */
  let mayHaveMissed = false;
  let nextLookAt = 0;
  let lookTimer: number | undefined;
  let retryTimer: number | undefined;
  let hiddenTimer: number | undefined;
  let losses = 0;
  let joinedAt = 0;

  const plan = () => {
    if (isOver || isLooking || lookTimer !== undefined) return;
    lookTimer = window.setTimeout(() => void look(), Math.max(TOGETHER_MS, nextLookAt - Date.now()));
  };

  const look = async () => {
    lookTimer = undefined;
    isLooking = true;
    // What this device saves itself comes back as a signal too, sometimes before the answer.
    await uploadsSettled().catch(() => {});
    if (getActiveUserScopeId() !== uid) {
      // Whoever opens this account next downloads everything anyway.
      news.clear();
      mayHaveMissed = false;
    }
    forgetDone();
    if (!isOver && (news.size || mayHaveMissed)) {
      let size = 0;
      for (const row of news.values()) {
        size += row.size;
        row.tries += 1;
      }
      nextLookAt = Date.now() + Math.min(LONGEST_GAP_MS, Math.max(SHORTEST_GAP_MS, size / BYTES_PER_MS));
      mayHaveMissed = false;
      await syncUserWorkspaceNow(uid).catch(() => {});
      forgetDone();
    }
    isLooking = false;
    if (news.size || mayHaveMissed) plan();
  };

  /** A download that was under way already can have been too early, or it failed. It is not asked for forever. */
  const forgetDone = () => {
    for (const [key, { version, tries }] of news) if (tries >= TRIES || !isNewVersion(key, version)) news.delete(key);
  };

  const hear = ({ key, version, size }: { key?: unknown; version?: unknown; size?: unknown }) => {
    if (typeof key !== 'string' || typeof version !== 'string') return;
    if (!isCloudSyncableKey(key) && key !== E2EE_KEYRING_KEY) return;
    news.set(key, { version, size: Number(size) || 0, tries: 0 });
    plan();
  };

  const connect = async () => {
    if (isOver || client || retryTimer !== undefined || document.visibilityState !== 'visible') return;
    // From https:// to wss://. Only newer browsers do that themselves.
    const mine = new RealtimeClient(`${supabaseUrl.replace(/^http/, 'ws')}/realtime/v1`, {
      params: { apikey: supabaseAnonKey },
      // It asks again every 25 seconds, so a session is renewed before it ends.
      accessToken: () => getValidSupabaseAccessToken()
    });
    client = mine;
    try {
      // First the session. Without it the server does not know who wants to listen, and says no.
      await mine.setAuth();
      if (client !== mine) return;
      mine.channel(`account:${uid}`, { config: { private: true } })
        .on('broadcast', { event: 'saved' }, ({ payload }) => hear(payload ?? {}))
        .subscribe((state) => {
          if (client !== mine) return;
          if (state !== 'SUBSCRIBED') return lose();
          joinedAt = Date.now();
          mayHaveMissed = true;
          plan();
        });
    } catch {
      if (client === mine) lose();
    }
  };

  const disconnect = () => {
    const old = client;
    client = undefined;
    void old?.disconnect();
  };

  /** Not left to the library: that one asks again every ten seconds, for as long as the page is open. */
  const lose = () => {
    disconnect();
    if (joinedAt && Date.now() - joinedAt > STEADY_MS) losses = 0;
    joinedAt = 0;
    const wait = Math.min(LAST_RETRY_MS, FIRST_RETRY_MS * 2 ** losses);
    losses += 1;
    // Not everybody at the same moment after the server was away.
    retryTimer = window.setTimeout(retry, wait * (0.75 + Math.random() / 2));
  };
  const stopRetry = () => {
    window.clearTimeout(retryTimer);
    retryTimer = undefined;
  };
  const retry = () => {
    stopRetry();
    void connect();
  };

  const onVisibility = () => {
    window.clearTimeout(hiddenTimer);
    void connect();
    if (document.visibilityState !== 'visible') hiddenTimer = window.setTimeout(() => {
      stopRetry();
      disconnect();
    }, HIDDEN_MS);
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('online', retry);
  void connect();

  return () => {
    isOver = true;
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('online', retry);
    [lookTimer, hiddenTimer].forEach((timer) => window.clearTimeout(timer));
    stopRetry();
    disconnect();
  };
}
