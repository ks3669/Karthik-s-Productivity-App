import type { ReminderCategory, ReminderItem } from '../../domain/reminders/types';
import type { LocalSchedulePrediction } from './types';

const MIN_SWEEP_TITLE_LEN = 3;
const SWEEP_KEY_PREFIX = 'karthik_pg_cat_sweep_v2::';

export function getSweepStorageKey(scopeId: string): string {
  return `${SWEEP_KEY_PREFIX}${scopeId || 'guest'}`;
}

export function hasCompletedCategorySweep(scopeId: string): boolean {
  if (typeof window === 'undefined') return true;
  try {
    return window.localStorage.getItem(getSweepStorageKey(scopeId)) === '1';
  } catch {
    return true;
  }
}

export function markCategorySweepCompleted(scopeId: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(getSweepStorageKey(scopeId), '1');
  } catch {
    // Ignore storage errors (private mode / quota).
  }
}

export function findUncategorizedForSweep(reminders: ReminderItem[]): ReminderItem[] {
  return reminders.filter(
    (rem) => !rem.category && rem.title.trim().length >= MIN_SWEEP_TITLE_LEN
  );
}

/**
 * Runs the one-time local BGE-small-v2 categorization sweep sequentially so it
 * never spikes CPU or RAM. Returns confident assignments and low-confidence IDs.
 */
export async function runLocalCategorySweep(
  candidates: ReminderItem[],
  predict: (title: string) => Promise<LocalSchedulePrediction>,
  shouldAbort?: () => boolean
): Promise<{
  applied: Array<{ id: string; category: ReminderCategory }>;
  unsureIds: string[];
  errorCount: number;
  failedAll: boolean;
  aborted: boolean;
}> {
  const applied: Array<{ id: string; category: ReminderCategory }> = [];
  const unsureIds: string[] = [];
  let errorCount = 0;

  for (const rem of candidates) {
    if (shouldAbort?.()) {
      return { applied, unsureIds, errorCount, failedAll: false, aborted: true };
    }
    try {
      const pred = await predict(rem.title.trim());
      if (shouldAbort?.()) {
        return { applied, unsureIds, errorCount, failedAll: false, aborted: true };
      }
      if (pred.category.confident && pred.category.label) {
        applied.push({ id: rem.id, category: pred.category.label });
      } else {
        unsureIds.push(rem.id);
      }
    } catch {
      errorCount += 1;
      unsureIds.push(rem.id);
    }
  }

  return {
    applied,
    unsureIds,
    errorCount,
    failedAll: candidates.length > 0 && errorCount === candidates.length,
    aborted: false
  };
}
