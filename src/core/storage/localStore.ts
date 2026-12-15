import { openDB, type IDBPDatabase } from 'idb';
import {
  getValidSupabaseAccessToken,
  refreshSupabaseSession
} from '../auth/supabaseAuthAdapter';
import { getCloudSyncConfig, isCloudSyncConfigured } from './cloudSyncAdapter';
import type { StorageAdapter } from './StorageAdapter';
import { getActiveUserScopeId, getScopedStorageKey, listScopedDataBaseKeys } from './scope';

const DB_NAME = 'karthik-playground-db';
const STORE_NAME = 'kv';
const DB_VERSION = 1;
const DIRTY_SYNC_UID_KEY = 'karthik_pg_dirty_uid_v1';

export type SyncState = 'idle' | 'syncing' | 'synced' | 'error';

export interface SyncStatusSnapshot {
  state: SyncState;
  lastSyncedAt?: number;
  lastError?: string;
}

let dbPromise: Promise<IDBPDatabase> | null = null;
let syncTimerId: number | null = null;
let inflightSyncPromise: Promise<boolean> | null = null;
let lifecycleHooked = false;
let syncStatus: SyncStatusSnapshot = { state: 'idle' };
const syncListeners = new Set<(next: SyncStatusSnapshot) => void>();

function updateSyncStatus(next: SyncStatusSnapshot): void {
  syncStatus = next;
  syncListeners.forEach((fn) => fn(syncStatus));
}

export function getSyncStatus(): SyncStatusSnapshot {
  return syncStatus;
}

export function subscribeSyncStatus(listener: (next: SyncStatusSnapshot) => void): () => void {
  syncListeners.add(listener);
  listener(syncStatus);
  return () => {
    syncListeners.delete(listener);
  };
}

function getDirtySyncUid(): string | null {
  try {
    return window.localStorage.getItem(DIRTY_SYNC_UID_KEY) || null;
  } catch {
    return null;
  }
}

function setDirtySyncUid(userId: string | null): void {
  try {
    if (userId) {
      window.localStorage.setItem(DIRTY_SYNC_UID_KEY, userId);
    } else {
      window.localStorage.removeItem(DIRTY_SYNC_UID_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}

function ensureLifecycleFlushHooks(): void {
  if (lifecycleHooked || typeof window === 'undefined') return;
  lifecycleHooked = true;
  const flushNow = () => {
    void flushPendingUserSync({ keepalive: true });
  };
  window.addEventListener('pagehide', flushNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushNow();
    }
  });
}

function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      }
    });
  }
  return dbPromise;
}

async function readRawKey(scopedKey: string): Promise<unknown> {
  try {
    const db = await getDb();
    const existing = await db.get(STORE_NAME, scopedKey);
    if (existing !== undefined) return existing;
  } catch {
    // Fallback below.
  }
  try {
    const raw = window.localStorage.getItem(scopedKey);
    return raw !== null ? (JSON.parse(raw) as unknown) : undefined;
  } catch {
    return undefined;
  }
}

async function writeRawKey(scopedKey: string, value: unknown): Promise<void> {
  try {
    const db = await getDb();
    await db.put(STORE_NAME, value, scopedKey);
  } catch {
    // Fall through.
  }
  try {
    window.localStorage.setItem(scopedKey, JSON.stringify(value));
  } catch {
    // Ignore quota errors.
  }
}

function formatSupabaseHttpError(prefix: string, status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { message?: string; hint?: string };
    const detail = parsed.message || parsed.hint;
    if (detail) return `${prefix} HTTP ${status}: ${detail}`;
  } catch {
    // Plain text fallback.
  }
  return `${prefix} HTTP ${status}`;
}

export async function pushUserWorkspaceToServer(
  userId: string,
  options: { keepalive?: boolean } = {}
): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const kv: Record<string, unknown> = {};
  for (const baseKey of listScopedDataBaseKeys()) {
    const val = await readRawKey(getScopedStorageKey(baseKey, userId));
    if (val !== undefined && val !== null) {
      kv[baseKey] = val;
    }
  }

  if (isCloudSyncConfigured()) {
    const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
    let token = await getValidSupabaseAccessToken();
    if (!supabaseUrl || !supabaseAnonKey || !token) {
      updateSyncStatus({
        state: 'error',
        lastSyncedAt: syncStatus.lastSyncedAt,
        lastError: 'Session expired — please sign in again to sync.'
      });
      return false;
    }
    const rows = Object.entries(kv).map(([key, value]) => ({
      user_id: userId,
      key,
      value,
      updated_at: new Date().toISOString()
    }));
    if (rows.length === 0) {
      setDirtySyncUid(null);
      return true;
    }

    updateSyncStatus({ state: 'syncing', lastSyncedAt: syncStatus.lastSyncedAt });

    const sendPush = async (bearer: string) =>
      fetch(`${supabaseUrl}/rest/v1/playground_kv?on_conflict=user_id,key`, {
        method: 'POST',
        keepalive: Boolean(options.keepalive),
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates,return=minimal',
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${bearer}`
        },
        body: JSON.stringify(rows)
      });

    try {
      let res = await sendPush(token);
      if (res.status === 401) {
        const refreshed = await refreshSupabaseSession();
        if (refreshed) {
          token = refreshed;
          res = await sendPush(token);
        }
      }
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.warn('[Playground Sync] Cloud push failed:', res.status, errText);
        updateSyncStatus({
          state: 'error',
          lastSyncedAt: syncStatus.lastSyncedAt,
          lastError: formatSupabaseHttpError('Cloud push', res.status, errText)
        });
        return false;
      }
      if (getDirtySyncUid() === userId) {
        setDirtySyncUid(null);
      }
      updateSyncStatus({ state: 'synced', lastSyncedAt: Date.now() });
      return true;
    } catch (err) {
      console.warn('[Playground Sync] Cloud push network error:', err);
      updateSyncStatus({
        state: 'error',
        lastSyncedAt: syncStatus.lastSyncedAt,
        lastError: 'Offline — changes queued locally.'
      });
      return false;
    }
  }

  try {
    const res = await fetch('/api/workspace', {
      method: 'PUT',
      credentials: 'same-origin',
      keepalive: Boolean(options.keepalive),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kv })
    });
    if (res.ok && getDirtySyncUid() === userId) {
      setDirtySyncUid(null);
    }
    return res.ok;
  } catch {
    return false;
  }
}

export async function hydrateUserWorkspaceFromServer(
  userId: string,
  options: { forceDispatch?: boolean } = {}
): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  if (isCloudSyncConfigured()) {
    const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
    let token = await getValidSupabaseAccessToken();
    if (!supabaseUrl || !supabaseAnonKey || !token) return false;

    const sendPull = async (bearer: string) =>
      fetch(
        `${supabaseUrl}/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(userId)}&select=key,value`,
        {
          headers: {
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${bearer}`
          }
        }
      );

    try {
      let res = await sendPull(token);
      if (res.status === 401) {
        const refreshed = await refreshSupabaseSession();
        if (refreshed) {
          token = refreshed;
          res = await sendPull(token);
        }
      }
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.warn('[Playground Sync] Cloud pull failed:', res.status, errText);
        updateSyncStatus({
          state: 'error',
          lastSyncedAt: syncStatus.lastSyncedAt,
          lastError: formatSupabaseHttpError('Cloud pull', res.status, errText)
        });
        return false;
      }

      const rows = (await res.json()) as Array<{ key?: string; value?: unknown }>;
      updateSyncStatus({ state: 'synced', lastSyncedAt: Date.now() });

      const allowed = new Set(listScopedDataBaseKeys());
      let changedCount = 0;
      if (Array.isArray(rows)) {
        for (const row of rows) {
          if (row.key && allowed.has(row.key) && row.value !== undefined && row.value !== null) {
            const scopedKey = getScopedStorageKey(row.key, userId);
            const current = await readRawKey(scopedKey);
            if (JSON.stringify(current) !== JSON.stringify(row.value)) {
              await writeRawKey(scopedKey, row.value);
              changedCount += 1;
            }
          }
        }
      }

      if ((changedCount > 0 || options.forceDispatch) && getActiveUserScopeId() === userId) {
        window.dispatchEvent(
          new CustomEvent('playground:storage-scope-changed', {
            detail: { userId }
          })
        );
      }
      return changedCount > 0;
    } catch (err) {
      console.warn('[Playground Sync] Cloud pull network error:', err);
      return false;
    }
  }

  try {
    const res = await fetch('/api/workspace', { credentials: 'same-origin' });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean; kv?: Record<string, unknown> };
    if (!data.ok || !data.kv || typeof data.kv !== 'object') return false;

    let changedCount = 0;
    for (const baseKey of listScopedDataBaseKeys()) {
      if (data.kv[baseKey] !== undefined) {
        const scopedKey = getScopedStorageKey(baseKey, userId);
        const current = await readRawKey(scopedKey);
        if (JSON.stringify(current) !== JSON.stringify(data.kv[baseKey])) {
          await writeRawKey(scopedKey, data.kv[baseKey]);
          changedCount += 1;
        }
      }
    }
    if ((changedCount > 0 || options.forceDispatch) && getActiveUserScopeId() === userId) {
      window.dispatchEvent(
        new CustomEvent('playground:storage-scope-changed', {
          detail: { userId }
        })
      );
    }
    return changedCount > 0;
  } catch {
    return false;
  }
}

export async function flushPendingUserSync(options: { keepalive?: boolean } = {}): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  const hasTimer = syncTimerId !== null;
  if (syncTimerId !== null) {
    window.clearTimeout(syncTimerId);
    syncTimerId = null;
  }
  const uid = getActiveUserScopeId();
  if (!uid) return false;
  if (!hasTimer && getDirtySyncUid() !== uid) return true;
  return pushUserWorkspaceToServer(uid, options);
}

/**
 * Full two-step cloud sync: pushes any queued local changes first so edits made
 * offline or right before switching apps are preserved, then pulls updates from
 * other devices and refreshes active views if anything changed.
 */
export async function syncUserWorkspaceNow(
  userId: string,
  options: { pushFirst?: boolean; forceDispatch?: boolean } = {}
): Promise<boolean> {
  if (inflightSyncPromise) return inflightSyncPromise;
  inflightSyncPromise = (async () => {
    try {
      if (options.pushFirst || getDirtySyncUid() === userId || syncTimerId !== null) {
        await flushPendingUserSync();
      }
      return await hydrateUserWorkspaceFromServer(userId, {
        forceDispatch: options.forceDispatch
      });
    } finally {
      inflightSyncPromise = null;
    }
  })();
  return inflightSyncPromise;
}

function scheduleSignedInSync(): void {
  const uid = getActiveUserScopeId();
  if (!uid || typeof window === 'undefined') return;
  ensureLifecycleFlushHooks();
  setDirtySyncUid(uid);
  if (syncTimerId !== null) {
    window.clearTimeout(syncTimerId);
  }
  syncTimerId = window.setTimeout(() => {
    syncTimerId = null;
    const currentUid = getActiveUserScopeId();
    if (currentUid) {
      void pushUserWorkspaceToServer(currentUid);
    }
  }, 120);
}

/**
 * Copies the current Guest workspace keys into a newly signed-up user's
 * isolated storage namespace when requested.
 */
export async function migrateGuestWorkspaceToUser(userId: string): Promise<void> {
  const keys = listScopedDataBaseKeys();
  for (const baseKey of keys) {
    const guestKey = getScopedStorageKey(baseKey, null);
    const guestVal = await readRawKey(guestKey);
    if (guestVal === undefined) continue;
    await writeRawKey(getScopedStorageKey(baseKey, userId), guestVal);
  }
  await pushUserWorkspaceToServer(userId);
}

/**
 * Local-first IndexedDB storage adapter with per-user namespace isolation,
 * automatic legacy key migration, and cross-browser sync when signed in.
 */
export const localStore: StorageAdapter = {
  async get<T>(key: string, fallback: T): Promise<T> {
    const scoped = getScopedStorageKey(key);
    try {
      const db = await getDb();
      const existing = await db.get(STORE_NAME, scoped);
      if (existing !== undefined) {
        return existing as T;
      }

      const legacyRaw = window.localStorage.getItem(scoped);
      if (legacyRaw !== null) {
        const parsed = JSON.parse(legacyRaw) as T;
        await db.put(STORE_NAME, parsed, scoped);
        return parsed;
      }
      return fallback;
    } catch {
      try {
        const raw = window.localStorage.getItem(scoped);
        return raw !== null ? (JSON.parse(raw) as T) : fallback;
      } catch {
        return fallback;
      }
    }
  },

  async set<T>(key: string, value: T): Promise<void> {
    const scoped = getScopedStorageKey(key);
    await writeRawKey(scoped, value);
    if (getScopedStorageKey(key) !== key) {
      scheduleSignedInSync();
    }
  },

  async remove(key: string): Promise<void> {
    const scoped = getScopedStorageKey(key);
    try {
      const db = await getDb();
      await db.delete(STORE_NAME, scoped);
    } catch {
      // Ignore.
    }
    try {
      window.localStorage.removeItem(scoped);
    } catch {
      // Ignore.
    }
    if (scoped !== key) {
      scheduleSignedInSync();
    }
  }
};
