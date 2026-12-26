import { checkAccountStillExists } from '../auth/accountDeletion';
import { refreshSupabaseSession } from '../auth/supabaseAuthAdapter';
import {
  getActiveDek, isVaultLockedForUser, markUserUnencrypted, registerServerKeyring
} from '../crypto/e2eeSession';
import {
  buildKeyAad, decryptPayload, isE2eeEnvelope, isE2eeKeyring
} from '../crypto/e2eeVault';
import { loadAccountKey } from './accountKey';
import { E2EE_KEYRING_KEY, PRIVATE_KEYS } from './keys';
import { getActiveUserScopeId, listCloudSyncBaseKeys } from './scope';
import { hasForgotten, knownVersions } from './serverCopy';
import { reportSyncError } from './syncStatus';
import type { ServerRow } from './workspaceTabs';

export interface Download { decoded: ServerRow[]; keyring?: CloudRow; keyReady: boolean; newest: string | null }
interface Connection { supabaseUrl: string; supabaseAnonKey: string; token: string }
type ActiveKey = ReturnType<typeof getActiveDek>;
interface CloudRow { key?: string; value?: unknown; updated_at?: string }

export function formatSupabaseHttpError(prefix: string, status: number, bodyText: string): string {
  try {
    const parsed = JSON.parse(bodyText) as { message?: string; hint?: string };
    const detail = parsed.message || parsed.hint;
    if (detail) return `${prefix} HTTP ${status}: ${detail}`;
  } catch {
    // Plain text fallback.
  }
  return `${prefix} HTTP ${status}`;
}

/**
 * A failed session gets one retry. A device key requested in parallel may need the new token too.
 * Asking for a new session takes a moment. Nothing more is sent, or told, once somebody else has signed in.
 */
export async function sendAgainIfExpired(
  uid: string, token: string, send: (bearer: string) => Promise<Response>, mayGoOn = () => true
): Promise<{ res: Response; token: string } | null> {
  const res = await send(token);
  if (res.status !== 401) return { res, token };
  const refreshed = await refreshSupabaseSession();
  if (getActiveUserScopeId() !== uid || !mayGoOn()) return null;
  return refreshed ? { res: await send(refreshed), token: refreshed } : { res, token };
}

/**
 * Undefined means locked. Null means no vault, which only a full download can establish.
 * Incremental responses often have no keyring, even on accounts with an unlocked vault.
 */
async function resolveVaultKey(
  uid: string, keyring: CloudRow | undefined, data: CloudRow[], full: boolean
): Promise<ActiveKey | undefined> {
  const active = getActiveDek(uid);
  if (keyring) {
    if (!isE2eeKeyring(keyring.value)) throw new Error('Invalid vault');
    const result = await registerServerKeyring(uid, keyring.value);
    if (result.unlocked && result.dek) return { kid: keyring.value.kid, dek: result.dek };
    return undefined;
  }
  if (isVaultLockedForUser(uid) || (!active && data.some((row) => isE2eeEnvelope(row.value)))) return undefined;
  if (full && active) {
    // An account deleted on another device looks like this too.
    void checkAccountStillExists(uid);
    throw new Error('Missing vault');
  }
  if (full) markUserUnencrypted(uid);
  return active;
}

async function decodeRows(uid: string, data: CloudRow[], active: ActiveKey): Promise<ServerRow[]> {
  const decoded: ServerRow[] = [];
  for (const { key, value, updated_at: version } of data) {
    if (!key) continue;
    if (active && PRIVATE_KEYS.has(key)) {
      if (!isE2eeEnvelope(value) || value.kid !== active.kid) throw new Error('Invalid encrypted row');
      const plain = await decryptPayload(active.dek, value, { aad: buildKeyAad(uid, key) });
      decoded.push({ key, value: plain, version });
    } else {
      if (isE2eeEnvelope(value)) throw new Error('Unexpected encrypted record');
      decoded.push({ key, value, version });
    }
  }
  return decoded;
}

function newestUpdate(rows: CloudRow[]): string | null {
  return rows.reduce<string | null>((newest, { updated_at: at }) =>
    at && Number.isFinite(Date.parse(at)) && (!newest || Date.parse(at) > Date.parse(newest)) ? at : newest, null);
}

/** Whether the server can leave out the rows that this tab knows. Until this page is loaded again. */
let leavesOutKnown = true;

/**
 * Every row of which this tab has another version, or none. What it uploaded itself does not come back.
 * Only use a delta after this session has verified the complete workspace.
 */
function newsFilter(cursor: string | null): string {
  const known = knownVersions();
  if (!cursor || !known.length) return '';
  if (leavesOutKnown) return `&updated_at=not.in.(${known.map((version) => encodeURIComponent(`"${version}"`)).join(',')})`;
  return hasForgotten() ? '' : `&updated_at=gt.${encodeURIComponent(cursor)}`;
}

export async function downloadRows(
  uid: string, { supabaseUrl, supabaseAnonKey, token }: Connection, cursor: string | null,
  canRead: () => boolean
): Promise<Download | null> {
  const headers = (bearer: string) => ({ apikey: supabaseAnonKey, Authorization: `Bearer ${bearer}` });
  const keyRequest = loadAccountKey(uid, supabaseUrl, headers(token));
  // Keep server AI caches out of both full and incremental workspace downloads.
  const keys = [...listCloudSyncBaseKeys(), E2EE_KEYRING_KEY].map((key) => encodeURIComponent(key)).join(',');
  const ask = (bearer: string) => fetch(
    `${supabaseUrl}/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(uid)}${newsFilter(cursor)}&key=in.(${keys})&select=key,value,updated_at`,
    { headers: headers(bearer) }
  );
  const response = await sendAgainIfExpired(uid, token, async (bearer) => {
    const res = await ask(bearer);
    if (res.status !== 400 || !leavesOutKnown || !newsFilter(cursor)) return res;
    // It asks for newer rows instead. That can miss one that was saved in the same moment as
    // another. The server does not take a save of that one, and then all rows come once.
    leavesOutKnown = false;
    console.warn('[Playground Sync] The server cannot leave out known rows. From now on, downloads ask for newer ones.');
    return ask(bearer);
  });
  if (!response) return null;
  if (!response.res.ok) {
    const body = await response.res.text().catch(() => '');
    console.warn('[Playground Sync] Cloud pull failed:', response.res.status);
    reportSyncError(formatSupabaseHttpError('Cloud pull', response.res.status, body));
    return null;
  }
  const rows: CloudRow[] = await response.res.json();
  if (!canRead()) return null;
  if (!Array.isArray(rows)) throw new Error('Invalid cloud response');
  const keyring = rows.find((row) => row.key === E2EE_KEYRING_KEY);
  const data = rows.filter((row) => row.key !== E2EE_KEYRING_KEY);
  const active = await resolveVaultKey(uid, keyring, data, !cursor);
  if (active === undefined) {
    reportSyncError('Vault locked. Enter your passphrase or recovery key.');
    return null;
  }
  const decoded = await decodeRows(uid, data, active);
  const keyReady = await keyRequest || (response.token !== token && await loadAccountKey(uid, supabaseUrl, headers(response.token)));
  return { decoded, keyring, keyReady, newest: newestUpdate(rows) };
}
