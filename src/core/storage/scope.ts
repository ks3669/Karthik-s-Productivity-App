import { clearMemory, readMemory } from './accountMemory';
import { isCloudSyncConfigured } from './cloudSyncAdapter';
import { STORAGE_KEYS, type ListKey } from './keys';

const ACTIVE_USER_HINT_KEY = 'karthik_playground_active_uid_v1';

const SCOPED_DATA_KEYS = new Set<string>([
  STORAGE_KEYS.POMODORO_STATE,
  STORAGE_KEYS.POMODORO_HISTORY,
  STORAGE_KEYS.REMINDERS,
  STORAGE_KEYS.REMINDERS_TRASH,
  STORAGE_KEYS.ALERTS_ENABLED,
  STORAGE_KEYS.NOTIFIED_KEYS,
  STORAGE_KEYS.SNOOZED_ALERTS,
  STORAGE_KEYS.NOTES,
  STORAGE_KEYS.NOTES_TRASH,
  STORAGE_KEYS.NOTES_SEED_VERSION,
  STORAGE_KEYS.BRIEFING_CACHE,
  STORAGE_KEYS.AVATAR,
  STORAGE_KEYS.ACCOUNT_SETTINGS,
  STORAGE_KEYS.EMAIL_REVIEW,
  STORAGE_KEYS.SHARED_SEARCH_CACHE,
  STORAGE_KEYS.FINANCE
]);

const CLOUD_EXCLUDED_KEYS = new Set<string>([
  STORAGE_KEYS.BRIEFING_CACHE,
  STORAGE_KEYS.NOTES_SEED_VERSION,
  STORAGE_KEYS.SHARED_SEARCH_CACHE,
  STORAGE_KEYS.FINANCE
]);

let activeUserId: string | null = (() => {
  try {
    return window.localStorage.getItem(ACTIVE_USER_HINT_KEY) || null;
  } catch {
    return null;
  }
})();

const leaveListeners = new Set<(left: string | null) => void>();

/** Runs whenever the account in this tab changes, before anything reads the new one. */
export function onAccountLeft(listener: (left: string | null) => void): void {
  leaveListeners.add(listener);
}

export function getActiveUserScopeId(): string | null {
  return activeUserId;
}

export function setActiveUserScopeId(userId: string | null): void {
  const next = userId || null;
  if (activeUserId === next) return;
  const left = activeUserId;
  activeUserId = next;
  clearMemory();
  leaveListeners.forEach((listener) => listener(left));
  try {
    if (next) {
      window.localStorage.setItem(ACTIVE_USER_HINT_KEY, next);
    } else {
      window.localStorage.removeItem(ACTIVE_USER_HINT_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
  if (typeof window !== 'undefined') announceWorkspace(next);
}

/** Tells open pages to read their data again. */
export function announceWorkspace(userId: string | null): void {
  window.dispatchEvent(new CustomEvent('playground:storage-scope-changed', { detail: { userId } }));
}

export const listEvent = (key: ListKey) =>
  key === STORAGE_KEYS.NOTES ? 'playground:notes-updated' : 'playground:reminders-updated';

/** Tells open pages that something outside them changed one list. Lighter than the above. */
export function announceList(key: ListKey): void {
  window.dispatchEvent(new CustomEvent(listEvent(key), { detail: { external: true } }));
}

export function getScopedStorageKey(baseKey: string, userIdOverride?: string | null): string {
  const uid = userIdOverride !== undefined ? userIdOverride : activeUserId;
  if (!uid || !SCOPED_DATA_KEYS.has(baseKey)) {
    return baseKey;
  }
  return `u_${uid}::${baseKey}`;
}

/**
 * The account whose copy of this key lives in memory, or null when the key belongs to
 * this browser: guest work, device settings, and accounts that exist only on this device.
 */
export function getPrivateAccountId(baseKey: string): string | null {
  return activeUserId && SCOPED_DATA_KEYS.has(baseKey) && isCloudSyncConfigured() ? activeUserId : null;
}

/** Reads a value immediately, for a component's first render. */
export function getLocalStorageJson<T>(baseKey: string, fallback: T): T {
  try {
    const uid = getPrivateAccountId(baseKey);
    const raw = uid ? readMemory(uid, baseKey) ?? null : window.localStorage.getItem(getScopedStorageKey(baseKey));
    return raw !== null ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function listAccountBaseKeys(): string[] {
  return Array.from(SCOPED_DATA_KEYS);
}

/**
 * Keys mirrored to remote cloud storage. Purely derived/local keys like
 * `BRIEFING_CACHE` and `NOTES_SEED_VERSION` stay local per device so booting on
 * another browser never pushes stale workspace data.
 */
export function listCloudSyncBaseKeys(): string[] {
  return Array.from(SCOPED_DATA_KEYS).filter((k) => !CLOUD_EXCLUDED_KEYS.has(k));
}
