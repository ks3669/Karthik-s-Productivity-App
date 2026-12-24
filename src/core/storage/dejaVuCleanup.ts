import { openDB } from 'idb';
import { DEJA_VU_DB, PERSONAL_MEMORY_DB, SEARCH_CODES_DB } from './keys';

type Store = { NAME: string; VERSION: number; STORE: string; SCOPE_INDEX: string };
type Row = { key: string; scopeId: string; box?: unknown };

async function deleteRows(config: Store, unwanted: (row: Row) => boolean, scopeId?: string): Promise<void> {
  if (typeof indexedDB === 'undefined') return;
  try {
    const db = await openDB(config.NAME, config.VERSION, {
      upgrade(upgradeDb) {
        if (!upgradeDb.objectStoreNames.contains(config.STORE)) {
          const store = upgradeDb.createObjectStore(config.STORE, { keyPath: 'key' });
          store.createIndex(config.SCOPE_INDEX, 'scopeId', { unique: false });
        }
      }
    });
    const tx = db.transaction(config.STORE, 'readwrite');
    let cursor = await tx.store.index(config.SCOPE_INDEX).openCursor(scopeId);
    while (cursor) {
      if (unwanted(cursor.value as Row)) await cursor.delete();
      cursor = await cursor.continue();
    }
    await tx.done;
    db.close();
  } catch {
    // Ignore storage errors (private mode / unavailable IndexedDB).
  }
}

const SEARCH_STORES: Store[] = [DEJA_VU_DB, SEARCH_CODES_DB];

const clearScopedStore = async (config: Store, scopeId: string) => {
  if (scopeId) await deleteRows(config, () => true, scopeId);
};

/**
 * Deletes every account's search index and category memory except the active account's,
 * and any row an earlier version saved without encryption. Both rebuild by themselves.
 */
export async function clearAccountVectors(activeUid: string | null): Promise<void> {
  const unwanted = ({ scopeId, box }: Row) => scopeId !== 'guest' && (scopeId !== activeUid || !box);
  await Promise.all([...SEARCH_STORES, PERSONAL_MEMORY_DB].map((config) => deleteRows(config, unwanted)));
}

/**
 * Deletes both search indexes AND personal category memory belonging to a single
 * account scope from IndexedDB. Lives in `core/storage` so
 * sign-out, expiry, and vault enable/lock wipe all local ML memory automatically.
 */
export async function clearScopeDejaVuVectors(scopeId: string): Promise<void> {
  await Promise.all([...SEARCH_STORES, PERSONAL_MEMORY_DB].map((config) => clearScopedStore(config, scopeId)));
}

/** Deletes this device's codes from our server, for example when someone turns that search off. */
export async function clearSearchCodes(scopeId: string): Promise<void> {
  await clearScopedStore(SEARCH_CODES_DB, scopeId);
}

export async function clearScopePersonalMemory(scopeId: string): Promise<void> {
  await clearScopedStore(PERSONAL_MEMORY_DB, scopeId);
}
