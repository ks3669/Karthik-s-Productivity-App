import {
  hydrateUserWorkspaceFromServer,
  localStore,
  pushUserWorkspaceToServer,
  syncUserWorkspaceNow
} from './localStore';
import { getActiveUserScopeId } from './scope';
import type { SyncIdItem } from './syncMerge';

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

/**
 * Restores a trashed note/reminder while detecting if another device already
 * permanently deleted it newer, and stamps `updatedAt` + pushes immediately (<1s).
 */
export async function executeConfirmedRestore<
  TActive extends ActiveLikeItem,
  TTrash extends TrashLikeItem
>(params: {
  id: string;
  activeKey: string;
  trashKey: string;
  toActiveItem: (trashed: TTrash, restoredAt: number) => TActive;
}): Promise<TrashActionResult> {
  const { id, activeKey, trashKey, toActiveItem } = params;
  const uid = getActiveUserScopeId();

  if (uid) {
    await hydrateUserWorkspaceFromServer(uid, { forceDispatch: true, mergeDirtyConflicts: true });
  }

  const [freshTrash, freshActive] = await Promise.all([
    localStore.get<TTrash[]>(trashKey, []),
    localStore.get<TActive[]>(activeKey, [])
  ]);

  const trashList = Array.isArray(freshTrash) ? freshTrash : [];
  const activeList = Array.isArray(freshActive) ? freshActive : [];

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

  await Promise.all([
    localStore.set(trashKey, nextTrash),
    localStore.set(activeKey, nextActive)
  ]);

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

  notifyScopeUpdated(uid);
  return { status: 'ok' };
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
  activeKey: string;
  trashKey: string;
  forcePurge?: boolean;
}): Promise<TrashActionResult> {
  const { id, activeKey, trashKey, forcePurge = false } = params;
  const uid = getActiveUserScopeId();

  // Guest mode has no remote DB — delete immediately in 0ms.
  if (!uid) {
    const currentTrash = await localStore.get<TTrash[]>(trashKey, []);
    const nextTrash = (Array.isArray(currentTrash) ? currentTrash : []).filter((t) => t.id !== id);
    await localStore.set(trashKey, nextTrash);
    notifyScopeUpdated(null);
    return { status: 'ok' };
  }

  const preTrash = await localStore.get<TTrash[]>(trashKey, []);
  const preTrashItem = (Array.isArray(preTrash) ? preTrash : []).find((t) => t.id === id);

  // Pull fresh remote state first so we catch cross-device Restores within <1s.
  const pulledOkOrSkipped = await hydrateUserWorkspaceFromServer(uid, {
    forceDispatch: true,
    mergeDirtyConflicts: true
  });

  const [freshTrash, freshActive] = await Promise.all([
    localStore.get<TTrash[]>(trashKey, []),
    localStore.get<TActive[]>(activeKey, [])
  ]);

  const trashList = Array.isArray(freshTrash) ? freshTrash : [];
  const activeList = Array.isArray(freshActive) ? freshActive : [];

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
  const restoredAt = remoteRestored
    ? Math.max(
        typeof remoteRestored.updatedAt === 'number' ? remoteRestored.updatedAt : 0,
        typeof remoteRestored.createdAt === 'number' ? remoteRestored.createdAt : 0
      )
    : 0;

  if (remoteRestored && restoredAt >= trashedAt && !forcePurge) {
    notifyScopeUpdated(uid);
    return {
      status: 'conflict-restored',
      notice: {
        type: 'warning',
        itemId: id,
        title,
        canForceDelete: true,
        message: `"${title}" was just restored on another device. Keep it restored, or Delete Everywhere?`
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

  await localStore.set(trashKey, nextTrash);
  if (changedActive) {
    await localStore.set(activeKey, nextActive);
  }

  const keysToPush = changedActive ? [trashKey, activeKey] : [trashKey];
  const pushed = await pushUserWorkspaceToServer(uid, { onlyKeys: keysToPush });

  if (!pushed) {
    // DB rejected or offline: roll back so permanent deletion only completes when DB reflects it.
    await localStore.set(trashKey, trashList);
    if (changedActive) {
      await localStore.set(activeKey, activeList);
    }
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
