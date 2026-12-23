import { openDB, type IDBPDatabase } from 'idb';

export const STORE_NAME = 'kv';
let opened: Promise<IDBPDatabase> | null = null;

export function getDb(): Promise<IDBPDatabase> {
  opened ??= openDB('karthik-playground-db', 1, {
    upgrade(db) {
      if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
    }
  });
  return opened;
}
