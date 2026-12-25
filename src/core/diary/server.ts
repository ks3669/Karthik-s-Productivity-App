import { getValidSupabaseAccessToken, refreshSupabaseSession } from '../auth/supabaseAuthAdapter';
import { getE2eeState, getVaultSeal, openVaultSeal } from '../crypto/e2eeSession';
import type { E2eeEnvelope } from '../crypto/e2eeVault';
import { fromBase64, openBytes, sealBytes, toBase64 } from '../crypto/sealedBox';
import { getCloudSyncConfig } from '../storage/cloudSyncAdapter';
import { getActiveUserScopeId } from '../storage/scope';

/*
 * The only place where the diary leaves this device, and it only goes to the account's own database.
 */

/**
 * `none`: the database has no diary, or this account cannot have one. `closed` is the main switch for
 * everyone. `full`: no room is left, and notes come first.
 */
export type DiaryState = 'checking' | 'on' | 'off' | 'closed' | 'full' | 'none';
const STATES: readonly unknown[] = ['on', 'off', 'closed', 'full', 'none'];
/** Anything else is not an answer from our database. */
export const asDiaryState = (answer: unknown): DiaryState =>
  (STATES.includes(answer) ? answer as DiaryState : 'none');

/** One pack in the database: [visit, part, first line, last line, number of lines, sealed]. */
export type PackInfo = [visit: string, part: number, first: number, last: number, events: number, sealed: boolean];
export type PackRow = [...PackInfo, body: string];

/** Sends a request as this person. When their sign-in has run out, it renews it and tries once more. */
async function post(uid: string, url: string, body: object, apikey: string, keepalive: boolean): Promise<Response> {
  let token = await getValidSupabaseAccessToken();
  for (let tries = 0; token && uid === getActiveUserScopeId(); tries++) {
    const res = await fetch(url, {
      method: 'POST', cache: 'no-store', signal: AbortSignal.timeout(30_000), keepalive,
      headers: { apikey, Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    });
    if (res.status !== 401 || tries) return res;
    token = await refreshSupabaseSession();
  }
  throw new Error('Not signed in');
}

/** Calls one of the action_diary functions in the database as this person. */
export async function askDiary<T>(uid: string, name: string, body: object = {}, keepalive = false): Promise<T> {
  const { supabaseUrl, supabaseAnonKey } = getCloudSyncConfig();
  if (!supabaseUrl || !supabaseAnonKey) throw new Error('Not configured');
  const res = await post(uid, `${supabaseUrl}/rest/v1/rpc/action_diary_${name}`, body, supabaseAnonKey, keepalive);
  if (res.status === 404) throw new NoDiary();
  // "vault": another device turned the vault on. This one finds out soon, and then it encrypts.
  if (res.status === 400 && !(await res.text()).includes('vault')) throw new Refused();
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

/** A database without the diary. The app then works as it did before. */
export class NoDiary extends Error {}
/** The database cannot use what it got, however often it is sent. */
export class Refused extends Error {}

const label = (uid: string) => `diary:${uid}`;
interface Sealed { kid: string; wrapped: E2eeEnvelope; box: string }

/** Whether packs of this account must be encrypted. Null until that is certain, or while it is locked. */
export function needsSeal(uid: string): boolean | null {
  const vault = getE2eeState();
  if (vault.userId !== uid) return null;
  if (vault.status === 'unencrypted') return false;
  return getVaultSeal(uid) ? true : null;
}

/** With a vault, a pack leaves this device encrypted. Null while the vault is locked. */
export function sealPack(uid: string, bytes: Uint8Array): { sealed: boolean; body: string } | null {
  const needed = needsSeal(uid);
  if (needed === null) return null;
  if (!needed) return { sealed: false, body: toBase64(bytes) };
  const { kid, wrapped, key } = getVaultSeal(uid)!;
  const content: Sealed = { kid, wrapped, box: toBase64(sealBytes(key, label(uid), bytes)) };
  return { sealed: true, body: toBase64(new TextEncoder().encode(JSON.stringify(content))) };
}

/** Null when the pack belongs to a vault that is locked or was replaced. */
export async function openPack(uid: string, sealed: boolean, body: string): Promise<Uint8Array | null> {
  const bytes = fromBase64(body);
  if (!sealed) return bytes;
  const { kid, wrapped, box } = JSON.parse(new TextDecoder().decode(bytes)) as Sealed;
  const key = await openVaultSeal(uid, kid, wrapped);
  return key && openBytes(key, label(uid), fromBase64(box));
}
