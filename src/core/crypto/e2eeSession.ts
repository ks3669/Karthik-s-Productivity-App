import { openDB, type IDBPDatabase } from 'idb';
import { E2EE_DB } from '../storage/keys';
import type { E2eeKeyring } from './e2eeVault';

export type E2eeStatus = 'unencrypted' | 'locked' | 'unlocked';

export interface E2eeStateSnapshot {
  userId: string | null;
  status: E2eeStatus;
  kid: string | null;
}

interface StoredKeyEntry {
  userId: string;
  kid: string;
  dek: CryptoKey;
}

let dbPromise: Promise<IDBPDatabase> | null = null;
const memoryDeks = new Map<string, { kid: string; dek: CryptoKey }>();
const memoryKeyrings = new Map<string, E2eeKeyring>();
const listeners = new Set<(state: E2eeStateSnapshot) => void>();

let currentSnapshot: E2eeStateSnapshot = {
  userId: null,
  status: 'unencrypted',
  kid: null
};

function emit(next: E2eeStateSnapshot): void {
  currentSnapshot = next;
  for (const fn of listeners) fn(next);
}

function getDb(): Promise<IDBPDatabase> | null {
  if (typeof indexedDB === 'undefined') return null;
  if (!dbPromise) {
    dbPromise = openDB(E2EE_DB.NAME, E2EE_DB.VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(E2EE_DB.STORE)) {
          db.createObjectStore(E2EE_DB.STORE, { keyPath: 'userId' });
        }
      }
    }).catch((err) => {
      dbPromise = null;
      throw err;
    });
  }
  return dbPromise;
}

export function getE2eeState(): E2eeStateSnapshot {
  return currentSnapshot;
}

export function subscribeE2eeState(listener: (state: E2eeStateSnapshot) => void): () => void {
  listeners.add(listener);
  listener(currentSnapshot);
  return () => {
    listeners.delete(listener);
  };
}

export function getCachedKeyring(userId: string): E2eeKeyring | null {
  return memoryKeyrings.get(userId) ?? null;
}

export function getActiveDek(userId: string): { kid: string; dek: CryptoKey } | null {
  return memoryDeks.get(userId) ?? null;
}

export function isVaultLockedForUser(userId: string): boolean {
  return memoryKeyrings.has(userId) && !memoryDeks.has(userId);
}

/**
 * Persists a **non-extractable** CryptoKey in IndexedDB so page refreshes stay
 * unlocked while JavaScript can never export raw key bytes.
 */
export async function storeUnlockedDek(
  userId: string,
  keyring: E2eeKeyring,
  dek: CryptoKey
): Promise<void> {
  memoryKeyrings.set(userId, keyring);
  memoryDeks.set(userId, { kid: keyring.kid, dek });
  emit({ userId, status: 'unlocked', kid: keyring.kid });

  const promise = getDb();
  if (!promise) return;
  try {
    const db = await promise;
    const entry: StoredKeyEntry = { userId, kid: keyring.kid, dek };
    await db.put(E2EE_DB.STORE, entry);
  } catch {
    // Non-fatal: key still works in memory for this tab session.
  }
}

/**
 * Registers a server keyring for `userId` and checks IndexedDB for a matching
 * unlocked non-extractable CryptoKey.
 */
export async function registerServerKeyring(
  userId: string,
  keyring: E2eeKeyring
): Promise<{ unlocked: boolean; dek: CryptoKey | null }> {
  memoryKeyrings.set(userId, keyring);

  const memHit = memoryDeks.get(userId);
  if (memHit && memHit.kid === keyring.kid) {
    emit({ userId, status: 'unlocked', kid: keyring.kid });
    return { unlocked: true, dek: memHit.dek };
  }

  const promise = getDb();
  if (promise) {
    try {
      const db = await promise;
      const stored = (await db.get(E2EE_DB.STORE, userId)) as StoredKeyEntry | undefined;
      if (stored && stored.kid === keyring.kid && stored.dek) {
        memoryDeks.set(userId, { kid: stored.kid, dek: stored.dek });
        emit({ userId, status: 'unlocked', kid: keyring.kid });
        return { unlocked: true, dek: stored.dek };
      }
    } catch {
      // Fall through to locked state.
    }
  }

  memoryDeks.delete(userId);
  emit({ userId, status: 'locked', kid: keyring.kid });
  return { unlocked: false, dek: null };
}

export function markUserUnencrypted(userId: string): void {
  if (!memoryKeyrings.has(userId)) {
    emit({ userId, status: 'unencrypted', kid: null });
  }
}

/**
 * Locks the vault on this device: wipes the non-extractable key from memory and
 * IndexedDB while keeping the keyring metadata so the unlock modal appears.
 */
export async function lockVaultForUser(userId: string): Promise<void> {
  memoryDeks.delete(userId);
  const kr = memoryKeyrings.get(userId);
  if (kr) {
    emit({ userId, status: 'locked', kid: kr.kid });
  } else {
    emit({ userId, status: 'unencrypted', kid: null });
  }
  const promise = getDb();
  if (!promise) return;
  try {
    const db = await promise;
    await db.delete(E2EE_DB.STORE, userId);
  } catch {
    // Ignore storage errors.
  }
}

/**
 * Clears all E2EE key material for `userId` on sign-out or session expiration.
 */
export async function clearE2eeSession(userId?: string | null): Promise<void> {
  if (userId) {
    memoryDeks.delete(userId);
    memoryKeyrings.delete(userId);
  } else {
    memoryDeks.clear();
    memoryKeyrings.clear();
  }
  emit({ userId: null, status: 'unencrypted', kid: null });

  const promise = getDb();
  if (!promise) return;
  try {
    const db = await promise;
    if (userId) {
      await db.delete(E2EE_DB.STORE, userId);
    } else {
      await db.clear(E2EE_DB.STORE);
    }
  } catch {
    // Ignore storage errors.
  }
}
