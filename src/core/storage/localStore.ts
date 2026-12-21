import { openDB, type IDBPDatabase } from 'idb';
import {
  getValidSupabaseAccessToken,
  refreshSupabaseSession
} from '../auth/supabaseAuthAdapter';
import { getCloudSyncConfig, isCloudSyncConfigured } from './cloudSyncAdapter';
import { STORAGE_KEYS } from './keys';
import type { StorageAdapter } from './StorageAdapter';
import {
  getActiveUserScopeId,
  getScopedStorageKey,
  listCloudSyncBaseKeys
} from './scope';
import { filterActiveByTombstones, mergeConflictValue, type SyncIdItem } from './syncMerge';

const DB_NAME = 'karthik-playground-db';
const STORE_NAME = 'kv';
const DB_VERSION = 1;
const DIRTY_SYNC_KEYS_KEY = 'karthik_pg_dirty_keys_v1';
const PULL_CURSOR_KEY = 'karthik_pg_pull_cursor_v1';

export type SyncState = 'idle' | 'syncing' | 'synced' | 'error';

export interface SyncStatusSnapshot {
  state: SyncState;
  lastSyncedAt?: number;
  lastError?: string;
}

type DirtyKeySeqMap = Record<string, Record<string, number>>;

let dbPromise: Promise<IDBPDatabase> | null = null;
let syncTimerId: number | null = null;
let inflightPushPromise: Promise<boolean> | null = null;
let inflightSyncPromise: Promise<boolean> | null = null;
let lifecycleHooked = false;
let dirtyWriteCounter = 0;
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

function isCloudSyncableKey(baseKey: string): boolean {
  return listCloudSyncBaseKeys().includes(baseKey);
}

function readAllDirtyMaps(): DirtyKeySeqMap {
  try {
    const raw = window.localStorage.getItem(DIRTY_SYNC_KEYS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as DirtyKeySeqMap) : {};
  } catch {
    return {};
  }
}

function writeAllDirtyMaps(map: DirtyKeySeqMap): void {
  try {
    if (Object.keys(map).length === 0) {
      window.localStorage.removeItem(DIRTY_SYNC_KEYS_KEY);
    } else {
      window.localStorage.setItem(DIRTY_SYNC_KEYS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage errors.
  }
}

function getDirtySeqMapForUser(userId: string): Record<string, number> {
  const all = readAllDirtyMaps();
  const userMap = all[userId];
  return userMap && typeof userMap === 'object' ? { ...userMap } : {};
}

function markKeyDirty(userId: string, baseKey: string): void {
  if (!isCloudSyncableKey(baseKey)) return;
  dirtyWriteCounter += 1;
  const all = readAllDirtyMaps();
  const userMap = all[userId] && typeof all[userId] === 'object' ? { ...all[userId] } : {};
  userMap[baseKey] = dirtyWriteCounter;
  all[userId] = userMap;
  writeAllDirtyMaps(all);
}

function clearPushedKeysIfUnchanged(userId: string, pushedSeqs: Record<string, number>): void {
  const keys = Object.keys(pushedSeqs);
  if (keys.length === 0) return;
  const all = readAllDirtyMaps();
  const userMap = all[userId];
  if (!userMap || typeof userMap !== 'object') return;
  for (const key of keys) {
    if (userMap[key] === pushedSeqs[key]) {
      delete userMap[key];
    }
  }
  if (Object.keys(userMap).length === 0) {
    delete all[userId];
  } else {
    all[userId] = userMap;
  }
  writeAllDirtyMaps(all);
}

function hasPendingDirtyKeys(userId: string): boolean {
  return Object.keys(getDirtySeqMapForUser(userId)).length > 0;
}

function readAllPullCursors(): Record<string, string> {
  try {
    const raw = window.localStorage.getItem(PULL_CURSOR_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function getPullCursor(userId: string): string | null {
  return readAllPullCursors()[userId] || null;
}

export function clearPullCursor(userId?: string | null): void {
  try {
    if (!userId) {
      window.localStorage.removeItem(PULL_CURSOR_KEY);
      return;
    }
    const all = readAllPullCursors();
    delete all[userId];
    if (Object.keys(all).length === 0) {
      window.localStorage.removeItem(PULL_CURSOR_KEY);
    } else {
      window.localStorage.setItem(PULL_CURSOR_KEY, JSON.stringify(all));
    }
  } catch {
    // Ignore storage errors.
  }
}

function updatePullCursor(userId: string, maxIso: string): void {
  try {
    const all = readAllPullCursors();
    const prev = all[userId];
    if (prev && Date.parse(prev) >= Date.parse(maxIso)) return;
    all[userId] = maxIso;
    window.localStorage.setItem(PULL_CURSOR_KEY, JSON.stringify(all));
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

export const CLOUD_FAST_DEBOUNCE_MS = 500;
const CLOUD_NOTES_DEBOUNCE_MS = 1500;
const IDB_ONLY_SUFFIXES = [STORAGE_KEYS.NOTES_TRASH, STORAGE_KEYS.REMINDERS_TRASH];

function isIdbOnlyScopedKey(scopedKey: string): boolean {
  return IDB_ONLY_SUFFIXES.some(
    (base) => scopedKey === base || scopedKey.endsWith(`::${base}`)
  );
}

async function writeRawKey(scopedKey: string, value: unknown): Promise<void> {
  let wroteToIdb = false;
  try {
    const db = await getDb();
    await db.put(STORE_NAME, value, scopedKey);
    wroteToIdb = true;
  } catch {
    // Fall through to localStorage fallback.
  }

  // Keep large Recycle Bin trash payloads out of synchronous 5 MB localStorage when IDB works.
  if (wroteToIdb && isIdbOnlyScopedKey(scopedKey)) {
    try {
      window.localStorage.removeItem(scopedKey);
    } catch {
      // Ignore storage errors.
    }
    return;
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
  options: { keepalive?: boolean; onlyDirty?: boolean; onlyKeys?: string[] } = {}
): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  const runPush = async (): Promise<boolean> => {
    const dirtySnapshot = getDirtySeqMapForUser(userId);
    let targetKeys: string[];
    if (options.onlyKeys) {
      targetKeys = options.onlyKeys.filter(isCloudSyncableKey);
    } else if (options.onlyDirty) {
      targetKeys = Object.keys(dirtySnapshot).filter(isCloudSyncableKey);
    } else {
      const dirtyKeys = Object.keys(dirtySnapshot).filter(isCloudSyncableKey);
      targetKeys = dirtyKeys.length > 0 ? dirtyKeys : listCloudSyncBaseKeys();
    }

    if (targetKeys.length === 0) {
      return true;
    }

    const pushedSeqs: Record<string, number> = {};
    const kv: Record<string, unknown> = {};
    for (const baseKey of targetKeys) {
      if (dirtySnapshot[baseKey] !== undefined) {
        pushedSeqs[baseKey] = dirtySnapshot[baseKey];
      }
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
        clearPushedKeysIfUnchanged(userId, pushedSeqs);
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
        clearPushedKeysIfUnchanged(userId, pushedSeqs);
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
      if (res.ok) {
        clearPushedKeysIfUnchanged(userId, pushedSeqs);
      }
      return res.ok;
    } catch {
      return false;
    }
  };

  if (inflightPushPromise) {
    await inflightPushPromise;
    // If another write came in while waiting, run once more for remaining dirty keys.
    if (!options.onlyKeys && !hasPendingDirtyKeys(userId)) {
      return true;
    }
  }

  const p = runPush().finally(() => {
    if (inflightPushPromise === p) {
      inflightPushPromise = null;
    }
  });
  inflightPushPromise = p;
  return p;
}

async function applyPulledServerRows(
  userId: string,
  rows: Array<{ key?: string; value?: unknown; updated_at?: string }>,
  options: { mergeDirtyConflicts?: boolean } = {}
): Promise<{ changedCount: number; maxUpdatedAtIso: string | null }> {
  const allowed = new Set(listCloudSyncBaseKeys());
  const dirtyNow = getDirtySeqMapForUser(userId);
  let changedCount = 0;
  let maxUpdatedAtMs = 0;
  let maxUpdatedAtIso: string | null = null;

  const validRows: Array<{ key: string; value: unknown }> = [];
  for (const row of rows) {
    if (row.updated_at) {
      const ms = Date.parse(row.updated_at);
      if (Number.isFinite(ms) && ms > maxUpdatedAtMs) {
        maxUpdatedAtMs = ms;
        maxUpdatedAtIso = row.updated_at;
      }
    }
    if (row.key && allowed.has(row.key) && row.value !== undefined && row.value !== null) {
      validRows.push({ key: row.key, value: row.value });
    }
  }

  // Process trash keys first so conflict-merging active lists excludes newly trashed IDs.
  const trashOrder = new Set<string>([STORAGE_KEYS.REMINDERS_TRASH, STORAGE_KEYS.NOTES_TRASH]);
  validRows.sort((a, b) => Number(trashOrder.has(b.key)) - Number(trashOrder.has(a.key)));

  const readTrashedIds = async (trashKey: string): Promise<Set<string>> => {
    const val = await readRawKey(getScopedStorageKey(trashKey, userId));
    const ids = new Set<string>();
    if (Array.isArray(val)) {
      for (const item of val) {
        if (item && typeof item === 'object' && typeof (item as { id?: unknown }).id === 'string') {
          ids.add((item as { id: string }).id);
        }
      }
    }
    return ids;
  };

  for (const row of validRows) {
    const scopedKey = getScopedStorageKey(row.key, userId);
    const current = await readRawKey(scopedKey);
    const isDirty = dirtyNow[row.key] !== undefined;

    if (!isDirty) {
      if (JSON.stringify(current) !== JSON.stringify(row.value)) {
        await writeRawKey(scopedKey, row.value);
        changedCount += 1;
      }
      continue;
    }

    if (options.mergeDirtyConflicts) {
      const trashedIds =
        row.key === STORAGE_KEYS.REMINDERS
          ? await readTrashedIds(STORAGE_KEYS.REMINDERS_TRASH)
          : row.key === STORAGE_KEYS.NOTES
            ? await readTrashedIds(STORAGE_KEYS.NOTES_TRASH)
            : undefined;
      const merged = mergeConflictValue(row.key, current, row.value, trashedIds);
      if (JSON.stringify(merged) !== JSON.stringify(current)) {
        await writeRawKey(scopedKey, merged);
        markKeyDirty(userId, row.key);
        changedCount += 1;
      }
    }
  }

  // Reconcile active lists against any newer purged tombstones (e.g. Put It Back vs Delete Permanently).
  const pairs: Array<[string, string]> = [
    [STORAGE_KEYS.NOTES, STORAGE_KEYS.NOTES_TRASH],
    [STORAGE_KEYS.REMINDERS, STORAGE_KEYS.REMINDERS_TRASH]
  ];
  for (const [activeKey, trashKey] of pairs) {
    const activeScoped = getScopedStorageKey(activeKey, userId);
    const trashScoped = getScopedStorageKey(trashKey, userId);
    const activeVal = await readRawKey(activeScoped);
    const trashVal = await readRawKey(trashScoped);
    if (Array.isArray(activeVal) && Array.isArray(trashVal)) {
      const filtered = filterActiveByTombstones<SyncIdItem>(activeVal, trashVal);
      if (filtered.length !== activeVal.length) {
        await writeRawKey(activeScoped, filtered);
        changedCount += 1;
      }
    }
  }

  return { changedCount, maxUpdatedAtIso };
}

export async function hydrateUserWorkspaceFromServer(
  userId: string,
  options: { forceDispatch?: boolean; fullRefresh?: boolean; mergeDirtyConflicts?: boolean } = {}
): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  if (inflightPushPromise) {
    await inflightPushPromise;
  }

  if (isCloudSyncConfigured()) {
    const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
    let token = await getValidSupabaseAccessToken();
    if (!supabaseUrl || !supabaseAnonKey || !token) return false;

    const cursor = options.fullRefresh ? null : getPullCursor(userId);
    const deltaFilter = cursor ? `&updated_at=gt.${encodeURIComponent(cursor)}` : '';
    // Keep server AI caches out of both full and incremental workspace downloads.
    const keys = listCloudSyncBaseKeys().map(key => encodeURIComponent(key)).join(',');
    const sendPull = async (bearer: string) =>
      fetch(
        `${supabaseUrl}/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(userId)}${deltaFilter}&key=in.(${keys})&select=key,value,updated_at`,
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

      const rows = (await res.json()) as Array<{
        key?: string;
        value?: unknown;
        updated_at?: string;
      }>;
      updateSyncStatus({ state: 'synced', lastSyncedAt: Date.now() });

      const { changedCount, maxUpdatedAtIso } = Array.isArray(rows)
        ? await applyPulledServerRows(userId, rows, {
            mergeDirtyConflicts: options.mergeDirtyConflicts
          })
        : { changedCount: 0, maxUpdatedAtIso: null };

      if (maxUpdatedAtIso) {
        updatePullCursor(userId, maxUpdatedAtIso);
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

    const dirtyNow = getDirtySeqMapForUser(userId);
    let changedCount = 0;
    for (const baseKey of listCloudSyncBaseKeys()) {
      if (data.kv[baseKey] !== undefined && dirtyNow[baseKey] === undefined) {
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
  if (!hasTimer && !hasPendingDirtyKeys(uid)) return true;
  return pushUserWorkspaceToServer(uid, { ...options, onlyDirty: true });
}

/**
 * Full two-step cloud sync: pushes ONLY locally modified keys first so stale
 * unmodified keys on this device can never overwrite recent edits made on
 * another device, then pulls updates from other devices and refreshes views.
 */
export async function waitForInflightSync(): Promise<void> {
  if (inflightSyncPromise) {
    await inflightSyncPromise.catch(() => false);
  }
}

export async function syncUserWorkspaceNow(
  userId: string,
  options: { pushFirst?: boolean; forceDispatch?: boolean; fullRefresh?: boolean } = {}
): Promise<boolean> {
  if (inflightSyncPromise) return inflightSyncPromise;
  inflightSyncPromise = (async () => {
    try {
      const hadDirty = hasPendingDirtyKeys(userId) || syncTimerId !== null;
      if (hadDirty && syncTimerId !== null) {
        window.clearTimeout(syncTimerId);
        syncTimerId = null;
      }

      // Pull first (merging any concurrent offline dirty keys cleanly), then push
      // only dirty keys so offline edits on two devices never clobber each other.
      const pulled = await hydrateUserWorkspaceFromServer(userId, {
        forceDispatch: options.forceDispatch,
        fullRefresh: options.fullRefresh,
        mergeDirtyConflicts: hadDirty
      });

      if (hadDirty || (options.pushFirst && hasPendingDirtyKeys(userId))) {
        await flushPendingUserSync();
      }
      return pulled;
    } finally {
      inflightSyncPromise = null;
    }
  })();
  return inflightSyncPromise;
}

function scheduleSignedInSync(baseKey: string): void {
  const uid = getActiveUserScopeId();
  if (!uid || typeof window === 'undefined' || !isCloudSyncableKey(baseKey)) return;
  ensureLifecycleFlushHooks();
  markKeyDirty(uid, baseKey);
  const desiredDelay =
    baseKey === STORAGE_KEYS.NOTES ? CLOUD_NOTES_DEBOUNCE_MS : CLOUD_FAST_DEBOUNCE_MS;
  if (syncTimerId !== null) {
    window.clearTimeout(syncTimerId);
  }
  // If any fast key (e.g. Reminders) is also dirty alongside Notes, sync promptly; otherwise
  // wait 1.5s while typing Notes so rapid pauses don't spam cloud writes.
  const dirtyKeys = Object.keys(getDirtySeqMapForUser(uid));
  const hasUrgentKey = dirtyKeys.some((k) => k !== STORAGE_KEYS.NOTES);
  const delayMs = hasUrgentKey ? CLOUD_FAST_DEBOUNCE_MS : desiredDelay;

  syncTimerId = window.setTimeout(() => {
    syncTimerId = null;
    const currentUid = getActiveUserScopeId();
    if (currentUid) {
      void pushUserWorkspaceToServer(currentUid, { onlyDirty: true });
    }
  }, delayMs);
}

/**
 * Imports work from the Guest workspace into a user's account namespace.
 * When `mergeExisting` is true (signing into an existing account), combines notes,
 * reminders, trash, and focus history with existing cloud data without overwriting
 * account preferences or existing items.
 */
export async function migrateGuestWorkspaceToUser(
  userId: string,
  options: { mergeExisting?: boolean } = {}
): Promise<void> {
  const mergeableContentKeys = new Set<string>([
    STORAGE_KEYS.NOTES,
    STORAGE_KEYS.NOTES_TRASH,
    STORAGE_KEYS.REMINDERS,
    STORAGE_KEYS.REMINDERS_TRASH,
    STORAGE_KEYS.POMODORO_HISTORY
  ]);
  const migratedKeys: string[] = [];

  for (const baseKey of listCloudSyncBaseKeys()) {
    const guestKey = getScopedStorageKey(baseKey, null);
    const guestVal = await readRawKey(guestKey);
    if (guestVal === undefined || guestVal === null) continue;

    const userKey = getScopedStorageKey(baseKey, userId);
    const existingVal = options.mergeExisting ? await readRawKey(userKey) : undefined;

    if (options.mergeExisting && existingVal !== undefined && existingVal !== null) {
      if (!mergeableContentKeys.has(baseKey)) {
        continue;
      }
      const nextVal = mergeConflictValue(baseKey, existingVal, guestVal);
      if (JSON.stringify(nextVal) === JSON.stringify(existingVal)) {
        continue;
      }
      await writeRawKey(userKey, nextVal);
    } else {
      await writeRawKey(userKey, guestVal);
    }

    markKeyDirty(userId, baseKey);
    migratedKeys.push(baseKey);
  }

  if (migratedKeys.length > 0) {
    if (getActiveUserScopeId() === userId) {
      window.dispatchEvent(
        new CustomEvent('playground:storage-scope-changed', {
          detail: { userId }
        })
      );
    }
    await pushUserWorkspaceToServer(userId, { onlyKeys: migratedKeys });
  }
}

/**
 * Local-first IndexedDB storage adapter with per-user namespace isolation,
 * automatic legacy key migration, and per-key cross-browser sync when signed in.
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
        if (isIdbOnlyScopedKey(scoped)) {
          try {
            window.localStorage.removeItem(scoped);
          } catch {
            // Ignore.
          }
        }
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
    const existing = await readRawKey(scoped);
    if (existing !== undefined && JSON.stringify(existing) === JSON.stringify(value)) {
      return;
    }
    await writeRawKey(scoped, value);
    if (scoped !== key && isCloudSyncableKey(key)) {
      scheduleSignedInSync(key);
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
    if (scoped !== key && isCloudSyncableKey(key)) {
      scheduleSignedInSync(key);
    }
  }
};
