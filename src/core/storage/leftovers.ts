import { endOldVersionSessions } from '../auth/sessionChannel';
import { getActiveDek, isVaultLockedForUser } from '../crypto/e2eeSession';
import { buildKeyAad, decryptPayload, isE2eeEnvelope } from '../crypto/e2eeVault';
import { diaryOwners, forgetDiaryHere } from '../diary/device';
import { accountSettled, browserKeys, isProtected, listSlots, restoreUnsent, SLOT_PREFIX, VAULT_KEYS } from './accountStore';
import { isCloudSyncConfigured } from './cloudSyncAdapter';
import { getDb, STORE_NAME } from './database';
import { clearAccountVectors, clearScopeDejaVuVectors } from './dejaVuCleanup';
import { LOOK_KEY } from './keys';
import { getActiveUserScopeId, getScopedStorageKey, listAccountBaseKeys, listCloudSyncBaseKeys, onAccountLeft } from './scope';

// Earlier versions kept every account's workspace in this browser in readable form.
// This file moves it to the cloud or to encrypted storage, then deletes the readable copy.
const OLD_UNSENT = 'karthik_pg_dirty_keys_v1';
const OLD_PENDING = 'karthik_pg_pending_idb_v1';
const OLD_CURSOR = 'karthik_pg_pull_cursor_v1';
const LAST_USED = 'karthik_pg_last_used_v1';
const VAULT_MARKER = 'playground:vault:';
const VAULT_LOCK = 'playground:lock';
const KEEP_MS = 30 * 24 * 60 * 60 * 1000;

type UnsentMap = Record<string, Record<string, number>>;

function readJson<T extends object>(name: string): T {
  try {
    return (JSON.parse(window.localStorage.getItem(name) || '{}') ?? {}) as T;
  } catch {
    return {} as T;
  }
}

function writeJson(name: string, value: object): void {
  if (Object.keys(value).length) window.localStorage.setItem(name, JSON.stringify(value));
  else window.localStorage.removeItem(name);
}

async function readableDbKeys(): Promise<string[]> {
  if (typeof indexedDB === 'undefined') return [];
  try {
    const range = IDBKeyRange.bound('u_', 'u_\uffff');
    return (await (await getDb()).getAllKeys(STORE_NAME, range)).map(String);
  } catch {
    return [];
  }
}

async function readOld(scoped: string): Promise<unknown> {
  const text = window.localStorage.getItem(scoped);
  // The old version wrote localStorage first, so a pending entry means it is the newer one.
  if (text !== null && readJson<Record<string, number>>(OLD_PENDING)[scoped] !== undefined) return parseOld(text);
  if (typeof indexedDB !== 'undefined') {
    const stored: unknown = await (await getDb()).get(STORE_NAME, scoped);
    if (stored !== undefined) return stored;
  }
  return text === null ? undefined : parseOld(text);
}

/** Text that is not JSON was never readable by the app either, so there is nothing to move. */
function parseOld(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function deleteOld(uid: string, base: string): Promise<void> {
  const scoped = getScopedStorageKey(base, uid);
  window.localStorage.removeItem(scoped);
  if (typeof indexedDB !== 'undefined') await (await getDb()).delete(STORE_NAME, scoped);
  const unsent = readJson<UnsentMap>(OLD_UNSENT);
  if (unsent[uid]) {
    delete unsent[uid][base];
    if (!Object.keys(unsent[uid]).length) delete unsent[uid];
    writeJson(OLD_UNSENT, unsent);
  }
  const pending = readJson<Record<string, number>>(OLD_PENDING);
  delete pending[scoped];
  writeJson(OLD_PENDING, pending);
}

let oldTabsEnded: Promise<void> | null = null;
/** A tab still running the old version could rewrite or misread these copies, so sign it out first. */
function endOldTabs(): Promise<void> {
  oldTabsEnded ??= (async () => {
    endOldVersionSessions();
    await new Promise((resolve) => setTimeout(resolve, 150));
  })();
  return oldTabsEnded;
}

/** Old readable copies whose unsent work is in memory but could not be encrypted yet. */
const waiting = new Set<string>();

/**
 * Moves the signed-in account's old readable data. `cloudKeys` lists what the cloud already
 * has: anything missing there is uploaded, never thrown away.
 */
export async function moveOldWorkspace(uid: string, cloudKeys: Set<string>): Promise<void> {
  const inDb = new Set(await readableDbKeys());
  const bases = listAccountBaseKeys().filter((base) => {
    const scoped = getScopedStorageKey(base, uid);
    return inDb.has(scoped) || window.localStorage.getItem(scoped) !== null;
  });
  if (!bases.length) return;
  await endOldTabs();
  const synced = new Set(listCloudSyncBaseKeys());
  const unsent = readJson<UnsentMap>(OLD_UNSENT)[uid] ?? {};
  // The Recycle Bin goes first, so merging does not bring deleted items back.
  bases.sort((a, b) => Number(b.includes('_trash_')) - Number(a.includes('_trash_')));
  for (const base of bases) {
    try {
      if (!(await moveOldCopy(uid, base, synced.has(base) && (unsent[base] !== undefined || !cloudKeys.has(base))))) return;
    } catch {
      // One copy that cannot be opened stays for the next start. It must not block the account.
    }
  }
}

/** Returns false when the account or its lock changed and moving has to stop. */
async function moveOldCopy(uid: string, base: string, needed: boolean): Promise<boolean> {
  if (needed) {
    let value = await readOld(getScopedStorageKey(base, uid));
    if (isE2eeEnvelope(value)) {
      const vault = getActiveDek(uid);
      if (vault?.kid !== value.kid) return true; // Already encrypted. It waits for the vault.
      value = await decryptPayload(vault.dek, value, { aad: buildKeyAad(uid, base) });
    }
    if (getActiveUserScopeId() !== uid || (VAULT_KEYS.has(base) && isVaultLockedForUser(uid))) return false;
    if (value !== undefined && value !== null) {
      restoreUnsent(uid, base, value);
      if (!isProtected(base)) {
        waiting.add(getScopedStorageKey(base, uid));
        return true;
      }
    }
  }
  await deleteOld(uid, base);
  return true;
}

/** Called after an upload: a readable copy that was kept as a precaution is no longer needed. */
export async function finishMoving(uid: string, bases: string[]): Promise<void> {
  for (const base of bases) {
    if (waiting.delete(getScopedStorageKey(base, uid))) await deleteOld(uid, base).catch(() => {});
  }
}

const NOTE_EVERY_MS = 60 * 60 * 1000;
/** Remembers that this account is in use here, which restarts its 30 days. */
export function noteAccountUsed(uid: string, always = false): void {
  const lastUsed = readJson<Record<string, number>>(LAST_USED);
  const now = Date.now();
  if (!always && Math.abs(now - (lastUsed[uid] ?? 0)) < NOTE_EVERY_MS) return;
  try {
    writeJson(LAST_USED, { ...lastUsed, [uid]: now });
  } catch {
    // Storage is full. The time of the last unsent edit still counts.
  }
}
onAccountLeft((uid) => { if (uid && isCloudSyncConfigured()) noteAccountUsed(uid, true); });

/**
 * Removes what other accounts left in this browser. Uploaded data goes right away. Work that
 * was never uploaded waits 30 days for its owner to sign in here. Guest work is never touched.
 */
export async function tidyDevice(activeUid: string | null): Promise<void> {
  if (!isCloudSyncConfigured()) return;
  const lastUsed = readJson<Record<string, number>>(LAST_USED);
  const now = Date.now();
  const slots = await listSlots();
  const readable = new Set([...await readableDbKeys(), ...browserKeys().filter((name) => /^u_.+::/.test(name))]);
  const markers = browserKeys().filter((name) => name.startsWith(VAULT_MARKER));
  const owner = (name: string) => name.slice(2, name.indexOf('::'));
  const accounts = new Set([...readable].map(owner));
  slots.forEach(({ uid }) => accounts.add(uid));
  diaryOwners().forEach((uid) => accounts.add(uid));
  markers.forEach((name) => accounts.add(name.slice(VAULT_MARKER.length)));
  if (activeUid) accounts.add(activeUid);

  const next: Record<string, number> = {};
  for (const uid of accounts) {
    const lastEdit = Math.max(0, ...slots.filter((slot) => slot.uid === uid).map(({ stamp }) => stamp));
    next[uid] = uid === activeUid ? now : Math.min(Math.max(lastUsed[uid] ?? (lastEdit || now), lastEdit), now);
    if (uid === activeUid) continue;
    const expired = now - next[uid] > KEEP_MS;
    const old = [...readable].filter((name) => owner(name) === uid);
    if (old.length) await endOldTabs();
    const unsent = readJson<UnsentMap>(OLD_UNSENT)[uid] ?? {};
    for (const name of old) {
      const base = name.slice(name.indexOf('::') + 2);
      if (getActiveUserScopeId() === uid) break; // They signed in while this was running.
      if (expired || unsent[base] === undefined) await deleteOld(uid, base);
    }
    if (!expired || getActiveUserScopeId() === uid) continue;
    delete next[uid];
    window.localStorage.removeItem(VAULT_MARKER + uid);
    forgetDiaryHere(uid);
    for (const { slot, uid: slotOwner, inDb } of slots) {
      if (slotOwner !== uid) continue;
      window.localStorage.removeItem(slot);
      if (inDb) await (await getDb()).delete(STORE_NAME, slot);
    }
  }
  // Another tab may have used an account while this was running.
  const latest = readJson<Record<string, number>>(LAST_USED);
  for (const uid of Object.keys(next)) next[uid] = Math.max(next[uid], Math.min(latest[uid] ?? 0, now));
  writeJson(LAST_USED, next);
  window.localStorage.removeItem(OLD_CURSOR);
  await clearAccountVectors(activeUid);
}

/**
 * Removes everything a deleted account left in this browser. Call it after the account was
 * closed in this tab. Guest work and other accounts are not touched.
 */
export async function forgetAccount(uid: string): Promise<void> {
  if (!uid) return;
  await accountSettled(); // A save that was under way would come back afterwards.
  forgetDiaryHere(uid);
  for (const name of browserKeys()) {
    if (name.startsWith(`u_${uid}::`) || name.startsWith(`${SLOT_PREFIX}${uid}::`) ||
        name.endsWith(`::${uid}`) || name === VAULT_MARKER + uid || name === LOOK_KEY) {
      window.localStorage.removeItem(name);
    }
  }
  if (window.localStorage.getItem(VAULT_LOCK)?.includes(JSON.stringify(uid))) window.localStorage.removeItem(VAULT_LOCK);
  for (const name of [LAST_USED, OLD_UNSENT, OLD_PENDING]) {
    const kept = Object.entries(readJson<Record<string, unknown>>(name))
      .filter(([key]) => key !== uid && !key.startsWith(`u_${uid}::`));
    writeJson(name, Object.fromEntries(kept));
  }
  await clearScopeDejaVuVectors(uid);
  if (typeof indexedDB === 'undefined') return;
  const db = await getDb();
  for (const prefix of [`u_${uid}::`, `${SLOT_PREFIX}${uid}::`]) {
    await db.delete(STORE_NAME, IDBKeyRange.bound(prefix, prefix + '\uffff'));
  }
}

/** True when an account that is not signed in has work here that never reached the cloud. */
export async function hasWaitingWork(): Promise<boolean> {
  if (!isCloudSyncConfigured()) return false;
  if (Object.values(readJson<UnsentMap>(OLD_UNSENT)).some((keys) => Object.keys(keys).length)) return true;
  if (browserKeys().some((name) => name.startsWith(SLOT_PREFIX))) return true;
  return (await listSlots()).some(({ holder }) => holder !== 'device');
}
