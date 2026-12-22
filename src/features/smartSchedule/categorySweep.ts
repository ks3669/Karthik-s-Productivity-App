import type { ReminderCategory, ReminderItem } from '../../domain/reminders/types';
import type { AiFallbackResult } from './aiFallback';
import type { LocalSchedulePrediction } from './types';

export const MAX_GEMINI_SWEEP_ITEMS = 5;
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

/**
 * Strictly capped, opt-in Gemini fallback for reminders the local V2 model was
 * unsure about. Reuses the cached, rate-limited `/api/smart-schedule` endpoint.
 */
export async function runControlledGeminiSweep(
  unsureReminders: ReminderItem[],
  askAi: (title: string, signal?: AbortSignal) => Promise<AiFallbackResult>,
  options: { maxItems?: number; signal?: AbortSignal } = {}
): Promise<{
  applied: Array<{ id: string; category: ReminderCategory }>;
  failedCount: number;
  remainingCount: number;
  authRequired: boolean;
}> {
  const cap = Math.max(1, Math.min(options.maxItems ?? MAX_GEMINI_SWEEP_ITEMS, MAX_GEMINI_SWEEP_ITEMS));
  const batch = unsureReminders.slice(0, cap);
  const remainingCount = Math.max(0, unsureReminders.length - batch.length);

  const applied: Array<{ id: string; category: ReminderCategory }> = [];
  let failedCount = 0;

  for (const rem of batch) {
    if (options.signal?.aborted) break;
    try {
      const res = await askAi(rem.title.trim(), options.signal);
      if (res.status === 'auth-required') {
        return {
          applied,
          failedCount,
          remainingCount: Math.max(0, unsureReminders.length - applied.length - failedCount),
          authRequired: true
        };
      }
      if (res.status === 'ok' && res.suggestion.category) {
        applied.push({ id: rem.id, category: res.suggestion.category });
      } else {
        failedCount += 1;
      }
    } catch {
      failedCount += 1;
    }
  }

  return { applied, failedCount, remainingCount, authRequired: false };
}
