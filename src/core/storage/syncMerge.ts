import { STORAGE_KEYS } from './keys';

export interface SyncIdItem {
  id: string;
  createdAt?: number;
  updatedAt?: number;
  deletedAt?: number;
  purged?: boolean;
  purgedAt?: number;
}

/** What is left of something that was deleted for good. It stays this long, and only the newest so many of them. */
export const MARKER_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
export const MARKER_MAX_COUNT = 100;

function isIdItem(val: unknown): val is SyncIdItem {
  return Boolean(val && typeof val === 'object' && typeof (val as SyncIdItem).id === 'string');
}

/**
 * What was saved as a list, or undefined when nothing usable was saved. An entry with a damaged id
 * stays, because it can still have somebody's words. An empty one is left out.
 */
export function toList<Item extends SyncIdItem>(value: unknown): Item[] | undefined {
  return Array.isArray(value) ? value.filter((item) => item && typeof item === 'object') : undefined;
}

/** The database reorders object keys, so comparing text would report changes that did not happen. */
export function sameJson(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' || Array.isArray(a) !== Array.isArray(b)) return false;
  // JSON drops undefined values, so ignore them here too.
  const keys = (value: object) => Object.keys(value).filter((key) => (value as Record<string, unknown>)[key] !== undefined);
  const left = keys(a);
  return left.length === keys(b).length && left.every((key) =>
    Object.prototype.hasOwnProperty.call(b, key) &&
    sameJson((a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]));
}

export function itemTimestamp(item: SyncIdItem): number {
  return Math.max(
    typeof item.purgedAt === 'number' ? item.purgedAt : 0,
    typeof item.deletedAt === 'number' ? item.deletedAt : 0,
    typeof item.updatedAt === 'number' ? item.updatedAt : 0,
    typeof item.createdAt === 'number' ? item.createdAt : 0
  );
}

export function isVisibleTrashItem<T extends { purged?: boolean }>(item: T): boolean {
  return !item?.purged;
}

/**
 * Reconciles active items against trash tombstones (`purged: true`) using last-write-wins:
 * - A tombstone with `purgedAt >= activeTimestamp` suppresses that active item.
 * - A restore with `activeTimestamp > purgedAt` beats an older tombstone.
 */
export function filterActiveByTombstones<T extends SyncIdItem>(
  activeVal: unknown,
  trashVal: unknown
): T[] {
  const activeArr = Array.isArray(activeVal) ? (activeVal.filter(isIdItem) as T[]) : [];
  const trashArr = Array.isArray(trashVal) ? trashVal.filter(isIdItem) : [];
  if (trashArr.length === 0) return activeArr;

  const purgedMap = new Map<string, number>();
  for (const t of trashArr) {
    if (t.purged) {
      const ts = typeof t.purgedAt === 'number' ? t.purgedAt : itemTimestamp(t);
      const prev = purgedMap.get(t.id) ?? 0;
      if (ts > prev) purgedMap.set(t.id, ts);
    }
  }
  if (purgedMap.size === 0) return activeArr;

  return activeArr.filter((item) => {
    const purgedAt = purgedMap.get(item.id);
    if (purgedAt === undefined) return true;
    const activeTs = Math.max(
      typeof item.updatedAt === 'number' ? item.updatedAt : 0,
      typeof item.createdAt === 'number' ? item.createdAt : 0
    );
    return activeTs > purgedAt;
  });
}

/**
 * Merges two entity arrays by `id` when both devices edited offline concurrently,
 * keeping whichever version has the newer timestamp and excluding trashed/purged IDs.
 */
export function mergeArraysById<T extends SyncIdItem>(
  localVal: unknown,
  remoteVal: unknown,
  excludeIds?: Set<string>
): T[] {
  const localArr = Array.isArray(localVal) ? localVal.filter(isIdItem) : [];
  const remoteArr = Array.isArray(remoteVal) ? remoteVal.filter(isIdItem) : [];

  const mergedMap = new Map<string, SyncIdItem>();
  const orderedIds: string[] = [];

  for (const item of localArr) {
    if (excludeIds?.has(item.id)) continue;
    mergedMap.set(item.id, item);
    orderedIds.push(item.id);
  }

  for (const item of remoteArr) {
    if (excludeIds?.has(item.id)) continue;
    const existing = mergedMap.get(item.id);
    if (!existing) {
      mergedMap.set(item.id, item);
      orderedIds.push(item.id);
    } else if (itemTimestamp(item) > itemTimestamp(existing)) {
      mergedMap.set(item.id, item);
    }
  }

  return orderedIds.map((id) => mergedMap.get(id)! as T);
}

/**
 * Merges conflicting local-dirty and remote values for a single storage key
 * without requiring extra database tables or queries.
 */
export function mergeConflictValue(
  baseKey: string,
  localVal: unknown,
  remoteVal: unknown,
  trashedIds?: Set<string>
): unknown {
  if (
    baseKey === STORAGE_KEYS.REMINDERS ||
    baseKey === STORAGE_KEYS.NOTES
  ) {
    return mergeArraysById(localVal, remoteVal, trashedIds);
  }

  if (
    baseKey === STORAGE_KEYS.REMINDERS_TRASH ||
    baseKey === STORAGE_KEYS.NOTES_TRASH
  ) {
    return mergeArraysById(localVal, remoteVal);
  }

  if (
    baseKey === STORAGE_KEYS.POMODORO_HISTORY &&
    localVal &&
    typeof localVal === 'object' &&
    remoteVal &&
    typeof remoteVal === 'object'
  ) {
    const localMap = localVal as Record<string, { minutes?: number; sessions?: number }>;
    const remoteMap = remoteVal as Record<string, { minutes?: number; sessions?: number }>;
    const out: Record<string, { minutes: number; sessions: number }> = {};
    const keys = new Set([...Object.keys(remoteMap), ...Object.keys(localMap)]);
    for (const dayKey of keys) {
      const l = localMap[dayKey];
      const r = remoteMap[dayKey];
      out[dayKey] = {
        minutes: Math.max(Number(l?.minutes) || 0, Number(r?.minutes) || 0),
        sessions: Math.max(Number(l?.sessions) || 0, Number(r?.sessions) || 0)
      };
    }
    return out;
  }

  if (
    (baseKey === STORAGE_KEYS.ACCOUNT_SETTINGS || baseKey === STORAGE_KEYS.EMAIL_REVIEW) &&
    localVal &&
    typeof localVal === 'object' &&
    remoteVal &&
    typeof remoteVal === 'object'
  ) {
    const lTs = Number((localVal as { updatedAt?: unknown }).updatedAt) || 0;
    const rTs = Number((remoteVal as { updatedAt?: unknown }).updatedAt) || 0;
    return rTs > lTs ? remoteVal : localVal;
  }

  return localVal !== undefined ? localVal : remoteVal;
}
