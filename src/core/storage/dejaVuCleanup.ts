import { openDB } from 'idb';
import { DEJA_VU_DB, PERSONAL_MEMORY_DB } from './keys';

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

const clearScopedStore = async (config: Store, scopeId: string) => {
  if (scopeId) await deleteRows(config, () => true, scopeId);
};

/**
 * Deletes every account's search index and category memory except the active account's,
 * and any row an earlier version saved without encryption. Both rebuild by themselves.
 */
export async function clearAccountVectors(activeUid: string | null): Promise<void> {
  const unwanted = ({ scopeId, box }: Row) => scopeId !== 'guest' && (scopeId !== activeUid || !box);
  await Promise.all([deleteRows(DEJA_VU_DB, unwanted), deleteRows(PERSONAL_MEMORY_DB, unwanted)]);
}

/**
 * Deletes every locally indexed Déjà Vu record AND personal category memory record
 * belonging to a single account scope from IndexedDB. Lives in `core/storage` so
 * sign-out, expiry, and vault enable/lock wipe all local ML memory automatically.
 */
export async function clearScopeDejaVuVectors(scopeId: string): Promise<void> {
  await Promise.all([
    clearScopedStore(DEJA_VU_DB, scopeId),
    clearScopedStore(PERSONAL_MEMORY_DB, scopeId)
  ]);
}

export async function clearScopePersonalMemory(scopeId: string): Promise<void> {
  await clearScopedStore(PERSONAL_MEMORY_DB, scopeId);
}
