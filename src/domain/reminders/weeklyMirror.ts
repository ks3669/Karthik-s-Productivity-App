import { AVOIDANCE_POSTPONE_THRESHOLD } from './avoidance';
import type { ReminderItem } from './types';

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

export interface WeeklyMirrorStats {
  completedFirstTry: number;
  completedAfterMoving: number;
  stuckActiveCount: number;
  dangerWindowLabel: string | null;
  mostMoved: ReminderItem | null;
  hasAnyData: boolean;
}

function hourToWindowLabel(hour: number): string {
  if (hour < 12) return 'mornings (before noon)';
  if (hour < 17) return 'afternoons (12–5 PM)';
  if (hour < 21) return 'evenings (5–9 PM)';
  return 'late nights (after 9 PM)';
}

/**
 * Pure, honest weekly reflection computed strictly on-device from existing reminder data.
 * Never fabricates stats when history is sparse.
 */
export function buildWeeklyMirror(
  reminders: readonly ReminderItem[],
  nowMs: number = Date.now()
): WeeklyMirrorStats {
  const cutoff = nowMs - SEVEN_DAYS_MS;
  let completedFirstTry = 0;
  let completedAfterMoving = 0;
  let stuckActiveCount = 0;
  let mostMoved: ReminderItem | null = null;
  const windowCounts = new Map<string, number>();
  let totalWindowSamples = 0;

  for (const rem of reminders) {
    const moves = Math.max(0, Math.floor(rem.postponeCount ?? 0));
    if (rem.lastPostponedAt && Number.isFinite(rem.lastPostponedAt)) {
      const label = hourToWindowLabel(new Date(rem.lastPostponedAt).getHours());
      windowCounts.set(label, (windowCounts.get(label) ?? 0) + 1);
      totalWindowSamples += 1;
    }

    if (rem.completed) {
      const doneAt = rem.completedAt ?? rem.updatedAt ?? 0;
      if (doneAt >= cutoff) {
        // A turn that left its rhythm to be moved has no count of its own (`moveOpenTurn`).
        if (moves === 0 && !rem.lastPostponedAt) completedFirstTry += 1;
        else completedAfterMoving += 1;
      }
      continue;
    }

    if (moves >= AVOIDANCE_POSTPONE_THRESHOLD) {
      stuckActiveCount += 1;
      if (!mostMoved || moves > Math.max(0, Math.floor(mostMoved.postponeCount ?? 0))) {
        mostMoved = rem;
      }
    }
  }

  const dangerWindowLabel = mostCommonWindow(windowCounts, totalWindowSamples);
  const hasAnyData =
    completedFirstTry > 0 || completedAfterMoving > 0 || stuckActiveCount > 0 || dangerWindowLabel !== null;

  return {
    completedFirstTry,
    completedAfterMoving,
    stuckActiveCount,
    dangerWindowLabel,
    mostMoved,
    hasAnyData
  };
}

function mostCommonWindow(windowCounts: Map<string, number>, totalWindowSamples: number): string | null {
  let dangerWindowLabel: string | null = null;
  if (totalWindowSamples >= 2) {
    let topCount = 0;
    for (const [label, count] of windowCounts) {
      if (count > topCount) {
        topCount = count;
        dangerWindowLabel = label;
      }
    }
  }
  return dangerWindowLabel;
}
