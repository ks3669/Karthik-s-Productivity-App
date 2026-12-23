import { useCallback, useEffect, useMemo, useState } from 'react';
import { localBridgeFetch } from '../../../core/bridge/localBridge';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import { getLocalStorageJson } from '../../../core/storage/scope';
import { isVisibleTrashItem } from '../../../core/storage/syncMerge';
import { useTrashActions } from '../../../core/storage/useTrashActions';
import { uid } from '../../../core/utils/uid';
import { DEFAULT_REMINDERS } from '../../../domain/reminders/defaultReminders';
import type {
  ReminderCategory,
  ReminderCategoryFeedback,
  ReminderItem,
  ReminderSchedule,
  ReminderTag,
  TrashedReminderItem
} from '../../../domain/reminders/types';
import {
  applyPostponeToReminder,
  isSchedulePostponed,
  resolveOverdueTargetDate,
  type OverdueTarget,
  type RescheduleSnapshotEntry
} from '../../../domain/reminders/overdue';
import { computeNextOccurrence, keepMonthDay } from '../../../domain/reminders/occurrence';
import { hasActiveSchedule } from '../../../domain/reminders/schedule';

const REMINDER_STORAGE_KEY = STORAGE_KEYS.REMINDERS;
const REMINDER_TRASH_KEY = STORAGE_KEYS.REMINDERS_TRASH;

export function useReminders() {
  const [reminders, setReminders] = useState<ReminderItem[]>(() => {
    const parsed = getLocalStorageJson<unknown>(REMINDER_STORAGE_KEY, null);
    if (Array.isArray(parsed)) return parsed as ReminderItem[];
    return DEFAULT_REMINDERS;
  });

  const [trashedReminders, setTrashedReminders] = useState<TrashedReminderItem[]>(() => {
    const parsed = getLocalStorageJson<unknown>(REMINDER_TRASH_KEY, []);
    return Array.isArray(parsed) ? (parsed as TrashedReminderItem[]) : [];
  });

  const restoreReminderMapper = useCallback(
    (trashed: TrashedReminderItem, restoredAt: number): ReminderItem => {
      const { deletedAt: _d, purged: _p, purgedAt: _pa, ...restored } = trashed;
      return { ...restored, updatedAt: restoredAt };
    },
    []
  );

  const {
    pendingTrashIds,
    trashNotice,
    dismissTrashNotice,
    restoreItem: restoreFromTrash,
    deleteItemPermanently: deletePermanently
  } = useTrashActions<ReminderItem, TrashedReminderItem>({
    activeKey: REMINDER_STORAGE_KEY,
    trashKey: REMINDER_TRASH_KEY,
    toActiveItem: restoreReminderMapper
  });

  useEffect(() => {
    let mounted = true;
    const reload = () => {
      localStore.get<ReminderItem[]>(REMINDER_STORAGE_KEY, DEFAULT_REMINDERS).then((loaded) => {
        if (mounted && Array.isArray(loaded)) {
          setReminders(loaded);
        }
      });
      localStore.get<TrashedReminderItem[]>(REMINDER_TRASH_KEY, []).then((loadedTrash) => {
        if (mounted && Array.isArray(loadedTrash)) {
          setTrashedReminders(loadedTrash);
        }
      });
    };

    localStore.get<ReminderItem[]>(REMINDER_STORAGE_KEY, DEFAULT_REMINDERS).then((loaded) => {
      if (mounted && Array.isArray(loaded)) {
        setReminders(loaded);
        void localBridgeFetch('/api/reminders', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reminders: loaded })
        });
      }
    });
    localStore.get<TrashedReminderItem[]>(REMINDER_TRASH_KEY, []).then((loadedTrash) => {
      if (mounted && Array.isArray(loadedTrash)) {
        setTrashedReminders(loadedTrash);
      }
    });

    const onExternalUpdate = (e: Event) => {
      const detail = (e as CustomEvent<{ external?: boolean }>).detail;
      if (detail?.external) {
        reload();
      }
    };
    window.addEventListener('playground:reminders-updated', onExternalUpdate);
    window.addEventListener('playground:storage-scope-changed', reload);

    return () => {
      mounted = false;
      window.removeEventListener('playground:reminders-updated', onExternalUpdate);
      window.removeEventListener('playground:storage-scope-changed', reload);
    };
  }, []);

  const persist = useCallback((updater: (prev: ReminderItem[]) => ReminderItem[]) => {
    setReminders((prev) => {
      const next = updater(prev);
      void localStore.set(REMINDER_STORAGE_KEY, next).then(() => {
        window.dispatchEvent(new CustomEvent('playground:reminders-updated'));
      });
      void localBridgeFetch('/api/reminders', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reminders: next })
      });
      return next;
    });
  }, []);

  const persistTrash = useCallback(
    (updater: (prev: TrashedReminderItem[]) => TrashedReminderItem[]) => {
      setTrashedReminders((prev) => {
        const next = updater(prev);
        void localStore.set(REMINDER_TRASH_KEY, next);
        return next;
      });
    },
    []
  );

  const addReminder = useCallback(
    (
      title: string,
      tag: ReminderTag,
      schedule?: ReminderSchedule | null,
      category?: ReminderCategory | null,
      sourceNote?: { noteId: string; noteTitle: string } | null,
      categoryFeedback?: ReminderCategoryFeedback | null
    ) => {
      const clean = title.trim();
      if (!clean) return null;
      const cleanSchedule = schedule && hasActiveSchedule(schedule) ? schedule : null;
      const id = uid();
      persist((prev) => [
        {
          id,
          title: clean,
          tag,
          ...(category ? { category } : {}),
          ...(categoryFeedback ? { categoryFeedback } : {}),
          ...(sourceNote?.noteId
            ? {
                sourceNoteId: sourceNote.noteId,
                sourceNoteTitle: (sourceNote.noteTitle || 'Linked Note').trim().slice(0, 120)
              }
            : {}),
          completed: false,
          createdAt: Date.now(),
          schedule: cleanSchedule,
          subReminders: []
        },
        ...prev
      ]);
      return id;
    },
    [persist]
  );

  const mergeDuplicateReminder = useCallback(
    (
      existingId: string,
      updates: {
        schedule: ReminderSchedule | null;
        tag?: ReminderTag;
        category?: ReminderCategory | null;
        sourceNote?: { noteId: string; noteTitle: string } | null;
        categoryFeedback?: ReminderCategoryFeedback | null;
      }
    ) => {
      const cleanSchedule =
        updates.schedule && hasActiveSchedule(updates.schedule) ? updates.schedule : null;
      const nowMs = Date.now();
      persist((prev) =>
        prev.map((rem) => {
          if (rem.id !== existingId) return rem;
          const tagRank: Record<ReminderTag, number> = { General: 0, Today: 1, Urgent: 2 };
          const nextTag =
            updates.tag && tagRank[updates.tag] > tagRank[rem.tag] ? updates.tag : rem.tag;
          return {
            ...rem,
            // The merged schedule was built afresh. Keep the day of the month "Next" kept.
            schedule: keepMonthDay(rem.schedule, cleanSchedule),
            tag: nextTag,
            updatedAt: nowMs,
            ...(!rem.category && updates.category ? { category: updates.category } : {}),
            ...(!rem.categoryFeedback && updates.categoryFeedback
              ? { categoryFeedback: updates.categoryFeedback }
              : {}),
            ...(!rem.sourceNoteId && updates.sourceNote?.noteId
              ? {
                  sourceNoteId: updates.sourceNote.noteId,
                  sourceNoteTitle: (updates.sourceNote.noteTitle || 'Linked Note')
                    .trim()
                    .slice(0, 120)
                }
              : {})
          };
        })
      );
    },
    [persist]
  );

  const updateReminderSchedule = useCallback(
    (id: string, schedule: ReminderSchedule | null) => {
      const cleanSchedule = schedule && hasActiveSchedule(schedule) ? schedule : null;
      const nowMs = Date.now();
      persist((prev) =>
        prev.map((rem) => {
          if (rem.id !== id) return rem;
          const postponed = isSchedulePostponed(rem.schedule, cleanSchedule);
          return {
            ...rem,
            schedule: cleanSchedule,
            updatedAt: nowMs,
            ...(postponed
              ? {
                  postponeCount: (rem.postponeCount ?? 0) + 1,
                  lastPostponedAt: nowMs
                }
              : {})
          };
        })
      );
    },
    [persist]
  );

  const rescheduleReminders = useCallback(
    (ids: string[], target: OverdueTarget): RescheduleSnapshotEntry[] => {
      if (ids.length === 0) return [];
      const idSet = new Set(ids);
      const now = new Date();
      const targetIso = resolveOverdueTargetDate(target, now);
      const snapshot: RescheduleSnapshotEntry[] = [];
      for (const rem of reminders) {
        if (!idSet.has(rem.id)) continue;
        snapshot.push({
          id: rem.id,
          schedule: rem.schedule ?? null,
          postponeCount: rem.postponeCount,
          lastPostponedAt: rem.lastPostponedAt,
          updatedAt: rem.updatedAt
        });
      }
      if (snapshot.length === 0) return [];
      // Single batched persist -> 1 local write + 1 cloud sync upsert regardless of count.
      persist((prev) =>
        prev.map((rem) => (idSet.has(rem.id) ? applyPostponeToReminder(rem, targetIso, now) : rem))
      );
      return snapshot;
    },
    [persist, reminders]
  );

  const undoReschedule = useCallback(
    (snapshot: RescheduleSnapshotEntry[]) => {
      if (snapshot.length === 0) return;
      const map = new Map(snapshot.map((entry) => [entry.id, entry]));
      persist((prev) =>
        prev.map((rem) => {
          const orig = map.get(rem.id);
          if (!orig) return rem;
          return {
            ...rem,
            schedule: orig.schedule,
            postponeCount: orig.postponeCount,
            lastPostponedAt: orig.lastPostponedAt,
            updatedAt: Date.now()
          };
        })
      );
    },
    [persist]
  );

  const advanceRecurringReminder = useCallback(
    (id: string) => {
      persist((prev) =>
        prev.map((rem) => {
          if (rem.id !== id || !rem.schedule || rem.schedule.repeat === 'none') return rem;
          const next = computeNextOccurrence(rem.schedule, new Date(), rem.completedAt);
          // No next day to move to: it stays finished, not re-opened on the day it was done for.
          if (!next) return rem;
          return {
            ...rem,
            completed: false,
            schedule: next,
            subReminders: rem.subReminders.map((s) => ({ ...s, completed: false })),
            updatedAt: Date.now()
          };
        })
      );
    },
    [persist]
  );

  const toggleReminder = useCallback(
    (id: string) => {
      const nowMs = Date.now();
      persist((prev) =>
        prev.map((rem) => {
          if (rem.id !== id) return rem;
          const nextCompleted = !rem.completed;
          return {
            ...rem,
            completed: nextCompleted,
            completedAt: nextCompleted ? nowMs : null,
            updatedAt: nowMs
          };
        })
      );
    },
    [persist]
  );

  const moveReminderToTrash = useCallback(
    (id: string) => {
      const target = reminders.find((r) => r.id === id);
      if (!target) return;
      persist((prev) => prev.filter((rem) => rem.id !== id));
      persistTrash((prev) => [
        { ...target, deletedAt: Date.now() },
        ...prev.filter((t) => t.id !== id)
      ]);
    },
    [persist, persistTrash, reminders]
  );

  const addSubReminder = useCallback(
    (parentId: string, title: string) => {
      const clean = title.trim();
      if (!clean) return;
      const nowMs = Date.now();
      persist((prev) =>
        prev.map((rem) =>
          rem.id === parentId
            ? {
                ...rem,
                subReminders: [
                  ...rem.subReminders,
                  { id: uid(), title: clean, completed: false }
                ],
                updatedAt: nowMs
              }
            : rem
        )
      );
    },
    [persist]
  );

  const toggleSubReminder = useCallback(
    (parentId: string, subId: string) => {
      const nowMs = Date.now();
      persist((prev) =>
        prev.map((rem) =>
          rem.id === parentId
            ? {
                ...rem,
                subReminders: rem.subReminders.map((sub) =>
                  sub.id === subId ? { ...sub, completed: !sub.completed } : sub
                ),
                updatedAt: nowMs
              }
            : rem
        )
      );
    },
    [persist]
  );

  const deleteSubReminder = useCallback(
    (parentId: string, subId: string) => {
      const nowMs = Date.now();
      persist((prev) =>
        prev.map((rem) =>
          rem.id === parentId
            ? {
                ...rem,
                subReminders: rem.subReminders.filter((sub) => sub.id !== subId),
                updatedAt: nowMs
              }
            : rem
        )
      );
    },
    [persist]
  );

  const restoreOriginalReminder = useCallback(
    (id: string, rawTitle: string) => {
      const clean = rawTitle.trim();
      if (!clean) return;
      const nowMs = Date.now();
      persist((prev) =>
        prev.map((rem) =>
          rem.id === id ? { ...rem, title: clean, schedule: null, updatedAt: nowMs } : rem
        )
      );
    },
    [persist]
  );

  const editReminderTitle = useCallback(
    (id: string, nextTitle: string) => {
      const clean = nextTitle.trim();
      if (!clean) return;
      const nowMs = Date.now();
      persist((prev) =>
        prev.map((rem) => (rem.id === id ? { ...rem, title: clean, updatedAt: nowMs } : rem))
      );
    },
    [persist]
  );

  const editSubReminderTitle = useCallback(
    (parentId: string, subId: string, nextTitle: string) => {
      const clean = nextTitle.trim();
      if (!clean) return;
      const nowMs = Date.now();
      persist((prev) =>
        prev.map((rem) =>
          rem.id === parentId
            ? {
                ...rem,
                subReminders: rem.subReminders.map((sub) =>
                  sub.id === subId ? { ...sub, title: clean } : sub
                ),
                updatedAt: nowMs
              }
            : rem
        )
      );
    },
    [persist]
  );

  const reorderActiveReminders = useCallback(
    (draggedId: string, targetId: string) => {
      if (draggedId === targetId) return;
      persist((prev) => {
        const fromIdx = prev.findIndex((r) => r.id === draggedId);
        const toIdx = prev.findIndex((r) => r.id === targetId);
        if (fromIdx < 0 || toIdx < 0) return prev;
        const copy = [...prev];
        const [moved] = copy.splice(fromIdx, 1);
        copy.splice(toIdx, 0, moved);
        return copy;
      });
    },
    [persist]
  );

  const updateReminderCategory = useCallback(
    (
      id: string,
      category: ReminderCategory | null,
      categoryFeedback?: ReminderCategoryFeedback | null
    ) => {
      const nowMs = Date.now();
      persist((prev) =>
        prev.map((rem) =>
          rem.id === id
            ? {
                ...rem,
                category: category ?? null,
                ...(categoryFeedback !== undefined ? { categoryFeedback } : {}),
                updatedAt: nowMs
              }
            : rem
        )
      );
    },
    [persist]
  );

  const applyCategoriesBatch = useCallback(
    (updates: Array<{ id: string; category: ReminderCategory }>) => {
      if (updates.length === 0) return;
      const byId = new Map(updates.map((u) => [u.id, u.category]));
      const nowMs = Date.now();
      persist((prev) => {
        let changed = false;
        const next = prev.map((rem) => {
          const nextCat = byId.get(rem.id);
          if (!nextCat || rem.category) return rem;
          changed = true;
          return { ...rem, category: nextCat, updatedAt: nowMs };
        });
        return changed ? next : prev;
      });
    },
    [persist]
  );

  const activeReminders = useMemo(
    () => reminders.filter((r) => !r.completed),
    [reminders]
  );

  const completedReminders = useMemo(
    () => reminders.filter((r) => r.completed),
    [reminders]
  );

  const visibleTrashedReminders = useMemo(
    () => trashedReminders.filter(isVisibleTrashItem),
    [trashedReminders]
  );

  return {
    reminders,
    activeReminders,
    completedReminders,
    trashedReminders: visibleTrashedReminders,
    pendingTrashIds,
    trashNotice,
    dismissTrashNotice,
    addReminder,
    mergeDuplicateReminder,
    restoreOriginalReminder,
    editReminderTitle,
    editSubReminderTitle,
    reorderActiveReminders,
    updateReminderSchedule,
    updateReminderCategory,
    applyCategoriesBatch,
    rescheduleReminders,
    undoReschedule,
    advanceRecurringReminder,
    toggleReminder,
    moveReminderToTrash,
    restoreFromTrash,
    deletePermanently,
    addSubReminder,
    toggleSubReminder,
    deleteSubReminder
  };
}
