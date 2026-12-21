import type { SharedItem } from '../../../core/contributions/sharedLibrary';
import type { NoteItem } from '../../../domain/notes/types';

export interface LibraryRow {
  note?: NoteItem;
  shares: SharedItem[];
}

// Resolve against the entire library before search so filtering cannot turn
// two equally titled notes into a false unique match.
export function libraryRows(notes: NoteItem[], items: SharedItem[], trash: NoteItem[] = []) {
  const byShare = new Map<string, string>();
  const byTitle = new Map<string, string | null>();
  for (const note of [...notes, ...trash]) {
    for (const id of note.shareIds ?? []) byShare.set(id, note.id);
    const title = (note.title.trim() || 'Untitled Note').slice(0, 160).trim();
    byTitle.set(title, byTitle.has(title) ? null : note.id);
  }
  const rows = new Map<string, LibraryRow>();
  for (const note of notes) rows.set(note.id, { note, shares: [] });
  const separate: LibraryRow[] = [];
  for (const item of items) {
    if (item.state !== 'accepted') continue;
    const source = item.owner && (byShare.get(item.id) ?? byTitle.get(item.title));
    const row = source && rows.get(source);
    if (row) row.shares.push(item);
    else separate.push({ shares: [item] });
  }
  return { rows, separate };
}

export function visibleRows(
  { rows, separate }: ReturnType<typeof libraryRows>,
  matches: NoteItem[],
  query: string,
  sharedOnly: boolean
) {
  const term = query.trim().toLowerCase();
  const matchesShare = (row: LibraryRow) => row.shares.some(
    item => (item.title + ' @' + item.name).toLowerCase().includes(term)
  );
  const result = matches.map(note => rows.get(note.id)!)
    .filter(row => !sharedOnly || row.shares.length > 0);
  if (term) {
    const seen = new Set(result);
    for (const row of rows.values()) {
      if (!seen.has(row) && matchesShare(row)) result.push(row);
    }
  }
  return result.concat(separate.filter(matchesShare));
}
