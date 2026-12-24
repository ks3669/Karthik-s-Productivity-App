import type { ListKey } from './keys';
import type { ListState } from './mergeChange';

/**
 * StorageAdapter contract.
 * Keeps features decoupled from persistence details so local IndexedDB storage
 * can later be swapped or synced with a cloud API without rewriting UI components.
 */
export interface StorageAdapter {
  /** `shown` is what the page shows now. It stays while this browser can only read something older. */
  get<T>(key: string, fallback: T, shown?: ListState): Promise<T>;
  set<T>(key: string, value: T): Promise<void>;
  /**
   * Saves a change to a list that has a Recycle Bin: what this tab had, and what it has now.
   * Only the difference is saved, so work from other open tabs stays. `set` would write this
   * tab's whole copy over it. The rules are in `mergeChange.ts`.
   */
  change(key: ListKey, before: ListState, after: ListState): Promise<void>;
  remove(key: string): Promise<void>;
}
