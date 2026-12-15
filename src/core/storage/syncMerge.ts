import { STORAGE_KEYS } from './keys';

interface IdItem {
  id: string;
  createdAt?: number;
  updatedAt?: number;
  deletedAt?: number;
}

function isIdItem(val: unknown): val is IdItem {
  return Boolean(val && typeof val === 'object' && typeof (val as IdItem).id === 'string');
}

function itemTimestamp(item: IdItem): number {
  if (typeof item.deletedAt === 'number') return item.deletedAt;
  if (typeof item.updatedAt === 'number') return item.updatedAt;
  if (typeof item.createdAt === 'number') return item.createdAt;
  return 0;
}

/**
 * Merges two entity arrays by `id` when both devices edited offline concurrently,
 * keeping whichever version has the newer timestamp and excluding trashed IDs.
 */
export function mergeArraysById<T extends IdItem>(
  localVal: unknown,
  remoteVal: unknown,
  excludeIds?: Set<string>
): T[] {
  const localArr = Array.isArray(localVal) ? localVal.filter(isIdItem) : [];
  const remoteArr = Array.isArray(remoteVal) ? remoteVal.filter(isIdItem) : [];

  const mergedMap = new Map<string, IdItem>();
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

  return localVal !== undefined ? localVal : remoteVal;
}
