import { getActiveDek, isVaultLockedForUser, subscribeE2eeState } from '../../../core/crypto/e2eeSession';
import { openDB, type IDBPDatabase } from 'idb';
import { clearScopeDejaVuVectors } from '../../../core/storage/dejaVuCleanup';
import { DEJA_VU_DB } from '../../../core/storage/keys';
import type { DejaVuCandidate, DejaVuItemKind } from './similarity';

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
  title: string;
  snippet?: string;
  textHash: string;
  vector: Float32Array;
  meta?: DejaVuCandidate['meta'];
  updatedAt: number;
}

// This optional index contains readable titles. Keep it transient while a vault is open.
const transient = new Map<string, StoredDejaVuVector>();
subscribeE2eeState(({ userId, status }) => {
  for (const [id, row] of transient) {
    if (row.scopeId !== userId || status !== 'unlocked') transient.delete(id);
  }
});

let dbPromise: Promise<IDBPDatabase> | null = null;

function makeKey(scopeId: string, kind: DejaVuItemKind, itemId: string): string {
  return `${scopeId}::${kind}::${itemId}`;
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
    return (await db.getAllFromIndex(STORE_NAME, SCOPE_INDEX, scopeId)) as StoredDejaVuVector[];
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
    ...entry, key: makeKey(scopeId, entry.kind, entry.itemId), scopeId,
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
    if (getActiveDek(scopeId) || isVaultLockedForUser(scopeId)) return;
    await db.put(STORE_NAME, record);
  } catch {
    // Best-effort local index; ignore quota/private-browsing failures.
  }
}

export async function pruneDejaVuVectors(scopeId: string, validKeys: Set<string>): Promise<void> {
  if (isVaultLockedForUser(scopeId)) return;
  if (getActiveDek(scopeId)) {
    for (const id of transient.keys()) if (!validKeys.has(id)) transient.delete(id);
    return;
  }
  const promise = getDb();
  if (!promise) return;
  try {
    const db = await promise;
    const existing = (await db.getAllFromIndex(
      STORE_NAME,
      SCOPE_INDEX,
      scopeId
    )) as StoredDejaVuVector[];
    const tx = db.transaction(STORE_NAME, 'readwrite');
    for (const row of existing) {
      if (!validKeys.has(row.key)) {
        await tx.store.delete(row.key);
      }
    }
    await tx.done;
  } catch {
    // Best-effort cleanup.
  }
}

export function buildDejaVuKey(scopeId: string, kind: DejaVuItemKind, itemId: string): string {
  return makeKey(scopeId, kind, itemId);
}
