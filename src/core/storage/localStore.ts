import { checkAccountStillExists } from '../auth/accountDeletion';
import {
  getValidSupabaseAccessToken,
  refreshSupabaseSession
} from '../auth/supabaseAuthAdapter';
import { getCloudSyncConfig, isCloudSyncConfigured } from './cloudSyncAdapter';
import {
  clearE2eeSession,
  vaultKnown,
  getCachedKeyring,
  getActiveDek,
  isVaultLockedForUser,
  markUserUnencrypted,
  registerServerKeyring,
  storeUnlockedDek
} from '../crypto/e2eeSession';
import {
  buildKeyAad,
  decryptPayload,
  encryptPayload,
  isE2eeEnvelope,
  isE2eeKeyring,
  type E2eeKeyring
} from '../crypto/e2eeVault';
import { settleDiary } from '../diary/record';
import { loadAccountKey } from './accountKey';
import {
  accountSettled, changeAccountValue, getAccountValue, getUnsent, hasUnprotectedWork, isAccountLoaded,
  markAccountLoaded, markUnsent, markUploaded, mergeCloudValue, mergeTabValue, protectAgain, putAccountValue,
  removeAccountValue, restoreSaved, takeRestored, trashFirst, VAULT_KEYS
} from './accountStore';
import { migrateVault, type StagedVault } from './vaultMigration';
import { changeAccountList, keepRecentChanges, mergeTabList, tellLists, tellRecentChanges, uploadTogether } from './accountLists';
import { clearScopeDejaVuVectors } from './dejaVuCleanup';
import { changeList, forgetUnsaved, readSaved } from './deviceLists';
import {
  clearPushedKeysIfUnchanged, deviceSettled, getDirtySeqMapForUser, isCloudSyncableKey,
  markKeyDirty, removeDevice, saveDevice, writeDevice
} from './deviceStore';
import { BIN_OF, PRIVATE_KEYS, E2EE_KEYRING_KEY, LIST_KEYS, STORAGE_KEYS, type ListKey } from './keys';
import { finishMoving, moveOldWorkspace, noteAccountUsed } from './leftovers';
import { sameVersions, type ListState } from './mergeChange';
import type { StorageAdapter } from './StorageAdapter';
import {
  announceList,
  announceWorkspace,
  getActiveUserScopeId,
  getPrivateAccountId,
  onAccountLeft,
  getScopedStorageKey,
  listCloudSyncBaseKeys
} from './scope';
import { filterActiveByTombstones, mergeConflictValue, type SyncIdItem } from './syncMerge';
import { getSyncStatus, reportSyncError, subscribeSyncStatus, updateSyncStatus, type SyncStatusSnapshot } from './syncStatus';
import { askOtherTabs, connectTabs, joinRows, sendNow, tellOtherTabs, tellSaved, type TabRow } from './workspaceTabs';

export { getSyncStatus, subscribeSyncStatus };
export type { SyncStatusSnapshot };

let syncTimerId: number | null = null;
let inflightPushPromise: Promise<boolean> | null = null;
let inflightSyncPromise: Promise<boolean> | null = null;
let lifecycleHooked = false;
let migrationUser: string | null = null;
const blocked = new Set<string>();
const pendingImports = new Set<string>();
/** What each other tab sent, by key, until it can be applied. */
const fromTabs = new Map<string, Map<string, TabRow>>();
let pulling = 0;

// With cloud sync, an account lives in memory. Without it (the local development server),
// it uses plain browser storage like guest work.
const unsentKeys = (uid: string) => isCloudSyncConfigured() ? getUnsent(uid) : getDirtySeqMapForUser(uid);
const hasPendingDirtyKeys = (uid: string) => Object.keys(unsentKeys(uid)).length > 0;

async function readAccount(uid: string, base: string): Promise<unknown> {
  return isCloudSyncConfigured() ? getAccountValue(uid, base) : readSaved(getScopedStorageKey(base, uid));
}

// How far this tab has read the cloud's changes. Each tab has its own data, so each needs its own mark.
let pullCursor: { uid: string; at: string } | null = null;

export function getPullCursor(userId: string): string | null {
  return pullCursor?.uid === userId ? pullCursor.at : null;
}

export function clearPullCursor(userId?: string | null): void {
  if (!userId || pullCursor?.uid === userId) pullCursor = null;
}

function updatePullCursor(uid: string, at: string): void {
  const previous = getPullCursor(uid);
  if (!previous || Date.parse(previous) < Date.parse(at)) pullCursor = { uid, at };
}

function ensureLifecycleFlushHooks(): void {
  if (lifecycleHooked || typeof window === 'undefined') return;
  lifecycleHooked = true;
  const flushNow = () => {
    sendNow();
    void flushPendingUserSync({ keepalive: true });
  };
  window.addEventListener('pagehide', flushNow);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      flushNow();
    }
  });
  // Only asks when this device could not save the latest change.
  window.addEventListener('beforeunload', (event) => {
    if (hasUnprotectedWork()) event.preventDefault();
  });
}

if (typeof window !== 'undefined') {
  connectTabs({
    onRows(uid, from, rows) {
      const sent = fromTabs.get(from) ?? new Map<string, TabRow>();
      fromTabs.set(from, sent);
      for (const row of rows) sent.set(row.key, joinRows(sent.get(row.key), row));
      applyTabRows(uid);
    },
    onAsked: tellRecentChanges,
    onSaved(name) {
      const key = LIST_KEYS.find((list) => getScopedStorageKey(list) === name);
      if (key) announceList(key);
    }
  });
  onAccountLeft(() => fromTabs.clear());
}

/** Applies changes from other tabs. During a download or vault setup they wait until it ends. */
function applyTabRows(uid: string): void {
  if (!fromTabs.size || pulling || migrationUser === uid || !isAccountLoaded() || getActiveUserScopeId() !== uid) return;
  const locked = isVaultLockedForUser(uid);
  const senders = [...fromTabs.values()];
  fromTabs.clear();
  let changed = false;
  for (const sent of senders) {
    if (locked) VAULT_KEYS.forEach((key) => sent.delete(key));
    for (const key of LIST_KEYS) {
      if (mergeTabList(uid, key, sent)) changed = true;
      sent.delete(key);
      sent.delete(BIN_OF[key]);
    }
    if (applyRows(uid, [...sent.values()], mergeTabValue)) changed = true;
  }
  if (changed) announceWorkspace(uid);
  if (hasPendingDirtyKeys(uid)) scheduleSync(uid);
}

const CLOUD_FAST_DEBOUNCE_MS = 50;
const CLOUD_NOTES_DEBOUNCE_MS = 1500;

function formatSupabaseHttpError(prefix: string, status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { message?: string; hint?: string };
    const detail = parsed.message || parsed.hint;
    if (detail) return `${prefix} HTTP ${status}: ${detail}`;
  } catch {
    // Plain text fallback.
  }
  return `${prefix} HTTP ${status}`;
}

export async function pushUserWorkspaceToServer(
  userId: string,
  options: { keepalive?: boolean; onlyDirty?: boolean; onlyKeys?: string[] } = {}
): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  const runPush = async (): Promise<boolean> => {
    if (isCloudSyncConfigured() && (getActiveUserScopeId() !== userId || migrationUser === userId ||
        blocked.has(userId) || !vaultKnown(userId))) return false;
    if (isVaultLockedForUser(userId)) {
      reportSyncError('Vault locked. Unlock to resume encrypted sync.');
      return false;
    }

    const dirtySnapshot = unsentKeys(userId);
    let targetKeys: string[];
    if (options.onlyKeys) {
      targetKeys = options.onlyKeys.filter(isCloudSyncableKey);
    } else if (options.onlyDirty) {
      targetKeys = Object.keys(dirtySnapshot).filter(isCloudSyncableKey);
    } else {
      const dirtyKeys = Object.keys(dirtySnapshot).filter(isCloudSyncableKey);
      targetKeys = dirtyKeys.length > 0 ? dirtyKeys : listCloudSyncBaseKeys();
    }

    if (targetKeys.length === 0) {
      return true;
    }

    const pushedSeqs: Record<string, number> = {};
    const kv: Record<string, unknown> = {};
    for (const baseKey of targetKeys) {
      if (dirtySnapshot[baseKey] !== undefined) {
        pushedSeqs[baseKey] = dirtySnapshot[baseKey];
      }
      const val = await readAccount(userId, baseKey);
      if (val !== undefined && val !== null) {
        kv[baseKey] = val;
      }
    }

    if (isCloudSyncConfigured()) {
      const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
      let token = await getValidSupabaseAccessToken();
      if (!supabaseUrl || !supabaseAnonKey || !token) {
        reportSyncError('Session expired. Please sign in again to sync.');
        return false;
      }
      const activeDek = getActiveDek(userId);
      if (getActiveUserScopeId() !== userId || !vaultKnown(userId) ||
          isVaultLockedForUser(userId) || blocked.has(userId)) return false;
      const rows: Array<{ user_id: string; key: string; value: unknown; updated_at: string }> = [];
      const updatedAtIso = new Date().toISOString();
      try {
        for (const [key, value] of Object.entries(kv)) {
          if (isE2eeEnvelope(value)) throw new Error('Unexpected encrypted record');
          rows.push({
            user_id: userId,
            key,
            value: PRIVATE_KEYS.has(key) && activeDek
              ? await encryptPayload(activeDek.dek, value, { aad: buildKeyAad(userId, key), kid: activeDek.kid })
              : value,
            updated_at: updatedAtIso
          });
        }
      } catch (err) {
        console.warn('[Playground Sync] Encryption failed, push aborted:', err);
        reportSyncError('Encryption failed. Changes kept locally only.');
        return false;
      }
      // Encrypting takes a moment. Stop if the account, vault or lock changed meanwhile.
      if (getActiveUserScopeId() !== userId || isVaultLockedForUser(userId) || blocked.has(userId) ||
          getActiveDek(userId)?.kid !== activeDek?.kid) return false;
      if (rows.length === 0) {
        markUploaded(userId, pushedSeqs);
        return true;
      }

      updateSyncStatus({ state: 'syncing', lastSyncedAt: getSyncStatus().lastSyncedAt });

      const sendPush = async (bearer: string) =>
        fetch(`${supabaseUrl}/rest/v1/playground_kv?on_conflict=user_id,key`, {
          method: 'POST',
          keepalive: Boolean(options.keepalive),
          headers: {
            'Content-Type': 'application/json',
            Prefer: 'resolution=merge-duplicates,return=minimal',
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${bearer}`
          },
          body: JSON.stringify(rows)
        });

      try {
        let res = await sendPush(token);
        if (res.status === 401) {
          const refreshed = await refreshSupabaseSession();
          if (refreshed) {
            token = refreshed;
            res = await sendPush(token);
          }
        }
        if (!res.ok) {
          const errText = await res.text().catch(() => '');
          console.warn('[Playground Sync] Cloud push failed:', res.status);
          if (res.status < 500 && res.status !== 401) void checkAccountStillExists(userId);
          reportSyncError(formatSupabaseHttpError('Cloud push', res.status, errText));
          return false;
        }
        markUploaded(userId, pushedSeqs);
        await finishMoving(userId, Object.keys(pushedSeqs));
        updateSyncStatus({ state: 'synced', lastSyncedAt: Date.now() });
        return true;
      } catch (err) {
        console.warn('[Playground Sync] Cloud push network error:', err);
        reportSyncError('Offline. Changes queued locally.');
        return false;
      }
    }

    try {
      const res = await fetch('/api/workspace', {
        method: 'PUT',
        credentials: 'same-origin',
        keepalive: Boolean(options.keepalive),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ kv })
      });
      if (res.ok) {
        clearPushedKeysIfUnchanged(userId, pushedSeqs);
      }
      return res.ok;
    } catch {
      return false;
    }
  };

  if (inflightPushPromise) {
    await inflightPushPromise;
    // If another write came in while waiting, run once more for remaining dirty keys.
    if (!options.onlyKeys && !hasPendingDirtyKeys(userId)) {
      return true;
    }
  }

  const p = runPush().finally(() => {
    if (inflightPushPromise === p) {
      inflightPushPromise = null;
    }
  });
  inflightPushPromise = p;
  return p;
}

/** Merges cloud rows, or rows from another tab, into memory. Returns true if anything changed. */
function applyRows(uid: string, rows: TabRow[], merge = mergeCloudValue): boolean {
  const allowed = new Set(listCloudSyncBaseKeys());
  let changed = false;
  // Trash first, so merging active lists leaves out newly trashed items.
  for (const { key, value } of rows.filter((row) => allowed.has(row.key)).sort((a, b) => trashFirst(a.key, b.key))) {
    if (value !== undefined && value !== null && merge(uid, key, value)) changed = true;
  }
  // Drop active items that another device deleted permanently.
  for (const [active, trash] of [
    [STORAGE_KEYS.NOTES, STORAGE_KEYS.NOTES_TRASH], [STORAGE_KEYS.REMINDERS, STORAGE_KEYS.REMINDERS_TRASH]
  ]) {
    const items = getAccountValue(uid, active);
    const trashed = getAccountValue(uid, trash);
    if (!Array.isArray(items) || !Array.isArray(trashed)) continue;
    const kept = filterActiveByTombstones<SyncIdItem>(items, trashed);
    if (kept.length === items.length) continue;
    putAccountValue(uid, active, kept);
    if (getUnsent(uid)[active] !== undefined) markUnsent(uid, active);
    changed = true;
  }
  return changed;
}

function newestUpdate(rows: Array<{ updated_at?: string }>): string | null {
  return rows.reduce<string | null>((newest, { updated_at: at }) =>
    at && Number.isFinite(Date.parse(at)) && (!newest || Date.parse(at) > Date.parse(newest)) ? at : newest, null);
}

export async function hydrateUserWorkspaceFromServer(
  userId: string,
  options: { forceDispatch?: boolean; fullRefresh?: boolean } = {}
): Promise<boolean> {
  pulling += 1;
  try {
    return await pullWorkspace(userId, options);
  } finally {
    pulling -= 1;
    applyTabRows(userId);
  }
}

async function pullWorkspace(
  userId: string,
  options: { forceDispatch?: boolean; fullRefresh?: boolean }
): Promise<boolean> {
  if (typeof window === 'undefined') return false;

  if (inflightPushPromise) {
    await inflightPushPromise;
  }

  if (isCloudSyncConfigured()) {
    if (migrationUser === userId || getActiveUserScopeId() !== userId) return false;
    if (isVaultLockedForUser(userId) && getCachedKeyring(userId) && !options.fullRefresh) return false;
    blocked.add(userId);
    noteAccountUsed(userId);
    const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
    let token = await getValidSupabaseAccessToken();
    if (!supabaseUrl || !supabaseAnonKey || !token) {
      reportSyncError('Could not reach your account. Check your connection and retry.');
      return false;
    }
    ensureLifecycleFlushHooks();
    if (!isAccountLoaded()) updateSyncStatus({ state: 'syncing', lastSyncedAt: getSyncStatus().lastSyncedAt });
    const requestKey = (bearer: string) => loadAccountKey(userId, supabaseUrl, {
      apikey: supabaseAnonKey, Authorization: `Bearer ${bearer}`
    });
    const firstToken = token;
    const keyRequest = requestKey(firstToken);

    const cursor = options.fullRefresh || !isAccountLoaded() || !vaultKnown(userId) || isVaultLockedForUser(userId)
      ? null : getPullCursor(userId);
    const deltaFilter = cursor ? `&updated_at=gt.${encodeURIComponent(cursor)}` : '';
    // Keep server AI caches out of both full and incremental workspace downloads.
    // Only use a delta after this session has verified the complete workspace.
    const keys = [...listCloudSyncBaseKeys(), E2EE_KEYRING_KEY]
      .map((key) => encodeURIComponent(key))
      .join(',');
    const sendPull = async (bearer: string) =>
      fetch(
        `${supabaseUrl}/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(userId)}${deltaFilter}&key=in.(${keys})&select=key,value,updated_at`,
        {
          headers: {
            apikey: supabaseAnonKey,
            Authorization: `Bearer ${bearer}`
          }
        }
      );

    try {
      let res = await sendPull(token);
      if (res.status === 401) {
        const refreshed = await refreshSupabaseSession();
        if (refreshed) {
          token = refreshed;
          res = await sendPull(token);
        }
      }
      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        console.warn('[Playground Sync] Cloud pull failed:', res.status);
        reportSyncError(formatSupabaseHttpError('Cloud pull', res.status, errText));
        return false;
      }

      const rows = (await res.json()) as Array<{
        key?: string;
        value?: unknown;
        updated_at?: string;
      }>;

      if (getActiveUserScopeId() !== userId || migrationUser === userId) return false;
      if (!Array.isArray(rows)) throw new Error('Invalid cloud response');
      const keyringRow = rows.find((r) => r.key === E2EE_KEYRING_KEY);
      const dataRows = rows.filter((r) => r.key !== E2EE_KEYRING_KEY);
      const hasEnvelope = dataRows.some((r) => isE2eeEnvelope(r.value));

      let activeDek = getActiveDek(userId);
      if (keyringRow && !isE2eeKeyring(keyringRow.value)) throw new Error('Invalid vault');
      if (keyringRow && isE2eeKeyring(keyringRow.value)) {
        const reg = await registerServerKeyring(userId, keyringRow.value);
        if (!reg.unlocked || !reg.dek) {
          reportSyncError('Vault locked. Enter your passphrase or recovery key.');
          return false;
        }
        activeDek = { kid: keyringRow.value.kid, dek: reg.dek };
      } else if (isVaultLockedForUser(userId) || (hasEnvelope && !activeDek)) {
        reportSyncError('Vault locked. Enter your passphrase or recovery key.');
        return false;
      } else if (!cursor && activeDek) {
        // An account deleted on another device looks like this too.
        void checkAccountStillExists(userId);
        throw new Error('Missing vault');
      } else if (!cursor && !keyringRow && !hasEnvelope && !activeDek) {
        markUserUnencrypted(userId);
      }

      const decodedRows: TabRow[] = [];
      for (const row of dataRows) {
        if (!row.key) continue;
        if (activeDek && PRIVATE_KEYS.has(row.key)) {
          if (!isE2eeEnvelope(row.value) || row.value.kid !== activeDek.kid) throw new Error('Invalid encrypted row');
          const value = await decryptPayload(activeDek.dek, row.value, { aad: buildKeyAad(userId, row.key) });
          decodedRows.push({ key: row.key, value });
        } else {
          if (isE2eeEnvelope(row.value)) throw new Error('Unexpected encrypted record');
          decodedRows.push({ key: row.key, value: row.value });
        }
      }
      const keyReady = await keyRequest || (token !== firstToken && await requestKey(token));
      const current = () => getActiveUserScopeId() === userId && !isVaultLockedForUser(userId) && migrationUser !== userId;
      if (!current()) return false;
      // Put back work this device had not uploaded, then combine it with the cloud copy.
      if (keyReady && hasUnprotectedWork()) protectAgain(userId);
      await restoreSaved(userId);
      if (!cursor) await moveOldWorkspace(userId, new Set(decodedRows.map(({ key }) => key)));
      if (!current()) return false;
      const restored = takeRestored();
      const changed = applyRows(userId, keepRecentChanges(userId, decodedRows)) || restored;
      LIST_KEYS.forEach((key) => uploadTogether(userId, key));
      blocked.delete(userId);
      markAccountLoaded();
      if (!cursor) askOtherTabs(userId);
      if (restored) LIST_KEYS.forEach(tellLists);
      if (keyReady) updateSyncStatus({ state: 'synced', lastSyncedAt: Date.now() });
      else reportSyncError('Connected, but this browser cannot protect unsent changes yet. Keep this page open until they are saved.');
      if (pendingImports.delete(userId)) await migrateGuestWorkspaceToUser(userId, { mergeExisting: true });
      const newest = newestUpdate(rows);
      if (newest && getActiveUserScopeId() === userId) updatePullCursor(userId, newest);
      if (hasPendingDirtyKeys(userId)) scheduleSync(userId);
      if ((changed || options.forceDispatch) && getActiveUserScopeId() === userId) announceWorkspace(userId);
      return changed;
    } catch {
      clearPullCursor(userId);
      reportSyncError('Could not verify or read your workspace. Sync paused. Reconnect and retry.');
      return false;
    }
  }

  try {
    const res = await fetch('/api/workspace', { credentials: 'same-origin' });
    if (!res.ok) return false;
    const data = (await res.json()) as { ok?: boolean; kv?: Record<string, unknown> };
    if (!data.ok || !data.kv || typeof data.kv !== 'object') return false;

    const dirtyNow = getDirtySeqMapForUser(userId);
    let changedCount = 0;
    markAccountLoaded();
    for (const baseKey of listCloudSyncBaseKeys()) {
      if (data.kv[baseKey] !== undefined && dirtyNow[baseKey] === undefined) {
        const scopedKey = getScopedStorageKey(baseKey, userId);
        const current = await readSaved(scopedKey);
        if (JSON.stringify(current) !== JSON.stringify(data.kv[baseKey])) {
          await writeDevice(scopedKey, data.kv[baseKey]);
          changedCount += 1;
        }
      }
    }
    if ((changedCount > 0 || options.forceDispatch) && getActiveUserScopeId() === userId) {
      announceWorkspace(userId);
    }
    return changedCount > 0;
  } catch {
    return false;
  }
}

export async function enableAccountE2ee(userId: string, staged: StagedVault): Promise<void> {
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  const token = await getValidSupabaseAccessToken();
  if (!supabaseUrl || !supabaseAnonKey || !token || getActiveUserScopeId() !== userId) {
    throw new Error('Sign in again before enabling encryption.');
  }
  await accountSettled();
  const ready = () => getActiveUserScopeId() === userId && !hasPendingDirtyKeys(userId) &&
    !getCachedKeyring(userId) && !isVaultLockedForUser(userId) && !inflightPushPromise && !inflightSyncPromise;
  if (migrationUser || !ready()) throw new Error('Finish syncing changes before enabling encryption.');
  migrationUser = userId;
  blocked.add(userId);
  try {
    const snapshot = await migrateVault(userId, staged, supabaseUrl, {
      apikey: supabaseAnonKey, Authorization: 'Bearer ' + token
    }, async base => isCloudSyncableKey(base) ? getAccountValue(userId, base) : undefined, ready);
    if (getActiveUserScopeId() !== userId) throw new Error('Account changed. Keep your recovery key.');
    await storeUnlockedDek(userId, staged.keyring, staged.dek);
    applyRows(userId, [...snapshot].map(([key, value]) => ({ key, value })));
    protectAgain(userId);
    await accountSettled();
    await clearScopeDejaVuVectors(userId);
    clearPullCursor(userId);
    blocked.delete(userId);
    announceWorkspace(userId);
    if (!hasPendingDirtyKeys(userId)) updateSyncStatus({ state: 'synced', lastSyncedAt: Date.now() });
  } catch (err) {
    clearPullCursor(userId);
    reportSyncError('Sync paused. Verify your vault by syncing again.');
    throw err;
  } finally {
    migrationUser = null;
    applyTabRows(userId);
  }
  if (hasPendingDirtyKeys(userId)) await flushPendingUserSync();
}

export async function uploadKeyringSlotUpdate(
  userId: string,
  nextKeyring: E2eeKeyring,
  dek: CryptoKey
): Promise<void> {
  if (!isCloudSyncConfigured()) {
    throw new Error('Cloud sync is not configured.');
  }
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  let token = await getValidSupabaseAccessToken();
  if (!supabaseUrl || !supabaseAnonKey || !token) {
    throw new Error('Please sign in again to update your vault passphrase.');
  }

  if (getActiveUserScopeId() !== userId || nextKeyring.kid !== getCachedKeyring(userId)?.kid) {
    throw new Error('Vault changed. Sign in again.');
  }
  const res = await fetch(`${supabaseUrl}/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(userId)}&key=eq.${E2EE_KEYRING_KEY}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Prefer: 'return=representation',
      apikey: supabaseAnonKey, Authorization: `Bearer ${token}` },
    body: JSON.stringify({ value: nextKeyring })
  });
  if (!res.ok || (await res.json()).length !== 1 || getActiveUserScopeId() !== userId) {
    throw new Error('Could not verify the passphrase update.');
  }
  await storeUnlockedDek(userId, nextKeyring, dek);
}

export { clearE2eeSession };

export async function flushPendingUserSync(options: { keepalive?: boolean } = {}): Promise<boolean> {
  if (typeof window === 'undefined') return false;
  if (!isCloudSyncConfigured()) await deviceSettled();
  const hasTimer = syncTimerId !== null;
  if (syncTimerId !== null) {
    window.clearTimeout(syncTimerId);
    syncTimerId = null;
  }
  const uid = getActiveUserScopeId();
  if (!uid) return false;
  if (!hasTimer && !hasPendingDirtyKeys(uid)) return true;
  return pushUserWorkspaceToServer(uid, { ...options, onlyDirty: true });
}

/** Before signing out or locking: uploads, then waits for saves on this device. False if work is still at risk. */
export async function saveBeforeLeaving(): Promise<boolean> {
  await Promise.all([flushPendingUserSync(), settleDiary()]);
  await accountSettled();
  return !hasUnprotectedWork();
}

/**
 * Wait for the active pull, merge and dirty-key upload to settle.
 */
export async function waitForInflightSync(): Promise<void> {
  if (inflightSyncPromise) {
    await inflightSyncPromise.catch(() => false);
  }
}

export async function syncUserWorkspaceNow(
  userId: string,
  options: { pushFirst?: boolean; forceDispatch?: boolean; fullRefresh?: boolean } = {}
): Promise<boolean> {
  if (inflightSyncPromise) {
    const previous = await inflightSyncPromise;
    if (getActiveUserScopeId() !== userId || (vaultKnown(userId) && !options.fullRefresh)) return previous;
  }
  inflightSyncPromise = (async () => {
    try {
      const hadDirty = hasPendingDirtyKeys(userId) || syncTimerId !== null;
      if (hadDirty && syncTimerId !== null) {
        window.clearTimeout(syncTimerId);
        syncTimerId = null;
      }

      // Pull first (merging any concurrent offline dirty keys cleanly), then push
      // only dirty keys so offline edits on two devices never clobber each other.
      const pulled = await hydrateUserWorkspaceFromServer(userId, {
        forceDispatch: options.forceDispatch,
        fullRefresh: options.fullRefresh
      });

      if (getActiveUserScopeId() === userId && hasPendingDirtyKeys(userId) && !blocked.has(userId)) {
        await flushPendingUserSync();
      }
      return pulled;
    } finally {
      inflightSyncPromise = null;
    }
  })();
  return inflightSyncPromise;
}

/** Marks a local development account's key for upload. Cloud accounts are marked by accountStore. */
function scheduleSignedInSync(baseKey: string): void {
  const uid = getActiveUserScopeId();
  if (!uid || typeof window === 'undefined' || !isCloudSyncableKey(baseKey)) return;
  ensureLifecycleFlushHooks();
  if (!isCloudSyncConfigured()) markKeyDirty(uid, baseKey);
  scheduleSync(uid);
}

/** Uploads a change of a local development account, now or when that account is back. */
function uploadLater(account: string | null, key: string): void {
  if (!account) return;
  if (account === getActiveUserScopeId()) scheduleSignedInSync(key);
  else markKeyDirty(account, key);
}

function scheduleSync(uid: string): void {
  if (syncTimerId !== null) {
    window.clearTimeout(syncTimerId);
  }
  // If any fast key (e.g. Reminders) is also dirty alongside Notes, sync promptly; otherwise
  // wait 1.5s while typing Notes so rapid pauses don't spam cloud writes.
  const dirtyKeys = Object.keys(unsentKeys(uid));
  const hasUrgentKey = dirtyKeys.some((k) => k !== STORAGE_KEYS.NOTES);
  const delayMs = hasUrgentKey ? CLOUD_FAST_DEBOUNCE_MS : CLOUD_NOTES_DEBOUNCE_MS;

  syncTimerId = window.setTimeout(() => {
    syncTimerId = null;
    const currentUid = getActiveUserScopeId();
    if (currentUid) {
      void pushUserWorkspaceToServer(currentUid, { onlyDirty: true });
    }
  }, delayMs);
}

/**
 * Imports work from the Guest workspace into a user's account namespace.
 * When `mergeExisting` is true (signing into an existing account), combines notes,
 * reminders, trash, and focus history with existing cloud data without overwriting
 * account preferences or existing items.
 */
export async function migrateGuestWorkspaceToUser(
  userId: string,
  options: { mergeExisting?: boolean } = {}
): Promise<void> {
  if (isVaultLockedForUser(userId) || blocked.has(userId)) {
    pendingImports.add(userId);
    return;
  }
  const mergeableContentKeys = new Set<string>([
    STORAGE_KEYS.NOTES,
    STORAGE_KEYS.NOTES_TRASH,
    STORAGE_KEYS.REMINDERS,
    STORAGE_KEYS.REMINDERS_TRASH,
    STORAGE_KEYS.POMODORO_HISTORY
  ]);
  const migratedKeys: string[] = [];

  for (const baseKey of listCloudSyncBaseKeys()) {
    const guestKey = getScopedStorageKey(baseKey, null);
    const guestVal = await readSaved(guestKey);
    if (guestVal === undefined || guestVal === null) continue;

    const existingVal = options.mergeExisting ? await readAccount(userId, baseKey) : undefined;
    let nextVal: unknown = guestVal;

    if (options.mergeExisting && existingVal !== undefined && existingVal !== null) {
      if (!mergeableContentKeys.has(baseKey)) {
        continue;
      }
      nextVal = mergeConflictValue(baseKey, existingVal, guestVal);
      if (JSON.stringify(nextVal) === JSON.stringify(existingVal)) {
        continue;
      }
    }
    if (isCloudSyncConfigured()) {
      if (getActiveUserScopeId() !== userId) throw new Error('Account changed.');
      changeAccountValue(userId, baseKey, nextVal);
    } else {
      await writeDevice(getScopedStorageKey(baseKey, userId), nextVal);
      markKeyDirty(userId, baseKey);
    }
    migratedKeys.push(baseKey);
  }

  if (migratedKeys.length > 0) {
    if (getActiveUserScopeId() === userId) {
      announceWorkspace(userId);
    }
    await pushUserWorkspaceToServer(userId, { onlyKeys: migratedKeys });
  }
}

/**
 * What features use to read and save. Guest work goes to this browser's storage. A signed-in
 * account's work stays in memory, is saved encrypted until uploaded, and syncs per key.
 */
export const localStore: StorageAdapter = {
  async get<T>(key: string, fallback: T, shown?: ListState): Promise<T> {
    const uid = getPrivateAccountId(key);
    if (uid) {
      await accountSettled();
      if (getPrivateAccountId(key) !== uid || (VAULT_KEYS.has(key) && isVaultLockedForUser(uid))) return fallback;
      const value = getAccountValue(uid, key);
      return value === undefined ? fallback : value as T;
    }
    const scoped = getScopedStorageKey(key);
    await deviceSettled();
    const value = await readSaved(scoped, shown);
    return value === undefined || getScopedStorageKey(key) !== scoped ? fallback : value as T;
  },

  async set<T>(key: string, value: T): Promise<void> {
    const uid = getPrivateAccountId(key);
    if (uid) {
      if (value === undefined || (VAULT_KEYS.has(key) && isVaultLockedForUser(uid))) return;
      // Everything up to here and in changeAccountValue is synchronous on purpose.
      if (changeAccountValue(uid, key, value)) {
        tellOtherTabs(key);
        scheduleSignedInSync(key);
      }
      return accountSettled();
    }
    const scoped = getScopedStorageKey(key);
    const localAccount = scoped !== key && isCloudSyncableKey(key) ? getActiveUserScopeId() : null;
    return saveDevice(scoped, key, value, localAccount, () => uploadLater(localAccount, key));
  },

  async change(key: ListKey, before: ListState, after: ListState): Promise<void> {
    const bin = BIN_OF[key];
    const uid = getPrivateAccountId(key);
    if (uid) {
      if (VAULT_KEYS.has(key) && isVaultLockedForUser(uid)) return;
      // Everything here is synchronous on purpose, as in `set`.
      const { lists, keys } = changeAccountList(uid, key, before, after);
      keys.forEach(scheduleSignedInSync);
      if (!sameVersions(after, lists)) announceList(key);
      return accountSettled();
    }
    const names = { items: getScopedStorageKey(key), bin: getScopedStorageKey(bin) };
    const localAccount = names.items === key ? null : getActiveUserScopeId();
    const uploads = [key, ...(after.bin && after.bin !== before.bin ? [bin] : [])];
    if (localAccount) uploads.forEach((name) => markKeyDirty(localAccount, name));
    const { changed, asShown } = await changeList(names, before, after);
    uploads.forEach((name) => uploadLater(localAccount, name));
    if (changed) tellSaved(names.items);
    if (!asShown && getScopedStorageKey(key) === names.items) announceList(key);
  },

  async remove(key: string): Promise<void> {
    const uid = getPrivateAccountId(key);
    if (uid) {
      if (!VAULT_KEYS.has(key) || !isVaultLockedForUser(uid)) removeAccountValue(uid, key);
      return;
    }
    const scoped = getScopedStorageKey(key);
    forgetUnsaved(scoped);
    await removeDevice(scoped);
    if (LIST_KEYS.some((list) => list === key)) tellSaved(scoped);
    if (scoped !== key && isCloudSyncableKey(key)) scheduleSignedInSync(key);
  }
};
