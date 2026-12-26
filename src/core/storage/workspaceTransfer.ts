import { checkAccountStillExists } from '../auth/accountDeletion';
import { refreshSupabaseSession } from '../auth/supabaseAuthAdapter';
import {
  getActiveDek, isVaultLockedForUser, markUserUnencrypted, registerServerKeyring
} from '../crypto/e2eeSession';
import {
  buildKeyAad, decryptPayload, encryptPayload, isE2eeEnvelope, isE2eeKeyring
} from '../crypto/e2eeVault';
import { loadAccountKey } from './accountKey';
import { jsonForDatabase } from './cloudSyncAdapter';
import { E2EE_KEYRING_KEY, PRIVATE_KEYS } from './keys';
import { getActiveUserScopeId, listCloudSyncBaseKeys } from './scope';
import { reportSyncError } from './syncStatus';
import type { TabRow } from './workspaceTabs';

export interface Download { decoded: TabRow[]; keyReady: boolean; newest: string | null }
interface Connection { supabaseUrl: string; supabaseAnonKey: string; token: string }
type ActiveKey = ReturnType<typeof getActiveDek>;
interface UploadRow { user_id: string; key: string; value: unknown; updated_at: string }
interface CloudRow { key?: string; value?: unknown; updated_at?: string }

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

/**
 * A failed session gets one retry. A device key requested in parallel may need the new token too.
 * Asking for a new session takes a moment. Nothing more is sent, or told, once somebody else has signed in.
 */
async function request(
  uid: string, operation: 'push' | 'pull', token: string, send: (bearer: string) => Promise<Response>,
  mayGoOn = () => true
) {
  let res = await send(token);
  if (res.status === 401) {
    const refreshed = await refreshSupabaseSession();
    if (getActiveUserScopeId() !== uid || !mayGoOn()) return null;
    if (refreshed) {
      token = refreshed;
      res = await send(token);
    }
  }
  if (res.ok) return { res, token };
  const body = await res.text().catch(() => '');
  console.warn(`[Playground Sync] Cloud ${operation} failed:`, res.status);
  if (operation === 'push' && res.status < 500 && res.status !== 401) void checkAccountStillExists(uid);
  reportSyncError(formatSupabaseHttpError('Cloud ' + operation, res.status, body));
  return null;
}

export async function encodeRows(userId: string, kv: Record<string, unknown>, activeDek: ActiveKey) {
  const rows: UploadRow[] = [];
  const updatedAt = new Date().toISOString();
  for (const [key, value] of Object.entries(kv)) {
    if (isE2eeEnvelope(value)) throw new Error('Unexpected encrypted record');
    rows.push({
      user_id: userId,
      key,
      value: PRIVATE_KEYS.has(key) && activeDek
        ? await encryptPayload(activeDek.dek, value, { aad: buildKeyAad(userId, key), kid: activeDek.kid })
        : value,
      updated_at: updatedAt
    });
  }
  return rows;
}

export async function uploadRows(
  uid: string, { supabaseUrl, supabaseAnonKey, token }: Connection, rows: UploadRow[], keepalive: boolean,
  mayGoOn: () => boolean
): Promise<boolean> {
  const url = `${supabaseUrl}/rest/v1/playground_kv?on_conflict=user_id,key`;
  const response = await request(uid, 'push', token, (bearer) => fetch(url, {
    method: 'POST',
    keepalive,
    headers: {
      'Content-Type': 'application/json',
      Prefer: 'resolution=merge-duplicates,return=minimal',
      apikey: supabaseAnonKey,
      Authorization: `Bearer ${bearer}`
    },
    body: jsonForDatabase(rows)
  }), mayGoOn);
  return response !== null;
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

async function decodeRows(uid: string, data: CloudRow[], active: ActiveKey): Promise<TabRow[]> {
  const decoded: TabRow[] = [];
  for (const { key, value } of data) {
    if (!key) continue;
    if (active && PRIVATE_KEYS.has(key)) {
      if (!isE2eeEnvelope(value) || value.kid !== active.kid) throw new Error('Invalid encrypted row');
      const plain = await decryptPayload(active.dek, value, { aad: buildKeyAad(uid, key) });
      decoded.push({ key, value: plain });
    } else {
      if (isE2eeEnvelope(value)) throw new Error('Unexpected encrypted record');
      decoded.push({ key, value });
    }
  }
  return decoded;
}

function newestUpdate(rows: CloudRow[]): string | null {
  return rows.reduce<string | null>((newest, { updated_at: at }) =>
    at && Number.isFinite(Date.parse(at)) && (!newest || Date.parse(at) > Date.parse(newest)) ? at : newest, null);
}

export async function downloadRows(
  uid: string, { supabaseUrl, supabaseAnonKey, token }: Connection, cursor: string | null,
  canRead: () => boolean
): Promise<Download | null> {
  const headers = (bearer: string) => ({ apikey: supabaseAnonKey, Authorization: `Bearer ${bearer}` });
  const keyRequest = loadAccountKey(uid, supabaseUrl, headers(token));
  const deltaFilter = cursor ? `&updated_at=gt.${encodeURIComponent(cursor)}` : '';
  // Keep server AI caches out of both full and incremental workspace downloads.
  const keys = [...listCloudSyncBaseKeys(), E2EE_KEYRING_KEY].map((key) => encodeURIComponent(key)).join(',');
  const url = `${supabaseUrl}/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(uid)}${deltaFilter}&key=in.(${keys})&select=key,value,updated_at`;
  const response = await request(uid, 'pull', token, (bearer) => fetch(url, { headers: headers(bearer) }));
  if (!response) return null;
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
  return { decoded, keyReady, newest: newestUpdate(rows) };
}
