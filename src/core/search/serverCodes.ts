import { openDB, type IDBPDatabase } from 'idb';
import { SEARCH_CODES_DB } from '../storage/keys';
import { openRows, rowName, sealRow } from '../storage/sealedRows';
import { getServerSearchState } from './serverSearch';
import type { DejaVuItemKind } from './similarity';

const { NAME, VERSION, STORE, SCOPE_INDEX } = SEARCH_CODES_DB;

/** What our server read of one note or reminder. */
export interface ItemCodes {
  kind: DejaVuItemKind;
  itemId: string;
  model: string;
  /** One fingerprint for each part of the text. It shows when that part has changed. */
  prints: string[];
  /** The codes of these parts, one after the other. */
  vector: Int8Array;
}
export type ItemName = Pick<ItemCodes, 'kind' | 'itemId'>;
export const itemKey = ({ kind, itemId }: ItemName) => `${kind}:${itemId}`;

let database: Promise<IDBPDatabase> | null = null;
function getDb() {
  database ??= openDB(NAME, VERSION, {
    upgrade(db) {
      db.createObjectStore(STORE, { keyPath: 'key' }).createIndex(SCOPE_INDEX, 'scopeId', { unique: false });
    }
  }).catch((err) => {
    database = null;
    throw err;
  });
  return database;
}

/** Turning it off, turning on the vault and signing out all delete these codes. Nothing may follow. */
const mayKeep = (uid: string) => ['on', 'resting'].includes(getServerSearchState(uid));

// This copy only saves time and work. Without it, the same codes come from the database.
export async function listCodes(uid: string): Promise<ItemCodes[]> {
  try {
    const rows = await (await getDb()).getAllFromIndex(STORE, SCOPE_INDEX, uid);
    return mayKeep(uid) ? openRows<ItemCodes & { key: string; scopeId: string }>(STORE, uid, rows, Int8Array) : [];
  } catch {
    return [];
  }
}

/** Saves some items, encrypted, and forgets others. */
export async function updateCodes(uid: string, changed: ItemCodes[], gone: ItemName[] = []): Promise<void> {
  try {
    const rows = await Promise.all(changed.map(({ kind, itemId, model, prints, vector }) => sealRow(STORE, {
      key: itemKey({ kind, itemId }), scopeId: uid, kind, itemId, model, prints, vector
    })));
    const names = await Promise.all(gone.map((item) => rowName(STORE, uid, itemKey(item))));
    const db = await getDb();
    if (!mayKeep(uid)) return;
    const { store, done } = db.transaction(STORE, 'readwrite');
    await Promise.all([
      ...rows.map((row) => row && store.put(row)), ...names.map((name) => name && store.delete(name)), done
    ]);
  } catch {
    // Private browsing or a full disk.
  }
}
