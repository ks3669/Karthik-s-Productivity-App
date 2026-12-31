import { getDb, STORE_NAME } from './database';
import { STORAGE_KEYS } from './keys';
import { listCloudSyncBaseKeys } from './scope';
import { reportSyncError } from './syncStatus';

/**
 * Plain storage in this browser. It holds guest work, device settings, and accounts of the
 * local development server. Accounts with cloud sync use accountStore instead.
 */
const DIRTY_SYNC_KEYS_KEY = 'karthik_pg_dirty_keys_v1';
const PENDING_IDB_KEYS_KEY = 'karthik_pg_pending_idb_v1';

type DirtyKeySeqMap = Record<string, Record<string, number>>;

let dirtyWriteCounter = Date.now() * 1000 + Math.floor(Math.random() * 1000);

export function isCloudSyncableKey(baseKey: string): boolean {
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

export function getDirtySeqMapForUser(userId: string): Record<string, number> {
  const all = readAllDirtyMaps();
  const userMap = all[userId];
  return userMap && typeof userMap === 'object' ? { ...userMap } : {};
}

export function markKeyDirty(userId: string, baseKey: string): void {
  if (!isCloudSyncableKey(baseKey)) return;
  dirtyWriteCounter += 1;
  const all = readAllDirtyMaps();
  const userMap = all[userId] && typeof all[userId] === 'object' ? { ...all[userId] } : {};
  userMap[baseKey] = dirtyWriteCounter;
  all[userId] = userMap;
  writeAllDirtyMaps(all);
}

export function clearPushedKeysIfUnchanged(userId: string, pushedSeqs: Record<string, number>): void {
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

// Keep writes in the order they were made.
let localWrites: Promise<void> = Promise.resolve();
export const deviceSettled = () => localWrites;
export function serializeWrite<T>(work: () => Promise<T>): Promise<T> {
  const result = localWrites.then(work);
  localWrites = result.then(() => {}, () => {
    reportSyncError('Could not save on this device. Check available storage before closing.');
  });
  return result;
}

/** Tells one save from the next. `deviceLists` has others, with the names of the tabs that are about to save. */
export type Mark = number | string;

/** Names whose value in localStorage is newer than the one in the database. */
export function readPendingIdbMap(): Record<string, Mark> {
  try {
    const raw = window.localStorage.getItem(PENDING_IDB_KEYS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, Mark>) : {};
  } catch {
    return {};
  }
}

function writePendingIdbMap(map: Record<string, Mark>): void {
  try {
    if (Object.keys(map).length === 0) {
      window.localStorage.removeItem(PENDING_IDB_KEYS_KEY);
    } else {
      window.localStorage.setItem(PENDING_IDB_KEYS_KEY, JSON.stringify(map));
    }
  } catch {
    // Ignore storage errors.
  }
}

export function markPendingIdbKey(scopedKey: string, mark: Mark = dirtyWriteCounter += 1): Mark {
  writePendingIdbMap({ ...readPendingIdbMap(), [scopedKey]: mark });
  return mark;
}

export function clearPendingIdbKey(scopedKey: string, expectedSeq?: Mark): void {
  const map = readPendingIdbMap();
  if (map[scopedKey] === undefined) return;
  if (expectedSeq !== undefined && map[scopedKey] !== expectedSeq) return;
  delete map[scopedKey];
  writePendingIdbMap(map);
}

export async function readDevice(scopedKey: string): Promise<unknown> {
  // The tab that saved this was closed, or has not finished saving, so the copy in localStorage
  // is the newest. It is only read here. Putting it in the database from this tab could undo a
  // save that another tab makes at the same moment.
  if (readPendingIdbMap()[scopedKey] !== undefined) {
    try {
      const raw = window.localStorage.getItem(scopedKey);
      if (raw !== null) return JSON.parse(raw) as unknown;
    } catch {
      // Fall through to IDB read.
    }
  }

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

/** Too big for the small store of the browser, which everything else needs: these go to the large one only. */
const IDB_ONLY_SUFFIXES = [STORAGE_KEYS.NOTES_TRASH, STORAGE_KEYS.REMINDERS_TRASH, STORAGE_KEYS.FINANCE];

function isIdbOnlyScopedKey(scopedKey: string): boolean {
  return IDB_ONLY_SUFFIXES.some(
    (base) => scopedKey === base || scopedKey.endsWith(`::${base}`)
  );
}

export async function writeDevice(scopedKey: string, value: unknown): Promise<void> {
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
    if (!wroteToIdb) throw new Error('Device storage is full.');
  }
}

/**
 * For what exists nowhere else, see `ONLY_HERE`: it is in the large store or it is not saved. Both of these fail when
 * that store does. A readable second copy in the small one would stay behind there, and be too big for it.
 */
export async function readLarge(name: string): Promise<unknown> {
  return (await getDb()).get(STORE_NAME, name);
}

/** With `instead`, the copy of that name goes at the same moment: both happen, or nothing does. */
export async function saveLarge(name: string, value: unknown, instead?: string): Promise<void> {
  const db = await getDb();
  if (!instead) {
    await db.put(STORE_NAME, value, name);
    return;
  }
  const tx = db.transaction(STORE_NAME, 'readwrite');
  await Promise.all([tx.store.put(value, name), tx.store.delete(instead), tx.done]);
}

/** Saves a value. `accountId` is set for a local development account whose changes need uploading. */
export async function saveDevice(
  scoped: string, key: string, value: unknown, accountId: string | null, onSaved: () => void
): Promise<void> {
  // Mirror synchronously to localStorage and mark dirty immediately so an instant page
  // refresh (0ms after clicking Undo / Keep original) never loses the edit.
  let pendingSeq: Mark | undefined;
  let olderSeq: Mark | undefined;
  if (typeof window !== 'undefined' && !isIdbOnlyScopedKey(scoped)) {
    try {
      window.localStorage.setItem(scoped, JSON.stringify(value));
      pendingSeq = markPendingIdbKey(scoped);
    } catch {
      // No room for a copy. The database still gets it below. After that, an older copy that a
      // closed tab left behind must not count as the newest any more.
      olderSeq = readPendingIdbMap()[scoped];
    }
    if (accountId) markKeyDirty(accountId, key);
  }

  return serializeWrite(async () => {
    const existing = await readDevice(scoped);
    if (existing !== undefined && JSON.stringify(existing) === JSON.stringify(value)) {
      if (pendingSeq === undefined) return;
      try {
        const db = await getDb();
        const idbVal = await db.get(STORE_NAME, scoped);
        if (idbVal !== undefined && JSON.stringify(idbVal) === JSON.stringify(value)) {
          clearPendingIdbKey(scoped, pendingSeq);
          return;
        }
      } catch {
        // Proceed to writeDevice below.
      }
    }
    await writeDevice(scoped, value);
    const seq = pendingSeq ?? olderSeq;
    if (seq !== undefined) clearPendingIdbKey(scoped, seq);
    onSaved();
  });
}

export async function removeDevice(scoped: string): Promise<void> {
  clearPendingIdbKey(scoped);
  await localWrites;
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
}
