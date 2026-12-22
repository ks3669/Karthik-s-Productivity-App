import { openDB } from 'idb';
import { DEJA_VU_DB } from './keys';

/**
 * Deletes every locally indexed Déjà Vu record belonging to a single account scope
 * from IndexedDB. Lives in `core/storage` so sign-out/expiry can wipe cached
 * plaintext titles and snippets even when the Reminders feature isn't loaded.
 */
export async function clearScopeDejaVuVectors(scopeId: string): Promise<void> {
  if (!scopeId || typeof indexedDB === 'undefined') return;
  try {
    const db = await openDB(DEJA_VU_DB.NAME, DEJA_VU_DB.VERSION, {
      upgrade(upgradeDb) {
        if (!upgradeDb.objectStoreNames.contains(DEJA_VU_DB.STORE)) {
          const store = upgradeDb.createObjectStore(DEJA_VU_DB.STORE, { keyPath: 'key' });
          store.createIndex(DEJA_VU_DB.SCOPE_INDEX, 'scopeId', { unique: false });
        }
      }
    });
    const keys = await db.getAllKeysFromIndex(
      DEJA_VU_DB.STORE,
      DEJA_VU_DB.SCOPE_INDEX,
      scopeId
    );
    if (keys.length > 0) {
      const tx = db.transaction(DEJA_VU_DB.STORE, 'readwrite');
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
