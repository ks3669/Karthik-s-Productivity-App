import { readFileSync, readdirSync } from 'node:fs';
import { expect, it } from 'vitest';
import { addStatement, readBackup, readStatement } from '../../../domain/finance/read';
import { EMPTY_FINANCE, type FinanceData, type StatementFile } from '../../../domain/finance/types';
import { MOST_BACKUP_BYTES } from '../readFile';
import { linesAsCsv, newestFirst } from './export';

// What is saved as a file can be taken in again, and nothing is lost or doubled on the way.
const SAMPLES = 'src/domain/finance/read/samples';
const read = (text: string, name: string): StatementFile => {
  const file = readStatement(text, name);
  if ('problem' in file) throw new Error(`${name}: ${file.problem}`);
  return file;
};
const takenIn = (file: StatementFile, data: FinanceData = EMPTY_FINANCE) => addStatement(
  { ...data, accounts: [{ id: 'a', name: 'Checking, joint', kind: 'checking' }] }, file, 'a', 'made-up.csv', 1
);
const asLines = (lines: StatementFile['lines']) => lines.map(({ date, description, amount }) => `${date} ${description} ${amount}`).sort();

const statements = readdirSync(SAMPLES).filter((name) => /\.(csv|qfx|ofx)$/i.test(name)).flatMap((name) => {
  const file = readStatement(readFileSync(`${SAMPLES}/${name}`, 'utf8'), name);
  return 'problem' in file ? [] : [[name, file] as const];
});

it('has made-up statements to try', () => expect(statements.length).toBeGreaterThan(1));

it.each(statements)('gives back every line of %s after saving it as CSV', (_, file) => {
  const { data } = takenIn(file);
  const again = read(`\uFEFF${linesAsCsv(newestFirst(data.rows), data.accounts)}`, 'finance-2027-01-02.csv');
  expect(asLines(again.lines)).toEqual(asLines(data.rows));
  expect(again.skipped).toEqual([]);
  // Whoever takes in their own file by mistake has nothing twice.
  expect(takenIn(again, data)).toMatchObject({ added: 0, already: data.rows.length });
});

it('gives back words that a spreadsheet would take for a formula, and words with commas, quotes and lines', () => {
  const words = ['=1+1', "'=1+1", "''-5", '-40 OFF COUPON', '@HOME', '+1 512 CAFE', 'He said "hi", twice', "'Quoted' shop", 'Café Ümlaut'];
  const rows = words.map((description, at) => ({ id: String(at), accountId: 'a', importId: 'i', date: `2026-12-0${at + 1}`, description, amount: -100 - at }));
  expect(read(linesAsCsv(rows, []), 'finance.csv').lines.map(({ description }) => description)).toEqual(words);
});

it('gives back everything from a backup, also what somebody has written and decided', () => {
  const { data } = takenIn(statements[0]![1]);
  const [first, ...rest] = data.rows;
  const whole: FinanceData = {
    ...data,
    rows: [{ ...first!, company: 'Netflix', companyBy: 'you', category: 'Subscriptions', categoryBy: 'model', note: 'Ask Sam', noteId: 'n', fine: ['unusual'] }, ...rest],
    rules: [{ key: 'NETFLIX', company: 'Netflix', category: 'Subscriptions', at: 5 }],
    series: [{ key: 'NETFLIX', reminderId: 'r' }, { key: 'GYM', quiet: true }]
  };
  expect(readBackup(JSON.stringify(whole))).toEqual(whole);
});

it('is not too large to be taken in again after 30 years of a busy account', () => {
  const lines = statements[0]![1].lines;
  const { data } = takenIn(statements[0]![1]);
  const rows = Array.from({ length: 50_000 }, (_, at): FinanceData['rows'][number] => ({
    ...data.rows[at % lines.length]!, id: crypto.randomUUID(), company: 'Netflix', companyBy: 'model', category: 'Subscriptions', categoryBy: 'model', note: 'Ask Sam about it'
  }));
  const text = JSON.stringify({ ...data, rows });
  // Far away from the limit, because what somebody writes can be longer.
  expect(new Blob([text]).size).toBeLessThan(MOST_BACKUP_BYTES / 2);
  expect(readBackup(text)).toMatchObject({ rows: { length: 50_000 } });
});
