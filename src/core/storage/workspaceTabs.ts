import { getAccountValue, isAccountLoaded, VAULT_KEYS } from './accountStore';
import { isVaultLockedForUser } from '../crypto/e2eeSession';
import { getActiveUserScopeId } from './scope';

/**
 * Keeps open tabs of the same account in step. Account data is no longer in shared browser
 * storage, so a tab hands its changes to the others directly. Nothing is written to disk.
 */
export interface TabRow { key: string; value: unknown }

const CHANNEL = 'playground-workspace-v1';
const SEND_AFTER_MS = 50;
const changed = new Set<string>();
let timer: number | null = null;
let channel: BroadcastChannel | null = null;

export function connectTabs(onRows: (uid: string, rows: TabRow[]) => void): void {
  if (channel || typeof BroadcastChannel === 'undefined') return;
  channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = ({ data }: MessageEvent<{ uid?: string; rows?: TabRow[] }>) => {
    const uid = getActiveUserScopeId();
    if (!uid || data?.uid !== uid || !Array.isArray(data.rows) || !isAccountLoaded()) return;
    const locked = isVaultLockedForUser(uid);
    onRows(uid, data.rows.filter(({ key }) => !locked || !VAULT_KEYS.has(key)));
  };
}

export function tellOtherTabs(base: string): void {
  if (!channel) return;
  changed.add(base);
  timer ??= window.setTimeout(sendNow, SEND_AFTER_MS);
}

/** Also called when the tab is hidden, so the next tab is up to date before anyone types in it. */
export function sendNow(): void {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  const uid = getActiveUserScopeId();
  const rows = uid ? [...changed].map((key) => ({ key, value: getAccountValue(uid, key) })) : [];
  changed.clear();
  const present = rows.filter(({ value }) => value !== undefined);
  if (uid && present.length) channel?.postMessage({ uid, rows: present });
}
