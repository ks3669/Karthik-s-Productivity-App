import { clearScopeDejaVuVectors } from '../storage/dejaVuCleanup';
import { isE2eeKeyring, type E2eeKeyring } from './e2eeVault';

export type E2eeStatus = 'unknown' | 'unencrypted' | 'locked' | 'unlocked';
export interface E2eeStateSnapshot {
  userId: string | null;
  status: E2eeStatus;
  kid: string | null;
}

let state: E2eeStateSnapshot = { userId: null, status: 'unknown', kid: null };
let ring: E2eeKeyring | null = null;
let key: CryptoKey | null = null;
const listeners = new Set<(state: E2eeStateSnapshot) => void>();
const marker = 'playground:vault:';
const lockSignal = 'playground:lock';

function publish(userId: string | null, status: E2eeStatus, next: E2eeKeyring | null, dek: CryptoKey | null) {
  if (key && !dek && state.userId === userId) {
    window.dispatchEvent(new Event('playground:before-vault-lock'));
  }
  ring = next;
  key = dek;
  state = { userId, status, kid: ring?.kid ?? null };
  for (const listener of listeners) listener(state);
}

export function getE2eeState() { return state; }
export function subscribeE2eeState(listener: (next: E2eeStateSnapshot) => void) {
  listeners.add(listener);
  listener(state);
  return () => { listeners.delete(listener); };
}
export function getCachedKeyring(uid: string) { return state.userId === uid ? ring : null; }
export function getActiveDek(uid: string) {
  return state.userId === uid && key && ring ? { kid: ring.kid, dek: key } : null;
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
  // Only the wrapped keyring persists. Never save an unlocked CryptoKey to IndexedDB.
  localStorage.setItem(marker + uid, JSON.stringify(next));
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
