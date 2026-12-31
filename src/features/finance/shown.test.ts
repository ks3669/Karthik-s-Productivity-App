import { expect, it } from 'vitest';
import { keyOf } from '../../domain/finance/find';
import type { Transaction } from '../../domain/finance/types';
import { ALL, forNewMonth, isAll, pick, shownWords, type Shown } from './shown';

const row = (id: string, date: string, amount: number, more: Partial<Transaction> = {}): Transaction =>
  ({ id, accountId: 'a', importId: 'i', date, description: `SHOP ${id}`, amount, ...more });
const rows = [
  row('coffee', '2026-12-01', -450, { company: 'Corner Cup', category: 'Restaurants', note: 'with Ann' }),
  row('rent', '2026-12-01', -145000, { company: 'Oakridge', category: 'Housing', accountId: 'b' }),
  row('pay', '2026-12-11', 214836, { category: 'Income' }),
  row('move', '2026-12-15', -30000, { category: 'Transfer' }),
  row('riddle', '2026-12-20', -999, { category: 'Unclear' }),
  row('blank', '2026-12-21', -120450),
  row('early', '2026-02-03', -500, { company: 'Corner Cup', category: 'Restaurants' }),
  row('old', '2025-12-01', -500, { company: 'Corner Cup', category: 'Restaurants' })
];
const ids = (shown: Partial<Shown>) => pick(rows, '2026-12', { ...ALL, ...shown }).map(({ id }) => id);

it('shows the month, newest first, and lines of one day in the order of the bank', () => {
  expect(ids({})).toEqual(['blank', 'riddle', 'move', 'pay', 'coffee', 'rent']);
});

it('finds by company, bank words, note and amount', () => {
  expect(ids({ find: 'corner' })).toEqual(['coffee']);
  expect(ids({ find: 'SHOP ann' })).toEqual(['coffee']);
  expect(ids({ find: '$1,204.50' })).toEqual(['blank']);
  expect(ids({ find: 'nothing like it' })).toEqual([]);
});

it('counts a line that nobody could read as one without a category', () => {
  expect(ids({ category: 'none' })).toEqual(['blank', 'riddle']);
  expect(ids({ category: 'Housing' })).toEqual(['rent']);
  expect(ids({ category: 'Housing', account: 'a' })).toEqual([]);
});

it('leads from each chart to the lines it has counted', () => {
  expect(ids({ only: { by: 'in' } })).toEqual(['pay']);
  // Moving money between own accounts is not spending.
  expect(ids({ only: { by: 'out' } })).toEqual(['blank', 'riddle', 'coffee', 'rent']);
  expect(ids({ only: { by: 'day', day: '2026-12-01' } })).toEqual(['coffee', 'rent']);
  expect(ids({ only: { by: 'bar', name: 'No category', categories: ['Unclear'] } })).toEqual(['blank', 'riddle']);
  expect(ids({ only: { by: 'bar', name: 'Everything else', categories: ['Housing', 'Unclear'], but: true } })).toEqual(['coffee']);
  expect(ids({ only: { by: 'merchant', key: keyOf(rows[0]!), name: 'Corner Cup', year: '2026' } })).toEqual(['coffee', 'early']);
  expect(ids({ only: { by: 'rows', ids: ['old', 'pay'], name: 'x' } })).toEqual(['pay', 'old']);
});

it('says above the list what it shows', () => {
  const accounts = [{ id: 'a', name: 'Checking', kind: 'checking' as const, lastDigits: '4417' }];
  expect(shownWords(ALL, accounts)).toBe('All lines');
  expect(shownWords({ ...ALL, category: 'Pets', account: 'a', find: ' food ' }, accounts)).toBe('Pets, Checking ··4417, “food”');
  expect(shownWords({ ...ALL, only: { by: 'merchant', key: 'N', name: 'Netflix', year: '2026' } }, accounts)).toBe('Netflix in 2026');
  expect(isAll({ ...ALL, find: '  ' })).toBe(true);
});

it('keeps a category for the next month, but not a day or a merchant', () => {
  expect(forNewMonth({ ...ALL, category: 'Pets' }).category).toBe('Pets');
  expect(forNewMonth({ ...ALL, only: { by: 'in' } }).only).toEqual({ by: 'in' });
  expect(forNewMonth({ ...ALL, only: { by: 'day', day: '2026-12-01' } }).only).toBeNull();
});
