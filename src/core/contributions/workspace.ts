import { createContext } from 'react';
import type { Share } from './api';

export type PhotoCache = Map<string, { value: unknown; expires: number }>;

export const SharedWorkspace = createContext<{
  uid: string;
  page?: Share;
  openNote: (note?: Share) => void;
  refresh: number;
  photos?: PhotoCache;
  sharedCount?: number;
  setSharedCount?: (count: number) => void;
} | null>(null);

// A draft can veto navigation until the writer decides whether to discard it.
export function canLeaveSharedNote() {
  return window.dispatchEvent(new Event('playground:leave-shared-note', { cancelable: true }));
}
