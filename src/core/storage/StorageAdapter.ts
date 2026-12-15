/**
 * StorageAdapter contract.
 * Keeps features decoupled from persistence details so local IndexedDB storage
 * can later be swapped or synced with a cloud API without rewriting UI components.
 */
export interface StorageAdapter {
  get<T>(key: string, fallback: T): Promise<T>;
  set<T>(key: string, value: T): Promise<void>;
  remove(key: string): Promise<void>;
}
