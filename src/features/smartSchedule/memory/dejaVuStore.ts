import { openDB, type IDBPDatabase } from 'idb';
import type { DejaVuCandidate, DejaVuItemKind } from './similarity';

const DB_NAME = 'karthik_pg_dejavu_v1';
const DB_VERSION = 1;
const STORE_NAME = 'vectors';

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
          store.createIndex('by_scope', 'scopeId', { unique: false });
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
  const promise = getDb();
  if (!promise) return [];
  try {
    const db = await promise;
    return (await db.getAllFromIndex(STORE_NAME, 'by_scope', scopeId)) as StoredDejaVuVector[];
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
  const promise = getDb();
  if (!promise) return;
  try {
    const db = await promise;
    const record: StoredDejaVuVector = {
      key: makeKey(scopeId, entry.kind, entry.itemId),
      scopeId,
      kind: entry.kind,
      itemId: entry.itemId,
      title: entry.title,
      snippet: entry.snippet,
      textHash: entry.textHash,
      vector: entry.vector instanceof Float32Array ? entry.vector : Float32Array.from(entry.vector),
      meta: entry.meta,
      updatedAt: Date.now()
    };
    await db.put(STORE_NAME, record);
  } catch {
    // Best-effort local index; ignore quota/private-browsing failures.
  }
}

export async function pruneDejaVuVectors(scopeId: string, validKeys: Set<string>): Promise<void> {
  const promise = getDb();
  if (!promise) return;
  try {
    const db = await promise;
    const existing = (await db.getAllFromIndex(
      STORE_NAME,
      'by_scope',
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

export async function clearScopeDejaVuVectors(scopeId: string): Promise<void> {
  const promise = getDb();
  if (!promise) return;
  try {
    const db = await promise;
    const existing = (await db.getAllFromIndex(
      STORE_NAME,
      'by_scope',
      scopeId
    )) as StoredDejaVuVector[];
    const tx = db.transaction(STORE_NAME, 'readwrite');
    for (const row of existing) {
      await tx.store.delete(row.key);
    }
    await tx.done;
  } catch {
    // Ignore storage errors.
  }
}

export function buildDejaVuKey(scopeId: string, kind: DejaVuItemKind, itemId: string): string {
  return makeKey(scopeId, kind, itemId);
}
