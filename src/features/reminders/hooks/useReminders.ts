import { useCallback, useEffect, useMemo, useState } from 'react';
import { localBridgeFetch } from '../../../core/bridge/localBridge';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import { getLocalStorageJson, getScopedStorageKey } from '../../../core/storage/scope';
import { isVisibleTrashItem } from '../../../core/storage/syncMerge';
import {
  executeConfirmedPermanentDelete,
  executeConfirmedRestore,
  type TrashNotice
} from '../../../core/storage/trashSync';
import { uid } from '../../../core/utils/uid';
import type {
  ReminderItem,
  ReminderSchedule,
  ReminderTag,
  TrashedReminderItem
} from '../types';
import { computeNextOccurrence, hasActiveSchedule } from '../utils/schedule';

const REMINDER_STORAGE_KEY = STORAGE_KEYS.REMINDERS;
const REMINDER_TRASH_KEY = STORAGE_KEYS.REMINDERS_TRASH;

const DEFAULT_REMINDERS: ReminderItem[] = [
  {
    id: 'starter_rem_1',
    title: "Build Karthik's Playground workflow",
    tag: 'Today',
    completed: false,
    schedule: null,
    subReminders: [
      { id: 'starter_sub_1', title: "Run a 25m focus sprint in Appu's Pomodoro App", completed: false },
      { id: 'starter_sub_2', title: 'Outline weekly goals in Notes', completed: false }
    ]
  }
];

export function useReminders() {
  const [reminders, setReminders] = useState<ReminderItem[]>(() => {
    const parsed = getLocalStorageJson<unknown>(REMINDER_STORAGE_KEY, null);
    if (Array.isArray(parsed)) return parsed as ReminderItem[];
    return DEFAULT_REMINDERS;
  });

  const [trashedReminders, setTrashedReminders] = useState<TrashedReminderItem[]>(() => {
    try {
      const raw = window.localStorage.getItem(getScopedStorageKey(REMINDER_TRASH_KEY));
      if (raw) {
        const parsed = JSON.parse(raw) as unknown;
        if (Array.isArray(parsed)) return parsed as TrashedReminderItem[];
      }
    } catch {
      // Ignore.
    }
    return [];
  });
  const [pendingTrashIds, setPendingTrashIds] = useState<Set<string>>(() => new Set());
  const [trashNotice, setTrashNotice] = useState<TrashNotice | null>(null);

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
    (title: string, tag: ReminderTag, schedule?: ReminderSchedule | null) => {
      const clean = title.trim();
      if (!clean) return;
      const cleanSchedule = schedule && hasActiveSchedule(schedule) ? schedule : null;
      persist((prev) => [
        {
          id: uid(),
          title: clean,
          tag,
          completed: false,
          createdAt: Date.now(),
          schedule: cleanSchedule,
          subReminders: []
        },
        ...prev
      ]);
    },
    [persist]
  );

  const updateReminderSchedule = useCallback(
    (id: string, schedule: ReminderSchedule | null) => {
      const cleanSchedule = schedule && hasActiveSchedule(schedule) ? schedule : null;
      persist((prev) =>
        prev.map((rem) =>
          rem.id === id ? { ...rem, schedule: cleanSchedule, createdAt: Date.now() } : rem
        )
      );
    },
    [persist]
  );

  const advanceRecurringReminder = useCallback(
    (id: string) => {
      persist((prev) =>
        prev.map((rem) => {
          if (rem.id !== id || !rem.schedule || rem.schedule.repeat === 'none') return rem;
          return {
            ...rem,
            completed: false,
            schedule: computeNextOccurrence(rem.schedule),
            subReminders: rem.subReminders.map((s) => ({ ...s, completed: false }))
          };
        })
      );
    },
    [persist]
  );

  const toggleReminder = useCallback(
    (id: string) => {
      persist((prev) =>
        prev.map((rem) => (rem.id === id ? { ...rem, completed: !rem.completed } : rem))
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

  const restoreFromTrash = useCallback(async (id: string) => {
    setTrashNotice(null);
    setPendingTrashIds((prev) => new Set(prev).add(id));
    try {
      const res = await executeConfirmedRestore<ReminderItem, TrashedReminderItem>({
        id,
        activeKey: REMINDER_STORAGE_KEY,
        trashKey: REMINDER_TRASH_KEY,
        toActiveItem: (trashed, restoredAt) => {
          const { deletedAt: _d, purged: _p, purgedAt: _pa, ...restored } = trashed;
          return { ...restored, updatedAt: restoredAt };
        }
      });
      if (res.notice) setTrashNotice(res.notice);
    } finally {
      setPendingTrashIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }, []);

  const deletePermanently = useCallback(async (id: string, forcePurge = false) => {
    setTrashNotice(null);
    setPendingTrashIds((prev) => new Set(prev).add(id));
    try {
      const res = await executeConfirmedPermanentDelete<ReminderItem, TrashedReminderItem>({
        id,
        activeKey: REMINDER_STORAGE_KEY,
        trashKey: REMINDER_TRASH_KEY,
        forcePurge
      });
      if (res.notice) setTrashNotice(res.notice);
    } finally {
      setPendingTrashIds((prev) => {
        const next = new Set(prev);
        next.delete(id);
        return next;
      });
    }
  }, []);

  const addSubReminder = useCallback(
    (parentId: string, title: string) => {
      const clean = title.trim();
      if (!clean) return;
      persist((prev) =>
        prev.map((rem) =>
          rem.id === parentId
            ? {
                ...rem,
                subReminders: [
                  ...rem.subReminders,
                  { id: uid(), title: clean, completed: false }
                ]
              }
            : rem
        )
      );
    },
    [persist]
  );

  const toggleSubReminder = useCallback(
    (parentId: string, subId: string) => {
      persist((prev) =>
        prev.map((rem) =>
          rem.id === parentId
            ? {
                ...rem,
                subReminders: rem.subReminders.map((sub) =>
                  sub.id === subId ? { ...sub, completed: !sub.completed } : sub
                )
              }
            : rem
        )
      );
    },
    [persist]
  );

  const deleteSubReminder = useCallback(
    (parentId: string, subId: string) => {
      persist((prev) =>
        prev.map((rem) =>
          rem.id === parentId
            ? {
                ...rem,
                subReminders: rem.subReminders.filter((sub) => sub.id !== subId)
              }
            : rem
        )
      );
    },
    [persist]
  );

  const editReminderTitle = useCallback(
    (id: string, nextTitle: string) => {
      const clean = nextTitle.trim();
      if (!clean) return;
      persist((prev) =>
        prev.map((rem) => (rem.id === id ? { ...rem, title: clean } : rem))
      );
    },
    [persist]
  );

  const editSubReminderTitle = useCallback(
    (parentId: string, subId: string, nextTitle: string) => {
      const clean = nextTitle.trim();
      if (!clean) return;
      persist((prev) =>
        prev.map((rem) =>
          rem.id === parentId
            ? {
                ...rem,
                subReminders: rem.subReminders.map((sub) =>
                  sub.id === subId ? { ...sub, title: clean } : sub
                )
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

  const visibleTrashedReminders = useMemo(
    () => trashedReminders.filter(isVisibleTrashItem),
    [trashedReminders]
  );

  return {
    reminders,
    activeReminders: reminders.filter((r) => !r.completed),
    completedReminders: reminders.filter((r) => r.completed),
    trashedReminders: visibleTrashedReminders,
    pendingTrashIds,
    trashNotice,
    dismissTrashNotice: () => setTrashNotice(null),
    addReminder,
    editReminderTitle,
    editSubReminderTitle,
    reorderActiveReminders,
    updateReminderSchedule,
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
