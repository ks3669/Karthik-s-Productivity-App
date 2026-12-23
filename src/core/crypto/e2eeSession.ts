import { clearScopeDejaVuVectors } from '../storage/dejaVuCleanup';
import { buildKeyAad, decryptPayload, encryptPayload, isE2eeKeyring, type E2eeEnvelope, type E2eeKeyring } from './e2eeVault';
import { fromBase64, toBase64 } from './sealedBox';

export type E2eeStatus = 'unknown' | 'unencrypted' | 'locked' | 'unlocked';
export interface E2eeStateSnapshot {
  userId: string | null;
  status: E2eeStatus;
  kid: string | null;
}

let state: E2eeStateSnapshot = { userId: null, status: 'unknown', kid: null };
let ring: E2eeKeyring | null = null;
let key: CryptoKey | null = null;
// The vault key only encrypts asynchronously. A random key per unlock lets an edit be
// saved immediately, and travels with that edit wrapped by the vault key.
export interface VaultSeal { kid: string; key: Uint8Array; wrapped: E2eeEnvelope }
let seal: VaultSeal | null = null;
const sealAad = (uid: string) => buildKeyAad(uid, 'unsent-work');
const listeners = new Set<(state: E2eeStateSnapshot) => void>();
const lockingListeners = new Set<(uid: string) => void>();
const marker = 'playground:vault:';
const lockSignal = 'playground:lock';

function publish(userId: string | null, status: E2eeStatus, next: E2eeKeyring | null, dek: CryptoKey | null) {
  if (key && !dek && state.userId === userId) {
    window.dispatchEvent(new Event('playground:before-vault-lock'));
  }
  if (userId && state.userId === userId && status === 'locked' && state.status !== 'locked') {
    lockingListeners.forEach((listener) => listener(userId));
  }
  ring = next;
  key = dek;
  if (!dek) {
    seal?.key.fill(0);
    seal = null;
  }
  state = { userId, status, kid: ring?.kid ?? null };
  for (const listener of listeners) listener(state);
}

export function getE2eeState() { return state; }
export function subscribeE2eeState(listener: (next: E2eeStateSnapshot) => void) {
  listeners.add(listener);
  listener(state);
  return () => { listeners.delete(listener); };
}
/** Runs just before a vault locks, after open editors have saved and while its key still works. */
export function onVaultLocking(listener: (uid: string) => void) { lockingListeners.add(listener); }
export function getCachedKeyring(uid: string) { return state.userId === uid ? ring : null; }
export function getActiveDek(uid: string) {
  return state.userId === uid && key && ring ? { kid: ring.kid, dek: key } : null;
}
export function getVaultSeal(uid: string) { return getActiveDek(uid) ? seal : null; }
/** The key that saved an edit under this vault, or null while that vault is locked. */
export async function openVaultSeal(uid: string, kid: string, wrapped: E2eeEnvelope) {
  const active = getActiveDek(uid);
  if (active?.kid !== kid) return null;
  return fromBase64(await decryptPayload<string>(active.dek, wrapped, { aad: sealAad(uid) }));
}
export function isVaultLockedForUser(uid: string) {
  if (getActiveDek(uid)) return false;
  if (getCachedKeyring(uid)) return true;
  try { return !!window.localStorage.getItem(marker + uid); } catch { return false; }
}
export function vaultKnown(uid: string) {
  return state.userId === uid && state.status !== 'unknown';
}
export function markUserUnencrypted(uid: string) {
  if (isVaultLockedForUser(uid) || getCachedKeyring(uid)) throw new Error('Missing cloud vault');
  publish(uid, 'unencrypted', null, null);
}
export async function storeUnlockedDek(uid: string, next: E2eeKeyring, dek: CryptoKey) {
  const fresh = crypto.getRandomValues(new Uint8Array(32));
  const wrapped = await encryptPayload(dek, toBase64(fresh), { aad: sealAad(uid), kid: next.kid });
  // Only the wrapped keyring persists. Never save an unlocked CryptoKey to IndexedDB.
  localStorage.setItem(marker + uid, JSON.stringify(next));
  seal = { kid: next.kid, key: fresh, wrapped };
  publish(uid, 'unlocked', next, dek);
}
export async function registerServerKeyring(uid: string, next: E2eeKeyring) {
  const active = getActiveDek(uid);
  const dek = active?.kid === next.kid ? active.dek : null;
  localStorage.setItem(marker + uid, JSON.stringify(next));
  publish(uid, dek ? 'unlocked' : 'locked', next, dek);
  return { unlocked: !!dek, dek };
}
export async function lockVaultForUser(uid: string) {
  const current = getCachedKeyring(uid);
  if (!current) return;
  publish(uid, 'locked', current, null);
  localStorage.setItem(lockSignal, JSON.stringify({ uid, nonce: crypto.randomUUID() }));
  await clearScopeDejaVuVectors(uid);
}
export async function clearE2eeSession(uid?: string | null) {
  if (!uid || state.userId === uid) publish(null, 'unknown', null, null);
}

if (typeof window !== 'undefined') {
  window.addEventListener('storage', event => {
    const uid = state.userId;
    if (!uid || !event.newValue) return;
    if (event.key !== lockSignal && event.key !== marker + uid) return;
    let next: unknown;
    try { next = JSON.parse(event.newValue); } catch { return; }
    if (event.key === lockSignal && ring && (next as {uid?: string} | null)?.uid === uid) {
      publish(uid, 'locked', ring, null);
    } else if (event.key === marker + uid) {
      if (isE2eeKeyring(next) && next.kid !== state.kid) publish(uid, 'locked', next, null);
    }
  });
}
