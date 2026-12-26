import { checkAccountStillExists } from '../auth/accountDeletion';
import { getValidSupabaseAccessToken } from '../auth/supabaseAuthAdapter';
import { getActiveDek, isVaultLockedForUser } from '../crypto/e2eeSession';
import { buildKeyAad, encryptPayload, isE2eeEnvelope } from '../crypto/e2eeVault';
import { readLists, sameItems } from './accountLists';
import { getAccountValue, getUnsent, markUploaded } from './accountStore';
import { getCloudSyncConfig, jsonForDatabase } from './cloudSyncAdapter';
import { isCloudSyncableKey } from './deviceStore';
import { BIN_OF, LIST_KEYS, PRIVATE_KEYS, type ListKey } from './keys';
import { finishMoving } from './leftovers';
import type { ListState } from './mergeChange';
import { getActiveUserScopeId } from './scope';
import {
  canCompareVersions, forgetVersion, isNewVersion, markRefused, markSent, noteMade, serverLists, setServerLists, takeVersion, versionOf
} from './serverCopy';
import { sameJson } from './syncMerge';
import { getSyncStatus, reportSyncError, updateSyncStatus } from './syncStatus';
import { sendNow, tellMade, tellServerRows } from './workspaceTabs';
import { formatSupabaseHttpError, sendAgainIfExpired } from './workspaceTransfer';

/** `refused`: another device was quicker. Download that first, then try again. */
export type Outcome = 'saved' | 'refused' | 'failed';

/** When a page closes, the browser still sends 64 KB for it, all requests together. */
const LAST_BYTES = 60_000;

/** Two devices saved in the very same moment, and the database stopped one of them. */
const STOPPED = /"40(P01|001)"/;

const VAULT_LOCKED = 'Vault locked. Unlock to resume encrypted sync.';

class PushError extends Error {}

/** Another save at the very same moment is no failure: this one is tried again. */
async function throwUnlessStopped(uid: string, response: Response): Promise<void> {
  const text = await response.text().catch(() => '');
  if (STOPPED.test(text)) return;
  console.warn('[Playground Sync] Cloud push failed:', response.status);
  if (response.status < 500 && response.status !== 401) void checkAccountStillExists(uid);
  throw new PushError(formatSupabaseHttpError('Cloud push', response.status, text));
}

/**
 * Sends what this tab has and the server does not. Each row is saved in one step on the server, and
 * only over the version that this tab has seen. So what another device saved meanwhile is never
 * lost: the server refuses the row, and the caller puts the two together first.
 */
export async function pushToCloud(
  uid: string, { onlyKeys, keepalive = false }: { onlyKeys?: string[]; keepalive?: boolean }, isOpen: () => boolean
): Promise<Outcome> {
  if (!isOpen()) return 'failed';
  if (isVaultLockedForUser(uid)) {
    reportSyncError(VAULT_LOCKED);
    return 'failed';
  }
  const waiting = () => Object.keys(getUnsent(uid)).filter((key) => isCloudSyncableKey(key) && (!onlyKeys || onlyKeys.includes(key)));
  if (!waiting().length) return 'saved';
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  let token = await getValidSupabaseAccessToken();
  if (!supabaseUrl || !supabaseAnonKey || !token) {
    reportSyncError('Session expired. Please sign in again to sync.');
    return 'failed';
  }
  if (!isOpen() || isVaultLockedForUser(uid)) return 'failed';
  const vault = getActiveDek(uid);
  const table = `${supabaseUrl}/rest/v1/playground_kv`;
  let room = keepalive ? LAST_BYTES : 0;
  const mayGoOn = () => isOpen() && !isVaultLockedForUser(uid) && getActiveDek(uid)?.kid === vault?.kid;
  updateSyncStatus({ state: 'syncing', lastSyncedAt: getSyncStatus().lastSyncedAt });

  /** Returns the row's new version, or undefined when another device was quicker. */
  const save = async (key: string, value: unknown): Promise<string | undefined> => {
    const version = versionOf(key);
    let sealed = value;
    try {
      if (isE2eeEnvelope(value)) throw new Error('Unexpected encrypted record');
      if (vault && PRIVATE_KEYS.has(key)) sealed = await encryptPayload(vault.dek, value, { aad: buildKeyAad(uid, key), kid: vault.kid });
    } catch (err) {
      console.warn('[Playground Sync] Encryption failed, push aborted:', err);
      throw new PushError('Encryption failed. Changes kept locally only.');
    }
    // Encrypting takes a moment. Stop if the account, vault or lock changed meanwhile.
    if (!mayGoOn()) throw new PushError();

    // The server writes its own time. It is the version that the next save has to name.
    const row = { value: sealed, updated_at: new Date().toISOString() };
    const body = jsonForDatabase(version ? row : { user_id: uid, key, ...row });
    const size = new Blob([body]).size;
    const isLast = size <= room;
    if (isLast) room -= size;
    const over = version && canCompareVersions() ? `&updated_at=eq.${encodeURIComponent(version)}` : '';
    const send = (bearer: string) => fetch(version
      ? `${table}?user_id=eq.${encodeURIComponent(uid)}&key=eq.${encodeURIComponent(key)}${over}&select=key,updated_at`
      : `${table}?on_conflict=user_id,key&select=key,updated_at`, {
      method: version ? 'PATCH' : 'POST',
      keepalive: isLast,
      headers: {
        'Content-Type': 'application/json',
        Prefer: `${version ? '' : 'resolution=ignore-duplicates,'}return=representation`,
        apikey: supabaseAnonKey,
        Authorization: `Bearer ${bearer}`
      },
      body
    });
    const bearer = token!;
    const answer = await sendAgainIfExpired(uid, bearer, send, mayGoOn);
    if (!answer) throw new PushError(getActiveUserScopeId() === uid && isVaultLockedForUser(uid) ? VAULT_LOCKED : '');
    if (answer.token !== bearer) token = answer.token;
    const response = answer.res;
    if (!response.ok) {
      await throwUnlessStopped(uid, response);
      return undefined;
    }
    const [saved] = await response.json() as { updated_at?: string }[];
    if (getActiveUserScopeId() !== uid) throw new PushError();
    if (!saved) forgetVersion(key, version);
    return saved?.updated_at;
  };

  const done = async (key: string, stamp: number | undefined) => {
    if (stamp === undefined) return;
    markUploaded(uid, { [key]: stamp });
    await finishMoving(uid, [key]);
  };

  /** Returns false when another device was quicker. */
  const saveValue = async (key: string): Promise<boolean> => {
    const [value, stamp] = [getAccountValue(uid, key), getUnsent(uid)[key]];
    if (value !== undefined && value !== null) {
      const version = await save(key, value);
      if (!version) return false;
      if (!isNewVersion(key, version)) return true;
      takeVersion(key, version);
      tellServerRows(uid, [{ key, value, version }]);
    }
    await done(key, stamp);
    return true;
  };

  /** A list and its bin. The one that nobody changed goes along when the server has an older one. */
  const saveLists = async (key: ListKey): Promise<boolean> => {
    const mine = readLists(uid, key);
    const stamps = getUnsent(uid);
    const made = { key, names: noteMade(key, mine) };
    tellMade(uid, made);
    const savePart = async (part: keyof ListState, list = mine[part]): Promise<boolean> => {
      const name = part === 'bin' ? BIN_OF[key] : key;
      const stamp = list === mine[part] ? stamps[name] : undefined;
      if (list && !sameJson(list, serverLists(key)?.[part])) {
        markSent(key);
        const version = await save(name, list);
        if (!version) {
          markRefused(key);
          tellMade(uid, { ...made, isRefused: true });
          return false;
        }
        // Another tab may have said something newer about the server by now.
        if (!isNewVersion(name, version)) return true;
        takeVersion(name, version);
        setServerLists(key, { ...serverLists(key), [part]: list }, readLists(uid, key));
        tellServerRows(uid, [{ key: name, value: list, version }]);
      }
      await done(name, stamp);
      return true;
    };
    // Something that moves is in both for a moment, never in neither. So what was put back stays in
    // the bin until the list has it, and what was deleted is in the bin before it leaves the list.
    const there = serverLists(key);
    const saveWithMoving = async (part: keyof ListState, other: keyof ListState): Promise<boolean> => {
      const elsewhere = new Set(mine[other]?.map(({ id }) => id));
      const moving = there?.[part]?.filter(({ id }) => elsewhere.has(id)) ?? [];
      const list = [...mine[part] ?? [], ...moving];
      if (!moving.length) return savePart(part);
      return sameItems(list, there?.[part] ?? []) || savePart(part, list);
    };
    // A page that is closing has no time for one after the other, and any of them may not get there.
    const first = await Promise.all([saveWithMoving('bin', 'items'), !keepalive || saveWithMoving('items', 'bin')]);
    return first.every(Boolean) && await savePart('items') && await savePart('bin');
  };

  // The other tabs hear of a change before the server does.
  sendNow();
  const keys = waiting();
  const lists = LIST_KEYS.filter((key) => keys.includes(key) || keys.includes(BIN_OF[key]));
  const inLists = new Set<string>(LIST_KEYS.flatMap((key) => [key, BIN_OF[key]]));
  const results = await Promise.allSettled([...lists.map(saveLists), ...keys.filter((key) => !inLists.has(key)).map(saveValue)]);

  const failed = results.find((result) => result.status === 'rejected');
  if (failed) {
    const isOurs = failed.reason instanceof PushError;
    if (!isOurs) console.warn('[Playground Sync] Cloud push network error:', failed.reason);
    const message = isOurs ? (failed.reason as PushError).message : 'Offline. Changes queued locally.';
    if (message) reportSyncError(message);
    return 'failed';
  }
  if (results.some((result) => result.status === 'fulfilled' && !result.value)) return 'refused';
  updateSyncStatus({ state: 'synced', lastSyncedAt: Date.now() });
  return 'saved';
}
