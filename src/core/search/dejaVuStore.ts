import { getActiveDek, isVaultLockedForUser, subscribeE2eeState } from '../crypto/e2eeSession';
import { openDB, type IDBPDatabase } from 'idb';
import { clearScopeDejaVuVectors } from '../storage/dejaVuCleanup';
import { DEJA_VU_DB } from '../storage/keys';
import { openRows, rowName, sealRow } from '../storage/sealedRows';
import { getActiveUserScopeId } from '../storage/scope';
import type { DejaVuItemKind } from './similarity';

const DB_NAME = DEJA_VU_DB.NAME;
const DB_VERSION = DEJA_VU_DB.VERSION;
const STORE_NAME = DEJA_VU_DB.STORE;
const SCOPE_INDEX = DEJA_VU_DB.SCOPE_INDEX;

export { clearScopeDejaVuVectors };

export interface StoredDejaVuVector {
  key: string;
  scopeId: string;
  kind: DejaVuItemKind;
  itemId: string;
  part?: number;
  textHash: string;
  vector: Float32Array;
  updatedAt: number;
}

// Treat vectors as private. Titles and excerpts come only from live workspace data.
const transient = new Map<string, StoredDejaVuVector>();
subscribeE2eeState(({ userId, status }) => {
  for (const [id, row] of transient) {
    if (row.scopeId !== userId || status !== 'unlocked') transient.delete(id);
  }
});

let dbPromise: Promise<IDBPDatabase> | null = null;

export function buildDejaVuKey(scopeId: string, kind: DejaVuItemKind, itemId: string, part = 0): string {
  return JSON.stringify([scopeId, kind, itemId, part]);
}

function getDb(): Promise<IDBPDatabase> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          const store = db.createObjectStore(STORE_NAME, { keyPath: 'key' });
          store.createIndex(SCOPE_INDEX, 'scopeId', { unique: false });
        }
      }
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

/**
 * Strictly reads vectors belonging to a single account scope (`userId` or `'guest'`).
 * Never returns another user's vectors on a shared browser.
 */
export async function listDejaVuVectors(scopeId: string): Promise<StoredDejaVuVector[]> {
  if (isVaultLockedForUser(scopeId)) return [];
  if (getActiveDek(scopeId)) return [...transient.values()].filter(row => row.scopeId === scopeId);
  const promise = getDb();
  if (!promise) return [];
  try {
    const db = await promise;
    const rows = await db.getAllFromIndex(STORE_NAME, SCOPE_INDEX, scopeId);
    if (scopeId !== (getActiveUserScopeId() || 'guest') ||
        getActiveDek(scopeId) || isVaultLockedForUser(scopeId)) return [];
    return openRows<StoredDejaVuVector>(STORE_NAME, scopeId, rows);
  } catch {
    return [];
  }
}

export async function upsertDejaVuVector(
  scopeId: string,
  entry: Omit<StoredDejaVuVector, 'key' | 'scopeId' | 'vector' | 'updatedAt'> & {
    vector: ArrayLike<number>;
  }
): Promise<void> {
  if (isVaultLockedForUser(scopeId)) return;
  const record: StoredDejaVuVector = {
    ...entry, key: buildDejaVuKey(scopeId, entry.kind, entry.itemId, entry.part), scopeId,
    vector: entry.vector instanceof Float32Array ? entry.vector : Float32Array.from(entry.vector),
    updatedAt: Date.now()
  };
  if (getActiveDek(scopeId)) {
    transient.set(record.key, record);
    return;
  }
  const promise = getDb();
  if (!promise) return;
  try {
    const db = await promise;
    if (scopeId !== (getActiveUserScopeId() || 'guest') ||
        getActiveDek(scopeId) || isVaultLockedForUser(scopeId)) return;
    const row = await sealRow(STORE_NAME, record);
    if (!row || scopeId !== (getActiveUserScopeId() || 'guest') || getActiveDek(scopeId)) return;
    await db.put(STORE_NAME, row);
  } catch {
    // Best-effort local index; ignore quota/private-browsing failures.
  }
}

export async function pruneDejaVuVectors(scopeId: string, validKeys: Set<string>): Promise<void> {
  if (isVaultLockedForUser(scopeId)) return;
  if (getActiveDek(scopeId)) {
    for (const [id, row] of transient) if (row.scopeId === scopeId && !validKeys.has(id)) transient.delete(id);
    return;
  }
  const promise = getDb();
  if (!promise) return;
  try {
    const db = await promise;
    const valid = new Set(await Promise.all([...validKeys].map((key) => rowName(STORE_NAME, scopeId, key))));
    if (valid.has(null)) return;
    const existing = await db.getAllKeysFromIndex(STORE_NAME, SCOPE_INDEX, scopeId);
    if (scopeId !== (getActiveUserScopeId() || 'guest') ||
        getActiveDek(scopeId) || isVaultLockedForUser(scopeId)) return;
    const tx = db.transaction(STORE_NAME, 'readwrite');
    for (const key of existing) {
      if (!valid.has(String(key))) {
        await tx.store.delete(key);
      }
    }
    await tx.done;
  } catch {
    // Best-effort cleanup.
  }
}
