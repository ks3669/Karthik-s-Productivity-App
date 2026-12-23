import type { NoteItem } from './types';

interface SharedCopy {
  id: string;
  title: string;
  owner: boolean;
  source?: string | null;
}

/**
 * Finds the private original behind a shared copy. Only the person who shared
 * a note has an original, so a copy received from someone else never matches.
 * Pass deleted notes too: they stop a surviving note with the same title from
 * being mistaken for the original.
 */
export function createOriginalFinder(notes: NoteItem[], trash: NoteItem[] = []) {
  const ids = new Set([...notes, ...trash].map((note) => note.id));
  const byShare = new Map<string, string>();
  const byTitle = new Map<string, string | null>();
  for (const note of [...notes, ...trash]) {
    for (const id of note.shareIds ?? []) byShare.set(id, note.id);
    const title = ((note.title ?? '').trim() || 'Untitled Note').slice(0, 160).trim();
    // Two notes with one title are ambiguous, so neither is guessed.
    byTitle.set(title, byTitle.has(title) ? null : note.id);
  }
  return (copy: SharedCopy): string | undefined =>
    copy.owner ? byShare.get(copy.id) ??
      // A known source that is gone must not be replaced by a namesake.
      (copy.source ? (ids.has(copy.source) ? copy.source : undefined) : byTitle.get(copy.title) ?? undefined) : undefined;
}
