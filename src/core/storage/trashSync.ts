import {
  hydrateUserWorkspaceFromServer,
  localStore,
  pushUserWorkspaceToServer,
  syncUserWorkspaceNow
} from './localStore';
import type { ListKey } from './keys';
import { separate } from './mergeChange';
import { getActiveUserScopeId } from './scope';
import { toList, type SyncIdItem } from './syncMerge';

const TOMBSTONE_MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;
const TOMBSTONE_MAX_COUNT = 100;

export interface TrashNotice {
  type: 'info' | 'warning' | 'error';
  itemId: string;
  title: string;
  message: string;
  canForceDelete?: boolean;
}

export interface TrashActionResult {
  status: 'ok' | 'conflict-restored' | 'conflict-purged' | 'already-purged' | 'error';
  notice?: TrashNotice;
}

export type TrashLikeItem = SyncIdItem & {
  title?: string;
  deletedAt: number;
  purged?: boolean;
  purgedAt?: number;
};

export type ActiveLikeItem = SyncIdItem & {
  title?: string;
};

function pruneTombstones<T extends TrashLikeItem>(items: T[], now = Date.now()): T[] {
  const visible = items.filter((t) => !t.purged);
  const tombstones = items
    .filter((t) => Boolean(t.purged) && now - (t.purgedAt ?? t.deletedAt ?? now) <= TOMBSTONE_MAX_AGE_MS)
    .sort((a, b) => (b.purgedAt ?? 0) - (a.purgedAt ?? 0))
    .slice(0, TOMBSTONE_MAX_COUNT);
  return [...visible, ...tombstones];
}

function getItemTitle(item?: { title?: string } | null, fallback = 'Untitled item'): string {
  const clean = item?.title?.trim();
  return clean || fallback;
}

function notifyScopeUpdated(userId: string | null): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent('playground:storage-scope-changed', {
      detail: { userId }
    })
  );
}

/**
 * Syncs with Supabase immediately when opening the Recycle Bin so the user
 * always sees fresh multi-device state without polling fast during normal work.
 */
export async function syncRecycleBinOnOpen(): Promise<boolean> {
  const uid = getActiveUserScopeId();
  if (!uid) return false;
  return syncUserWorkspaceNow(uid, { forceDispatch: true });
}

/** Both lists as an open page shows them. */
async function readLists<TActive extends ActiveLikeItem, TTrash extends TrashLikeItem>(activeKey: ListKey, trashKey: string) {
  const [items, bin] = await Promise.all([localStore.get(activeKey, null), localStore.get(trashKey, null)]);
  return separate({ items: toList<TActive>(items) ?? [], bin: toList<TTrash>(bin) ?? [] });
}

/**
 * Restores a trashed note/reminder while detecting if another device already
 * permanently deleted it newer, and stamps `updatedAt` + pushes immediately (<1s).
 */
export async function executeConfirmedRestore<
  TActive extends ActiveLikeItem,
  TTrash extends TrashLikeItem
>(params: {
  id: string;
  activeKey: ListKey;
  trashKey: string;
  toActiveItem: (trashed: TTrash, restoredAt: number) => TActive;
}): Promise<TrashActionResult> {
  const { id, activeKey, trashKey, toActiveItem } = params;
  const uid = getActiveUserScopeId();

  if (uid) {
    await hydrateUserWorkspaceFromServer(uid, { forceDispatch: true });
  }

  const { items: activeList, bin: trashList } = await readLists<TActive, TTrash>(activeKey, trashKey);
  const targetTrash = trashList.find((t) => t.id === id);
  const existingActive = activeList.find((a) => a.id === id);

  if (targetTrash?.purged) {
    const title = getItemTitle(targetTrash);
    notifyScopeUpdated(uid);
    return {
      status: 'conflict-purged',
      notice: {
        type: 'warning',
        itemId: id,
        title,
        message: `Could not put "${title}" back because it was permanently deleted on another device.`
      }
    };
  }

  if (!targetTrash) {
    if (existingActive) {
      const title = getItemTitle(existingActive);
      notifyScopeUpdated(uid);
      return {
        status: 'ok',
        notice: {
          type: 'info',
          itemId: id,
          title,
          message: `"${title}" was already restored on another device.`
        }
      };
    }
    return { status: 'already-purged' };
  }

  const now = Date.now();
  const restoredItem = toActiveItem(targetTrash, now);
  const nextActive = [restoredItem, ...activeList.filter((a) => a.id !== id)];
  const nextTrash = trashList.filter((t) => t.id !== id);

  await localStore.change(
    activeKey,
    { items: activeList, bin: trashList },
    { items: nextActive, bin: nextTrash }
  );
  // The open page shows it now. The server may take long, or not answer at all.
  notifyScopeUpdated(uid);

  if (uid) {
    const pushed = await pushUserWorkspaceToServer(uid, { onlyKeys: [trashKey, activeKey] });
    if (!pushed) {
      return {
        status: 'error',
        notice: {
          type: 'warning',
          itemId: id,
          title: getItemTitle(targetTrash),
          message: `Restored "${getItemTitle(targetTrash)}" locally. Queued to sync when back online.`
        }
      };
    }
  }

  return { status: 'ok' };
}

function wasRestored(item: ActiveLikeItem | undefined, trashedAt: number): boolean {
  if (!item) return false;
  return Math.max(
    typeof item.updatedAt === 'number' ? item.updatedAt : 0,
    typeof item.createdAt === 'number' ? item.createdAt : 0
  ) >= trashedAt;
}

/**
 * Permanently deletes a trashed note/reminder ONLY once Supabase confirms the write,
 * and warns the user if another device just restored it ("Put it back").
 */
export async function executeConfirmedPermanentDelete<
  TActive extends ActiveLikeItem,
  TTrash extends TrashLikeItem
>(params: {
  id: string;
  activeKey: ListKey;
  trashKey: string;
  forcePurge?: boolean;
}): Promise<TrashActionResult> {
  const { id, activeKey, trashKey, forcePurge = false } = params;
  const uid = getActiveUserScopeId();

  const known = await readLists<TActive, TTrash>(activeKey, trashKey);

  // Guest mode has no remote DB — delete immediately in 0ms.
  if (!uid) {
    await localStore.change(activeKey, known, { ...known, bin: known.bin.filter((t) => t.id !== id) });
    notifyScopeUpdated(null);
    return { status: 'ok' };
  }

  const preTrashItem = known.bin.find((t) => t.id === id);

  // Pull fresh remote state first so we catch cross-device Restores within <1s.
  const pulledOkOrSkipped = await hydrateUserWorkspaceFromServer(uid, { forceDispatch: true });

  const { items: activeList, bin: trashList } = await readLists<TActive, TTrash>(activeKey, trashKey);
  const targetTrash = trashList.find((t) => t.id === id);
  const remoteRestored = activeList.find((a) => a.id === id);
  const title = getItemTitle(remoteRestored ?? targetTrash ?? preTrashItem);

  if (!pulledOkOrSkipped && !targetTrash && !preTrashItem && !remoteRestored) {
    // Nothing found locally; avoid silent drop.
    return {
      status: 'already-purged',
      notice: {
        type: 'info',
        itemId: id,
        title,
        message: `"${title}" was already permanently deleted.`
      }
    };
  }

  if (targetTrash?.purged) {
    notifyScopeUpdated(uid);
    return {
      status: 'already-purged',
      notice: {
        type: 'info',
        itemId: id,
        title,
        message: `"${title}" was already permanently deleted on another device.`
      }
    };
  }

  const trashedAt = targetTrash?.deletedAt ?? preTrashItem?.deletedAt ?? 0;
  if (wasRestored(remoteRestored, trashedAt) && !forcePurge) {
    notifyScopeUpdated(uid);
    return {
      status: 'conflict-restored',
      notice: {
        type: 'warning',
        itemId: id,
        title,
        canForceDelete: true,
        message: `"${title}" was just restored on another device. Keep it, or delete it everywhere?`
      }
    };
  }

  const now = Date.now();
  const tombstone = {
    id,
    title,
    deletedAt: trashedAt || now,
    purged: true,
    purgedAt: now
  } as TTrash;

  const nextTrash = pruneTombstones(
    [...trashList.filter((t) => t.id !== id), tombstone],
    now
  );
  const nextActive = activeList.filter((a) => a.id !== id);
  const changedActive = nextActive.length !== activeList.length;

  const before = { items: activeList, bin: trashList };
  const after = { items: nextActive, bin: nextTrash };
  await localStore.change(activeKey, before, after);

  const keysToPush = changedActive ? [trashKey, activeKey] : [trashKey];
  const pushed = await pushUserWorkspaceToServer(uid, { onlyKeys: keysToPush });

  if (!pushed) {
    // DB rejected or offline: roll back so permanent deletion only completes when DB reflects it.
    await localStore.change(activeKey, after, before);
    notifyScopeUpdated(uid);
    return {
      status: 'error',
      notice: {
        type: 'error',
        itemId: id,
        title,
        message: `Could not permanently delete "${title}" because DB sync failed. Kept safely in Recycle Bin.`
      }
    };
  }

  notifyScopeUpdated(uid);
  return { status: 'ok' };
}
