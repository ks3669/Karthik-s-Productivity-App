export type SyncState = 'idle' | 'syncing' | 'synced' | 'error';

export interface SyncStatusSnapshot {
  state: SyncState;
  lastSyncedAt?: number;
  lastError?: string;
}

let current: SyncStatusSnapshot = { state: 'idle' };
const listeners = new Set<(next: SyncStatusSnapshot) => void>();

export function updateSyncStatus(next: SyncStatusSnapshot): void {
  current = next;
  listeners.forEach((listener) => listener(current));
}

/** Reports a problem without forgetting when the last successful sync was. */
export function reportSyncError(lastError: string): void {
  updateSyncStatus({ state: 'error', lastSyncedAt: current.lastSyncedAt, lastError });
}

export function getSyncStatus(): SyncStatusSnapshot {
  return current;
}

export function subscribeSyncStatus(listener: (next: SyncStatusSnapshot) => void): () => void {
  listeners.add(listener);
  listener(current);
  return () => {
    listeners.delete(listener);
  };
}
