import { getVaultSeal, isVaultLockedForUser, openVaultSeal, subscribeE2eeState } from '../crypto/e2eeSession';
import { isE2eeEnvelope } from '../crypto/e2eeVault';
import { openText, sealText } from '../crypto/sealedBox';
import { forgetAccountKey, getAccountKey } from './accountKey';
import { dropMemory, readMemory, writeMemory } from './accountMemory';
import { getDb, STORE_NAME } from './database';
import { PRIVATE_KEYS, STORAGE_KEYS } from './keys';
import { getActiveUserScopeId, listCloudSyncBaseKeys, onAccountLeft } from './scope';
import { mergeConflictValue } from './syncMerge';
import { reportSyncError } from './syncStatus';

/**
 * Storage for a signed-in account. Synced data stays in this tab's memory. Only work that
 * has not been uploaded yet is saved in the browser, encrypted, and removed after upload.
 *
 * Each saved copy is called a slot: `prefix account :: key :: tab`. Tabs never share a slot,
 * so one tab cannot overwrite or delete another tab's unsent work.
 */
export const SLOT_PREFIX = 'karthik_pg_sealed_v1::';
/** Slot name for data that is never uploaded, such as text of shared notes used by search. */
const DEVICE = 'device';
const tab = crypto.randomUUID();
const tabLock = 'playground-tab:';

/** Everything the optional vault protects, including summaries derived from it. */
export const VAULT_KEYS = new Set<string>([...PRIVATE_KEYS, STORAGE_KEYS.BRIEFING_CACHE]);
const isSynced = (base: string) => listCloudSyncBaseKeys().includes(base);

let loaded = false;
let lastStamp = 0;
const unsent = new Map<string, number>();
/** Unsent work that exists only in memory, because it could not be encrypted or stored. */
const unprotected = new Set<string>();
/** Values set before the cloud copy arrived, so they may be defaults rather than choices. */
const early = new Set<string>();
/** Slots kept in IndexedDB because localStorage was full. */
const oversized = new Set<string>();
const loadListeners = new Set<() => void>();

// Keeps larger, asynchronous saves in order.
let queue: Promise<void> = Promise.resolve();
let restoring: Promise<unknown> = Promise.resolve();

function setLoaded(next: boolean): void {
  if (loaded === next) return;
  loaded = next;
  loadListeners.forEach((listener) => listener());
}

export const isAccountLoaded = () => loaded;
export const markAccountLoaded = () => {
  early.clear();
  setLoaded(true);
};
export function subscribeAccountLoaded(listener: () => void): () => void {
  loadListeners.add(listener);
  return () => { loadListeners.delete(listener); };
}

// The browser releases this lock when the tab closes or crashes. That is how another
// tab knows that the unsent work left behind has no owner.
if (typeof navigator !== 'undefined' && navigator.locks) {
  void navigator.locks.request(tabLock + tab, () => new Promise<void>(() => {})).catch(() => {});
}
async function openTabs(): Promise<Set<string>> {
  try {
    const { held = [] } = await navigator.locks.query();
    return new Set(held.map(({ name = '' }) => name.slice(tabLock.length)));
  } catch {
    return new Set();
  }
}

const slotName = (uid: string, base: string, holder: string) => SLOT_PREFIX + [uid, base, holder].join('::');
const label = (uid: string, base: string) => `${uid}::${base}`;

function nextStamp(): number {
  lastStamp = Math.max(Date.now(), lastStamp + 1);
  return lastStamp;
}

type Sealed = { json: string } | { kid: string; wrapped: unknown; box: string };

/** Encrypts the current value, or returns null when no key is available. Never falls back to plain text. */
function sealValue(uid: string, base: string): string | null {
  const key = getAccountKey(uid);
  const json = readMemory(uid, base);
  if (!key || json === undefined) return null;
  const vault = VAULT_KEYS.has(base) ? getVaultSeal(uid) : null;
  const content: Sealed = vault
    ? { kid: vault.kid, wrapped: vault.wrapped, box: sealText(vault.key, label(uid, base), json) }
    : { json };
  return sealText(key, label(uid, base), JSON.stringify(content));
}

/** Returns undefined when the vault that protects the value is locked. */
async function openValue(uid: string, base: string, box: string): Promise<string | undefined> {
  const key = getAccountKey(uid);
  if (!key || (VAULT_KEYS.has(base) && isVaultLockedForUser(uid))) return undefined;
  const content = JSON.parse(openText(key, label(uid, base), box)) as Sealed;
  if ('json' in content) return content.json;
  if (!isE2eeEnvelope(content.wrapped)) return undefined;
  const vaultKey = await openVaultSeal(uid, content.kid, content.wrapped);
  return vaultKey ? openText(vaultKey, label(uid, base), content.box) : undefined;
}

function enqueue(work: () => Promise<void>, onFailure?: () => void): void {
  queue = queue.then(work).catch(() => onFailure?.());
}

/** Saves unsent work before returning, so closing the tab right after an edit cannot lose it. */
function protect(uid: string, base: string, stamp: number): void {
  const box = sealValue(uid, base);
  unprotected.add(base);
  if (!box) return;
  const slot = slotName(uid, base, tab);
  const record = JSON.stringify({ stamp, box });
  try {
    window.localStorage.setItem(slot, record);
    unprotected.delete(base);
    if (oversized.delete(slot)) enqueue(async () => (await getDb()).delete(STORE_NAME, slot));
    return;
  } catch {
    // localStorage is full. IndexedDB has far more room, but saves a moment later.
  }
  oversized.add(slot);
  enqueue(async () => {
    await (await getDb()).put(STORE_NAME, record, slot);
    if (getActiveUserScopeId() !== uid || unsent.get(base) !== stamp) return;
    window.localStorage.removeItem(slot);
    unprotected.delete(base);
  }, () => reportSyncError('Could not save on this device. Check available storage before closing.'));
}

function dropSlot(slot: string): void {
  try {
    window.localStorage.removeItem(slot);
  } catch {
    // Ignore storage errors.
  }
  if (oversized.delete(slot)) enqueue(async () => (await getDb()).delete(STORE_NAME, slot));
}

export function getAccountValue(uid: string, base: string): unknown {
  const json = readMemory(uid, base);
  return json === undefined ? undefined : JSON.parse(json);
}

/** Records a value that matches the cloud copy. It stays in memory. */
export function putAccountValue(uid: string, base: string, value: unknown): void {
  writeMemory(uid, base, JSON.stringify(value));
}

/** Records a change. Returns false when nothing changed. */
export function changeAccountValue(uid: string, base: string, value: unknown): boolean {
  const json = JSON.stringify(value);
  if (json === readMemory(uid, base)) return false;
  writeMemory(uid, base, json);
  if (!isSynced(base)) {
    keepOnDevice(uid, base);
    return false;
  }
  if (!loaded) early.add(base);
  markUnsent(uid, base);
  return true;
}

export function markUnsent(uid: string, base: string): void {
  const stamp = nextStamp();
  unsent.set(base, stamp);
  protect(uid, base, stamp);
}

function keepOnDevice(uid: string, base: string): void {
  const box = sealValue(uid, base);
  if (!box || typeof indexedDB === 'undefined') return;
  const record = JSON.stringify({ stamp: nextStamp(), box });
  enqueue(async () => { await (await getDb()).put(STORE_NAME, record, slotName(uid, base, DEVICE)); });
}

export function removeAccountValue(uid: string, base: string): void {
  dropMemory(uid, base);
  if (isSynced(base) || typeof indexedDB === 'undefined') return;
  enqueue(async () => (await getDb()).delete(STORE_NAME, slotName(uid, base, DEVICE)));
}

export function getUnsent(uid: string): Record<string, number> {
  return uid === getActiveUserScopeId() ? Object.fromEntries(unsent) : {};
}

export const hasUnprotectedWork = () => unprotected.size > 0;

/** Forgets the saved copy of everything uploaded, unless it changed during the upload. */
export function markUploaded(uid: string, stamps: Record<string, number>): void {
  if (uid !== getActiveUserScopeId()) return;
  for (const [base, stamp] of Object.entries(stamps)) {
    if (unsent.get(base) !== stamp) continue;
    unsent.delete(base);
    unprotected.delete(base);
    dropSlot(slotName(uid, base, tab));
  }
}

/** Encrypts again after the key or vault changed. */
export function protectAgain(uid: string): void {
  for (const [base, stamp] of unsent) protect(uid, base, stamp);
  for (const base of [STORAGE_KEYS.SHARED_SEARCH_CACHE, STORAGE_KEYS.BRIEFING_CACHE]) keepOnDevice(uid, base);
}

/** Ids in the matching Recycle Bin, so merging two versions does not bring those items back. */
function trashedIds(uid: string, base: string): Set<string> | undefined {
  const trash = base === STORAGE_KEYS.NOTES ? STORAGE_KEYS.NOTES_TRASH
    : base === STORAGE_KEYS.REMINDERS ? STORAGE_KEYS.REMINDERS_TRASH : null;
  const items = trash && getAccountValue(uid, trash);
  return Array.isArray(items) ? new Set(items.map((item) => item?.id).filter((id) => typeof id === 'string')) : undefined;
}

/** Combines a cloud value with unsent work. Returns true if this tab's value changed. */
export function mergeCloudValue(uid: string, base: string, remote: unknown): boolean {
  const current = getAccountValue(uid, base);
  if (!unsent.has(base)) {
    if (sameJson(current, remote)) return false;
    putAccountValue(uid, base, remote);
    return true;
  }
  const merged = early.has(base) && !isMergeable(base)
    ? remote : mergeConflictValue(base, current, remote, trashedIds(uid, base));
  if (sameJson(merged, current)) return false;
  putAccountValue(uid, base, merged);
  markUnsent(uid, base);
  return true;
}

/** Adds unsent work found on this device to what the tab already has, and marks it for upload. */
export function restoreUnsent(uid: string, base: string, saved: unknown): void {
  const current = getAccountValue(uid, base);
  // Newer work in this tab wins over older saved work. Saved work wins over the cloud copy.
  const newer = unsent.has(base) && !early.has(base);
  let merged = saved;
  if (current !== undefined) {
    const ids = trashedIds(uid, base);
    if (!newer) merged = mergeConflictValue(base, saved, current, ids);
    else merged = isMergeable(base) ? mergeConflictValue(base, current, saved, ids) : current;
  }
  early.delete(base);
  putAccountValue(uid, base, merged);
  markUnsent(uid, base);
}

export const isProtected = (base: string) => unsent.has(base) && !unprotected.has(base);
export const trashFirst = (a: string, b: string) => Number(b.includes('_trash_')) - Number(a.includes('_trash_'));

/** These merge safely, item by item or by time. The rest are single choices. */
function isMergeable(base: string): boolean {
  return base === STORAGE_KEYS.POMODORO_HISTORY || base === STORAGE_KEYS.ACCOUNT_SETTINGS ||
    base === STORAGE_KEYS.EMAIL_REVIEW || base === STORAGE_KEYS.NOTES || base === STORAGE_KEYS.NOTES_TRASH ||
    base === STORAGE_KEYS.REMINDERS || base === STORAGE_KEYS.REMINDERS_TRASH;
}

/** The database reorders object keys, so comparing text would report changes that did not happen. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  // JSON drops undefined values, so ignore them here too.
  const keys = (value: object) => Object.keys(value).filter((key) => (value as Record<string, unknown>)[key] !== undefined);
  const left = keys(a);
  return left.length === keys(b).length && left.every((key) =>
    Object.prototype.hasOwnProperty.call(b, key) &&
    sameJson((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

export function browserKeys(): string[] {
  try {
    return Array.from({ length: window.localStorage.length }, (_, i) => window.localStorage.key(i) ?? '');
  } catch {
    return [];
  }
}

export interface Slot { slot: string; uid: string; base: string; holder: string; stamp: number; box: string; inDb: boolean }

/** Lists encrypted copies on this device, for one account or all of them. */
export async function listSlots(uid?: string): Promise<Slot[]> {
  const prefix = SLOT_PREFIX + (uid ? uid + '::' : '');
  const found: Slot[] = [];
  const add = (slot: string, raw: unknown, inDb: boolean) => {
    try {
      const [owner, base, holder] = slot.slice(SLOT_PREFIX.length).split('::');
      const { stamp, box } = JSON.parse(String(raw)) as { stamp: number; box: string };
      if (owner && base && holder && typeof box === 'string') found.push({ slot, uid: owner, base, holder, stamp, box, inDb });
    } catch {
      // Not a saved copy.
    }
  };
  for (const name of browserKeys()) {
    if (name.startsWith(prefix)) add(name, window.localStorage.getItem(name), false);
  }
  if (typeof indexedDB !== 'undefined') {
    try {
      const db = await getDb();
      const range = IDBKeyRange.bound(prefix, prefix + '\uffff');
      for (const name of await db.getAllKeys(STORE_NAME, range)) add(String(name), await db.get(STORE_NAME, name), true);
    } catch {
      // IndexedDB is unavailable in some private windows.
    }
  }
  return found.sort((a, b) => trashFirst(a.base, b.base) || b.stamp - a.stamp);
}

/** Loads work that a closed or crashed tab could not upload. */
export function restoreSaved(uid: string): Promise<unknown> {
  restoring = restoring.then(async () => {
    if (!getAccountKey(uid) || getActiveUserScopeId() !== uid) return;
    const slots = await listSlots(uid);
    if (!slots.length) return;
    const others = await openTabs();
    others.delete(tab);
    for (const { slot, base, holder, box, inDb } of slots) {
      if (others.has(holder) || (holder === tab && unsent.has(base))) continue;
      let json: string | undefined;
      try {
        json = await openValue(uid, base, box);
      } catch {
        continue; // Damaged, or saved with a key that no longer exists. It expires on its own.
      }
      if (getActiveUserScopeId() !== uid) return;
      if (json === undefined || (VAULT_KEYS.has(base) && isVaultLockedForUser(uid))) continue;
      if (holder === DEVICE) {
        if (readMemory(uid, base) === undefined) writeMemory(uid, base, json);
        continue;
      }
      restoreUnsent(uid, base, JSON.parse(json));
      // Keep the old copy until this tab has safely saved its own.
      const mine = slot === slotName(uid, base, tab);
      if (!isProtected(base) || (mine && (!inDb || oversized.has(slot)))) continue;
      if (inDb) enqueue(async () => (await getDb()).delete(STORE_NAME, slot));
      else dropSlot(slot);
    }
  }).catch(() => {});
  return restoring;
}

/** Resolves when work saved on this device has been loaded and pending saves have finished. */
export async function accountSettled(): Promise<void> {
  await restoring;
  await queue;
}

onAccountLeft(() => {
  forgetAccountKey();
  unsent.clear();
  unprotected.clear();
  early.clear();
  oversized.clear();
  setLoaded(false);
});

subscribeE2eeState(({ userId, status }) => {
  if (!userId || userId !== getActiveUserScopeId()) return;
  if (status === 'locked') {
    // Encrypted copies of unsent work stay on the device and return after unlocking.
    for (const base of VAULT_KEYS) {
      dropMemory(userId, base);
      unsent.delete(base);
      unprotected.delete(base);
    }
    setLoaded(false);
  } else if (status === 'unlocked') {
    void restoreSaved(userId);
  }
});
