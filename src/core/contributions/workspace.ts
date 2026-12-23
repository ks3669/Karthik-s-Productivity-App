import { createContext } from 'react';
import type { Share } from './api';

export type PhotoCache = Map<string, { value: unknown; expires: number }>;

export const SharedWorkspace = createContext<{
  uid: string;
  page?: Share;
  openNote: (note?: Share) => void;
  /** Opens one of this account's own notes, leaving any shared version on screen. */
  openOriginal?: (noteId: string) => void;
  /** Leaves a note that is no longer shared, for the owner's own note if there is one. */
  endSharing?: (noteId?: string) => void;
  /** The own note waiting to be opened. A new object each time, so repeats work. */
  original?: { id: string };
  refresh: number;
  photos?: PhotoCache;
} | null>(null);

// A draft can veto navigation until the writer decides whether to discard it.
export function canLeaveSharedNote() {
  return window.dispatchEvent(new Event('playground:leave-shared-note', { cancelable: true }));
}
