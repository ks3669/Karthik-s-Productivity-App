import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { readStatement } from '../read';
import type { Category, Transaction } from '../types';
import { thisMonth, whatComesBack } from './charts';
import { findDoubles } from './doubles';
import { findHigh } from './high';
import { merchantKey } from './merchant';
import { findSeries } from './series';
import { countedAs } from './sums';

/** What the guesser would say about the lines of this made-up statement. */
const SAYS: Array<[RegExp, Category]> = [
  [/H-E-B|TRADER|GREENLEAF/, 'Groceries'], [/CHIPOTLE|TST|COFFEE|MCDON/, 'Restaurants'], [/UBER|LYFT|SHELL|BUC-EE/, 'Transport'],
  [/DOLLAR|AMAZON|TARGET|OUTFIT|BIKES/, 'Shopping'], [/ELECTRIC|VERIZON/, 'Bills & Utilities'], [/RENT/, 'Housing'],
  [/NETFLIX/, 'Subscriptions'], [/FITNESS/, 'Personal Care & Fitness'], [/PAYROLL/, 'Income'], [/FEE/, 'Fees & Interest'],
  [/Transfer|Payment to|Zelle/, 'Transfer'], [/ATM/, 'Cash & ATM'], [/REGAL|LANES/, 'Entertainment'], [/DENTAL/, 'Health']
];
const file = readStatement(readFileSync(new URL('../read/samples/checking-three-months.csv', import.meta.url), 'utf8'), 'checking-three-months.csv');
const lines = 'problem' in file ? [] : file.lines;
const statement = (sorted: boolean): Transaction[] => lines.map((line, index) => {
  const category = sorted ? SAYS.find(([says]) => says.test(line.description))?.[1] : undefined;
  return { ...line, id: String(index), accountId: 'a', importId: 'i', ...(category ? { category } : {}) };
});
const today = '2026-12-31';
const words = (rows: Transaction[], ids: string[]) => ids.map(id => rows.find(row => row.id === id)!).map(row => `${row.date} ${row.amount}`);

it('reads the whole statement', () => expect(lines).toHaveLength(140));

it('finds what comes back in a real layout, and none of the habits', () => {
  const found = findSeries(statement(true), today).map(({ name, rhythm, amount, varies, next, sure }) => [name, rhythm, amount, varies, next, sure]);
  expect(found).toEqual([
    ['Maple Court Apts', 'monthly', -145000, false, '2027-01-01', true],
    ['Ironwood Fitness', 'monthly', -3499, false, '2027-01-05', true],
    ['Brightwater Logistics', 'every two weeks', 214836, false, '2027-01-08', true],
    ['Netflix', 'monthly', -1549, false, '2027-01-12', true],
    ['Cedar Valley Electric', 'monthly', -9745, true, '2027-01-20', true],
    ['Verizon Wireless', 'monthly', -6500, false, '2027-01-23', true],
    ['Bank fee', 'monthly', -1200, false, '2027-01-31', false]
  ]);
});

it('finds the same ones when nobody knows the categories yet', () => {
  const names = (sorted: boolean) => findSeries(statement(sorted), today).map(({ name }) => name);
  expect(names(false)).toEqual(names(true));
});

it('keeps the planned day when it was yesterday', () => {
  const [rent] = findSeries(statement(true), '2027-01-02');
  expect(rent).toMatchObject({ name: 'Maple Court Apts', next: '2027-01-01' });
});

it('finds exactly the one double charge and the one high payment', () => {
  for (const sorted of [true, false]) {
    const rows = statement(sorted);
    expect(findDoubles(rows).map(({ rowIds }) => words(rows, rowIds))).toEqual([['2026-11-13 -4875', '2026-11-13 -4875']]);
    // without a category nobody can tell a coffee shop from a hotel
    expect(findHigh(rows).map(({ rowId }) => words(rows, [rowId]))).toEqual(sorted ? [['2026-12-09 -18640']] : []);
  }
});

it('drops the day of the purchase behind the name', () => {
  const keys = new Set(lines.filter(({ description }) => description.includes('CORNER CUP')).map(({ description }) => merchantKey(description)));
  expect([...keys]).toEqual(['CORNERCUPCOFFE']);
});

it('counts own transfers and the card payment as neither', () => {
  const rows = statement(true);
  const neither = rows.filter(row => countedAs(row).as === 'neither').map(row => row.amount);
  expect(neither.sort((a, b) => b - a)).toEqual([-30000, -30000, -30000, -38217, -41236, -45109]);
  for (const month of ['2026-10', '2026-11', '2026-12']) {
    const { left } = thisMonth(rows, month);
    expect(left).toBe(rows.filter(row => row.date.startsWith(month) && !neither.includes(row.amount)).reduce((sum, row) => sum + row.amount, 0));
  }
  expect(whatComesBack(findSeries(rows, today), rows, '2026-12')).toMatchObject({ total: 170856 });
});
