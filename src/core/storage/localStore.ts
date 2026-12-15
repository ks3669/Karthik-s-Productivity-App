import { openDB, type IDBPDatabase } from 'idb';
import { getSupabaseAccessToken } from '../auth/supabaseAuthAdapter';
import { getCloudSyncConfig, isCloudSyncConfigured } from './cloudSyncAdapter';
import type { StorageAdapter } from './StorageAdapter';
import { getActiveUserScopeId, getScopedStorageKey, listScopedDataBaseKeys } from './scope';

const DB_NAME = 'karthik-playground-db';
const STORE_NAME = 'kv';
const DB_VERSION = 1;

let dbPromise: Promise<IDBPDatabase> | null = null;
let syncTimerId: number | null = null;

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

export async function pushUserWorkspaceToServer(userId: string): Promise<void> {
  if (typeof window === 'undefined') return;
  const kv: Record<string, unknown> = {};
  for (const baseKey of listScopedDataBaseKeys()) {
    const val = await readRawKey(getScopedStorageKey(baseKey, userId));
    if (val !== undefined) {
      kv[baseKey] = val;
    }
  }

  if (isCloudSyncConfigured()) {
    const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
    const token = getSupabaseAccessToken();
    if (!supabaseUrl || !supabaseAnonKey || !token) return;
    const rows = Object.entries(kv).map(([key, value]) => ({
      user_id: userId,
      key,
      value,
      updated_at: new Date().toISOString()
    }));
    if (rows.length === 0) return;
    try {
      await fetch(`${supabaseUrl}/rest/v1/playground_kv?on_conflict=user_id,key`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Prefer: 'resolution=merge-duplicates',
          apikey: supabaseAnonKey,
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(rows)
      });
    } catch {
      // Keep local IndexedDB copy safely queued offline.
    }
    return;
  }

  try {
    await fetch('/api/workspace', {
      method: 'PUT',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kv })
    });
  } catch {
    // Ignore offline / standalone Vite errors cleanly.
  }
}

export async function hydrateUserWorkspaceFromServer(userId: string): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  if (isCloudSyncConfigured()) {
    const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
    const token = getSupabaseAccessToken();
    if (!supabaseUrl || !supabaseAnonKey || !token) return false;
    try {
      const res = await fetch(
        `${supabaseUrl}/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(userId)}&select=key,value`,
        {
          headers: {
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${token}`
          }
        }
      );
      if (!res.ok) return false;
      const rows = (await res.json()) as Array<{ key?: string; value?: unknown }>;
      if (!Array.isArray(rows) || rows.length === 0) return false;
      const allowed = new Set(listScopedDataBaseKeys());
      let applied = false;
      for (const row of rows) {
        if (row.key && allowed.has(row.key) && row.value !== undefined) {
          await writeRawKey(getScopedStorageKey(row.key, userId), row.value);
          applied = true;
        }
      }
      return applied;
    } catch {
      return false;
    }
  }

  try {
    const res = await fetch('/api/workspace', { credentials: 'same-origin' });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean; kv?: Record<string, unknown> };
    if (!data.ok || !data.kv || typeof data.kv !== 'object') return false;

    let applied = false;
    for (const baseKey of listScopedDataBaseKeys()) {
      if (data.kv[baseKey] !== undefined) {
        await writeRawKey(getScopedStorageKey(baseKey, userId), data.kv[baseKey]);
        applied = true;
      }
    }
    return applied;
  } catch {
    return false;
  }
}

function scheduleSignedInSync(): void {
  const uid = getActiveUserScopeId();
  if (!uid || typeof window === 'undefined') return;
  if (syncTimerId !== null) {
    window.clearTimeout(syncTimerId);
  }
  syncTimerId = window.setTimeout(() => {
    syncTimerId = null;
    const currentUid = getActiveUserScopeId();
    if (currentUid) {
      void pushUserWorkspaceToServer(currentUid);
    }
  }, 220);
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
