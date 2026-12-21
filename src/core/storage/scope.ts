import { STORAGE_KEYS } from './keys';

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
  STORAGE_KEYS.EMAIL_REVIEW
]);

const CLOUD_EXCLUDED_KEYS = new Set<string>([
  STORAGE_KEYS.BRIEFING_CACHE,
  STORAGE_KEYS.NOTES_SEED_VERSION
]);

let activeUserId: string | null = (() => {
  try {
    return window.localStorage.getItem(ACTIVE_USER_HINT_KEY) || null;
  } catch {
    return null;
  }
})();

export function getActiveUserScopeId(): string | null {
  return activeUserId;
}

export function setActiveUserScopeId(userId: string | null): void {
  const next = userId || null;
  if (activeUserId === next) return;
  activeUserId = next;
  try {
    if (next) {
      window.localStorage.setItem(ACTIVE_USER_HINT_KEY, next);
    } else {
      window.localStorage.removeItem(ACTIVE_USER_HINT_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('playground:storage-scope-changed', { detail: { userId: next } })
    );
  }
}

export function getScopedStorageKey(baseKey: string, userIdOverride?: string | null): string {
  const uid = userIdOverride !== undefined ? userIdOverride : activeUserId;
  if (!uid || !SCOPED_DATA_KEYS.has(baseKey)) {
    return baseKey;
  }
  return `u_${uid}::${baseKey}`;
}

export function getLocalStorageJson<T>(baseKey: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(getScopedStorageKey(baseKey));
    return raw !== null ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function listScopedDataBaseKeys(): string[] {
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
