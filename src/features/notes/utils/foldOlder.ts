import type { LibraryRow, SharedLibraryRow } from './libraryRows';

/** So many notes are open, however many there are. The pinned ones come on top of that. */
const OPEN = 12;
/** A line that says "2 more" would take as much room as the two. */
const WORTH_A_FOLD = 3;
const SHARED = 'shared';

export interface Fold {
  /** The month, like `2026-11`, or `shared` for what others have shared. */
  id: string;
  name: string;
  rows: LibraryRow[];
}

/** The month in which a note was changed last. In this month its older notes are folded away under this id too. */
function foldOf(updatedAt: number): string {
  const day = new Date(updatedAt);
  return `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}`;
}

function nameOf(id: string, now: Date): string {
  if (id === SHARED) return 'Shared with you';
  const [year, month] = id.split('-').map(Number) as [number, number];
  const isThisYear = year === now.getFullYear();
  const name = new Date(year, month - 1).toLocaleDateString(undefined, { month: 'long', ...(!isThisYear && { year: 'numeric' }) });
  return id === foldOf(now.getTime()) ? `Earlier in ${name}` : name;
}

/**
 * A long list must not look like a lot of work. The notes that were changed last and the pinned ones are open, all
 * others wait below in one line for each month. Nobody loses sight of a note: its month says some of the titles.
 */
export function foldOlder(rows: readonly LibraryRow[], now = new Date()): { open: LibraryRow[]; folds: Fold[] } {
  const own = rows.flatMap((row) => (row.note && !row.note.pinned ? [row.note] : []));
  const newest = new Set(own.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, OPEN));
  const isShared = (row: LibraryRow): row is SharedLibraryRow => !row.note;
  const shared = rows.filter(isShared);
  const foldsShared = shared.length > OPEN;
  const older = rows.filter(({ note }) => note && !note.pinned && !newest.has(note));
  const isOlder = new Set(older.length < WORTH_A_FOLD ? [] : older);

  const months = new Map<string, LibraryRow[]>();
  for (const row of isOlder) {
    const id = foldOf(row.note!.updatedAt);
    months.set(id, [...(months.get(id) ?? []), row]);
  }
  const folds = [...months].sort(([one], [other]) => other.localeCompare(one));
  if (foldsShared) folds.unshift([SHARED, shared]);
  return {
    open: rows.filter((row) => !isOlder.has(row) && !(foldsShared && isShared(row))),
    folds: folds.map(([id, some]) => ({ id, name: nameOf(id, now), rows: some }))
  };
}
