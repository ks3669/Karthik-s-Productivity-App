// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { EMPTY_FINANCE, type FinanceData, type Transaction } from '../../domain/finance/types';
import { changedRows, takeBack } from './change';

const row = (id: string, more: Partial<Transaction> = {}): Transaction =>
  ({ id, accountId: 'a', importId: 'i', date: '2026-12-01', description: 'SHOP', amount: -100, ...more });
const data = (rows: Transaction[], more: Partial<FinanceData> = {}): FinanceData => ({ ...EMPTY_FINANCE, rows, ...more });
const ids = ({ rows }: FinanceData) => rows.map(({ id }) => id);

it('takes back what one change did and keeps what came after it', () => {
  const before = data([row('1', { category: 'Home', categoryBy: 'model' }), row('2')]);
  const after = data([row('1', { category: 'Pets', categoryBy: 'you' }), row('2', { category: 'Pets', categoryBy: 'you' })],
    { rules: [{ key: 'SHOP', category: 'Pets', at: 1 }] });
  // Meanwhile somebody wrote a note, and another file came in.
  const now = data([{ ...after.rows[0]!, note: 'for the dog' }, after.rows[1]!, row('3')], { rules: after.rules });
  const back = takeBack(now, before, after);
  expect(back.rows[0]).toEqual({ ...before.rows[0], note: 'for the dog' });
  expect(back.rows[1]).toEqual(row('2'));
  expect(ids(back)).toEqual(['1', '2', '3']);
  expect(back.rules).toEqual([]);
});

it('brings back an import that was removed, and takes out one that was added', () => {
  const [one, two] = [row('1'), row('2', { importId: 'j' })];
  expect(ids(takeBack(data([one]), data([one, two]), data([one])))).toEqual(['1', '2']);
  expect(ids(takeBack(data([one, two]), data([one]), data([one, two])))).toEqual(['1']);
});

it('does not bring back what somebody deleted after the change', () => {
  const before = data([row('1'), row('2')]);
  const after = data([row('1', { fine: ['duplicate'] }), row('2')]);
  expect(ids(takeBack(EMPTY_FINANCE, before, after))).toEqual([]);
});

it('counts the lines that have another company or category', () => {
  const before = data([row('1'), row('2'), row('3', { category: 'Home' })]);
  expect(changedRows(before, data([row('1', { category: 'Pets' }), row('2', { company: 'Shop' }), before.rows[2]!]))).toBe(2);
});
