import type { SharedItem } from '../../../core/contributions/sharedLibrary';
import { groupCopies } from '../../../core/contributions/api';
import { chooseCopy } from '../../../core/search/noteCopies';
import type { NoteSearchHit } from '../../../core/search/searchEngine';
import type { SharedTextHit } from '../../../core/search/useSharedTextHits';
import { createOriginalFinder } from '../../../domain/notes/shareLinks';
import type { NoteItem } from '../../../domain/notes/types';

interface Match {
  /** While searching a shared note: the version that matched, and where. */
  found?: { hit: NoteSearchHit; share?: SharedItem };
}

export type SharedLibraryRow = Match & { note?: undefined; shares: [SharedItem, ...SharedItem[]] };
export type LibraryRow = SharedLibraryRow | (Match & { note: NoteItem; shares: SharedItem[] });

// Resolve against the entire library before search so filtering cannot turn
// two equally titled notes into a false unique match.
export function libraryRows(notes: NoteItem[], items: SharedItem[], trash: NoteItem[] = []) {
  const findOriginal = createOriginalFinder(notes, trash);
  const rows = new Map<string, LibraryRow>();
  for (const note of notes) rows.set(note.id, { note, shares: [] });
  const alone: SharedItem[] = [];
  for (const item of items) {
    if (item.state !== 'accepted') continue;
    const source = findOriginal(item);
    const row = source && rows.get(source);
    if (row) row.shares.push(item);
    else alone.push(item);
  }
  const separate: LibraryRow[] = groupCopies(alone)
    .filter((shares): shares is SharedLibraryRow['shares'] => shares.length > 0)
    .map((shares) => ({ shares }));
  return { rows, separate };
}

export function visibleRows(
  { rows, separate }: ReturnType<typeof libraryRows>,
  matches: NoteItem[],
  query: string,
  sharedOnly: boolean,
  originalHits: Record<string, NoteSearchHit> = {},
  sharedHits: Map<string, SharedTextHit> = new Map()
) {
  const term = query.trim().toLowerCase();
  const matchesShare = (row: LibraryRow) => row.shares.some(
    item => (item.title + ' @' + item.name).toLowerCase().includes(term) || !!sharedHits.get(item.id)?.hit
  );
  const locate = (row: LibraryRow): LibraryRow => {
    if (!term || !row.shares.length) return row;
    const choice = chooseCopy(
      row.note && originalHits[row.note.id],
      row.shares.map(({ id }) => ({ id, read: false, ...sharedHits.get(id) }))
    );
    return choice
      ? { ...row, found: { hit: choice.hit, share: row.shares.find(({ id }) => id === choice.copyId) } }
      : row;
  };
  const result = matches.map(note => rows.get(note.id)!)
    .filter(row => !sharedOnly || row.shares.length > 0);
  if (term) {
    const seen = new Set(result);
    for (const row of rows.values()) {
      if (!seen.has(row) && matchesShare(row)) result.push(row);
    }
  }
  return result.concat(separate.filter(matchesShare)).map(locate);
}
