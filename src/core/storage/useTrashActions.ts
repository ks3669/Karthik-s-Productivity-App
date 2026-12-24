import { useCallback, useState } from 'react';
import type { ListKey } from './keys';
import {
  executeConfirmedPermanentDelete,
  executeConfirmedRestore,
  type ActiveLikeItem,
  type TrashLikeItem,
  type TrashNotice
} from './trashSync';

interface UseTrashActionsOptions<
  TActive extends ActiveLikeItem,
  TTrash extends TrashLikeItem
> {
  activeKey: ListKey;
  trashKey: string;
  toActiveItem: (trashed: TTrash, restoredAt: number) => TActive;
  onRestored?: (id: string) => void;
}

/**
 * Shared state & DB-confirmed action wrapper for Notes and Reminders Recycle Bins.
 * Eliminates duplicated `pendingTrashIds` / `trashNotice` state across features.
 */
export function useTrashActions<
  TActive extends ActiveLikeItem,
  TTrash extends TrashLikeItem
>({
  activeKey,
  trashKey,
  toActiveItem,
  onRestored
}: UseTrashActionsOptions<TActive, TTrash>) {
  const [pendingTrashIds, setPendingTrashIds] = useState<Set<string>>(new Set());
  const [trashNotice, setTrashNotice] = useState<TrashNotice | null>(null);

  const dismissTrashNotice = useCallback(() => setTrashNotice(null), []);

  const restoreItem = useCallback(
    async (id: string) => {
      setTrashNotice(null);
      setPendingTrashIds((prev) => new Set(prev).add(id));
      try {
        const res = await executeConfirmedRestore<TActive, TTrash>({
          id,
          activeKey,
          trashKey,
          toActiveItem
        });
        onRestored?.(id);
        if (res.notice) setTrashNotice(res.notice);
      } finally {
        setPendingTrashIds((prev) => {
          const next = new Set(prev);
          next.delete(id);
          return next;
        });
      }
    },
    [activeKey, onRestored, toActiveItem, trashKey]
  );

  const deleteItemPermanently = useCallback(
    async (id: string, forcePurge = false) => {
      setTrashNotice(null);
      setPendingTrashIds((prev) => new Set(prev).add(id));
      try {
        const res = await executeConfirmedPermanentDelete<TActive, TTrash>({
          id,
          activeKey,
          trashKey,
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
    },
    [activeKey, trashKey]
  );

  return {
    pendingTrashIds,
    trashNotice,
    dismissTrashNotice,
    restoreItem,
    deleteItemPermanently
  };
}
