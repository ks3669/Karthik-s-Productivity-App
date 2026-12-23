import type { NoteItem } from '../../domain/notes/types';

/** A note as search sees it. Shared copies carry who has them and where they came from. */
export interface SearchNote extends NoteItem {
  /** Searchable text about the other person. Never part of the note's own words. */
  people?: string;
  /** How many people have this one copy. */
  sharedWith?: number;
  /** The private original on this account that this shared copy was made from. */
  copyOf?: string;
}

interface CopyHit {
  exact?: boolean;
}

export interface CopyChoice<H> {
  hit: H;
  /** The shared copy to open. Absent when only the private original matched. */
  copyId?: string;
}

/**
 * Decides which version of one note a search result should open.
 * A copy whose text was never read on this device cannot be ruled out, so it
 * wins over claiming that the words exist only in the private original.
 */
export function chooseCopy<H extends CopyHit>(
  original: H | undefined,
  copies: { id: string; hit?: H; read: boolean }[]
): CopyChoice<H> | undefined {
  const exact = copies.find(copy => copy.hit?.exact);
  // A near spelling in the shared copy must not hide the real word in the original.
  const matched = exact ?? (original?.exact ? undefined : copies.find(copy => copy.hit));
  if (matched?.hit) {
    // An unread copy can match by title or name, but only the original has text to show.
    return { copyId: matched.id, hit: !matched.read && original ? original : matched.hit };
  }
  if (!original) return undefined;
  return { copyId: copies.find(copy => !copy.read)?.id, hit: original };
}
