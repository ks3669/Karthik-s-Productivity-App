import { useEffect, useRef, useState } from 'react';
import type { ReminderCategory, ReminderItem } from '../../../domain/reminders/types';

type Sorted = Array<{ id: string; category: ReminderCategory }>;

/**
 * What the page needs of the model on this device. Only the page itself may know that part of the
 * app, so it hands these in. They must stay the same from one drawing of the page to the next.
 */
export interface CategoryModel {
  isOn: () => boolean;
  /** Tells how the model is doing, at once and each time it changes. Gives back the way to stop. */
  watch: (listener: (state: { status: string }) => void) => () => void;
  hasSorted: (scopeId: string) => boolean;
  markSorted: (scopeId: string) => void;
  findUnsorted: (reminders: ReminderItem[]) => ReminderItem[];
  sort: (
    candidates: ReminderItem[],
    shouldStop: () => boolean
  ) => Promise<{ applied: Sorted; unsureIds: string[]; failedAll: boolean; aborted: boolean }>;
  /** Learns again from what was chosen or refused on another device. */
  learnFrom: (reminders: ReminderItem[], scopeId: string) => Promise<unknown>;
}

/**
 * What the model on this device does with the saved reminders by itself: it sorts the ones
 * without a category once, and it learns from the categories a person chose or refused.
 */
export function useCategorySweep(
  model: CategoryModel,
  reminders: ReminderItem[],
  scopeId: string,
  applyCategoriesBatch: (updates: Sorted) => void
) {
  const [notice, setNotice] = useState<{ appliedCount: number; unsureIds: string[] } | null>(null);
  /** Goes up each time the model becomes ready, so that what waits for it runs again. */
  const [modelReadyTick, setModelReadyTick] = useState(0);
  const sweepingScopeRef = useRef<string | null>(null);
  const remindersRef = useRef(reminders);
  useEffect(() => {
    remindersRef.current = reminders;
  }, [reminders]);

  useEffect(
    () =>
      model.watch((state) => {
        if (state.status === 'ready') setModelReadyTick((n) => n + 1);
      }),
    [model]
  );

  // What was said about one account is not for the next one.
  useEffect(() => setNotice(null), [scopeId]);

  useEffect(() => {
    if (!model.isOn() || model.hasSorted(scopeId) || sweepingScopeRef.current === scopeId) return;
    const candidates = model.findUnsorted(remindersRef.current);
    if (candidates.length === 0) {
      model.markSorted(scopeId);
      return;
    }

    let cancelled = false;
    sweepingScopeRef.current = scopeId;
    const timerId = window.setTimeout(() => {
      void model
        .sort(candidates, () => cancelled)
        .then((res) => {
          if (res.aborted || cancelled || res.failedAll) return;
          model.markSorted(scopeId);
          if (res.applied.length > 0) {
            applyCategoriesBatch(res.applied);
          }
          if (res.applied.length > 0 || res.unsureIds.length > 0) {
            setNotice({ appliedCount: res.applied.length, unsureIds: res.unsureIds });
          }
        })
        .finally(() => {
          if (sweepingScopeRef.current === scopeId) {
            sweepingScopeRef.current = null;
          }
        });
    }, 600);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
    };
  }, [model, scopeId, modelReadyTick, applyCategoriesBatch]);

  useEffect(() => {
    if (!model.isOn() || !scopeId || reminders.length === 0) return;
    const timerId = window.setTimeout(() => void model.learnFrom(remindersRef.current, scopeId), 1800);
    return () => window.clearTimeout(timerId);
  }, [model, scopeId, modelReadyTick, reminders.length]);

  return { sweepNotice: notice, dismissSweepNotice: () => setNotice(null), modelReadyTick };
}
