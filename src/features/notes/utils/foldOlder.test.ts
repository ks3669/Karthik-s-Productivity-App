import { describe, expect, it } from 'vitest';
import type { SharedItem } from '../../../core/contributions/sharedLibrary';
import type { NoteItem } from '../../../domain/notes/types';
import { foldOlder } from './foldOlder';
import type { LibraryRow } from './libraryRows';

const now = new Date(2026, 11, 27, 9);
const own = (id: string, day: Date, more: Partial<NoteItem> = {}): LibraryRow => ({
  note: { id, title: id, html: '', updatedAt: day.getTime(), ...more } as NoteItem, shares: []
});
const shared = (id: string): LibraryRow => ({ shares: [{ id, title: id } as SharedItem] });
/** One note a day, the newest first. */
const days = (count: number) => Array.from({ length: count }, (_, at) => own(`n${at}`, new Date(2026, 11, 27 - at)));
const ids = (rows: LibraryRow[]) => rows.map(({ note, shares }) => note?.id ?? shares[0]!.id);

describe('foldOlder', () => {
  it('folds nothing as long as the list is short, also when only two would be folded', () => {
    for (const count of [0, 1, 12, 14]) {
      const { open, folds } = foldOlder(days(count), now);
      expect([open.length, folds.length]).toEqual([count, 0]);
    }
    expect(foldOlder(days(15), now).open).toHaveLength(12);
  });

  it('puts older notes into their months, the last month first, and loses none', () => {
    const rows = days(60);
    const { open, folds } = foldOlder(rows, now);
    expect(folds.map(({ name, rows }) => [name, rows.length])).toEqual([['Earlier in December', 15], ['November', 30], ['October', 3]]);
    expect(new Set(ids([...open, ...folds.flatMap((fold) => fold.rows)]))).toEqual(new Set(ids(rows)));
  });

  it('says the year when it is another one', () => {
    const { folds } = foldOlder([...days(12), ...[1, 2, 3].map((day) => own(`old${day}`, new Date(2025, 10, day)))], now);
    expect(folds.map(({ id, name }) => [id, name])).toEqual([['2025-11', 'November 2025']]);
  });

  it('keeps an old note open that is pinned or was changed just now, in the order of the list', () => {
    const old = new Date(2026, 2, 1);
    const rows = [own('pinned', old, { pinned: true }), ...days(20), own('changed', now), own('old', old)];
    const { open, folds } = foldOlder(rows, now);
    expect(ids(open)).toEqual(['pinned', ...ids(days(11)), 'changed']);
    expect(ids(folds.flatMap((fold) => fold.rows))).toContain('old');
  });

  it('gives what others shared a line of its own only when it is a lot', () => {
    const some = Array.from({ length: 12 }, (_, at) => shared(`s${at}`));
    expect(foldOlder([...days(3), ...some], now).folds).toEqual([]);
    const { open, folds } = foldOlder([...days(3), ...some, shared('one more')], now);
    expect([open.length, folds[0]!.name, folds[0]!.rows.length]).toEqual([3, 'Shared with you', 13]);
  });
});
