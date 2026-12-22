import { openDB } from 'idb';
import { DEJA_VU_DB, PERSONAL_MEMORY_DB } from './keys';

async function clearScopedStore(
  config: { NAME: string; VERSION: number; STORE: string; SCOPE_INDEX: string },
  scopeId: string
): Promise<void> {
  if (!scopeId || typeof indexedDB === 'undefined') return;
  try {
    const db = await openDB(config.NAME, config.VERSION, {
      upgrade(upgradeDb) {
        if (!upgradeDb.objectStoreNames.contains(config.STORE)) {
          const store = upgradeDb.createObjectStore(config.STORE, { keyPath: 'key' });
          store.createIndex(config.SCOPE_INDEX, 'scopeId', { unique: false });
        }
      }
    });
    const keys = await db.getAllKeysFromIndex(config.STORE, config.SCOPE_INDEX, scopeId);
    if (keys.length > 0) {
      const tx = db.transaction(config.STORE, 'readwrite');
      for (const key of keys) {
        await tx.store.delete(key);
      }
      await tx.done;
    }
    db.close();
  } catch {
    // Ignore storage errors (private mode / unavailable IndexedDB).
  }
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
