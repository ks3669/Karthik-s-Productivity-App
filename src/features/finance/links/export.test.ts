// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readBackup } from '../../../domain/finance/read';
import { EMPTY_FINANCE, type FinanceData, type Fine, type Transaction } from '../../../domain/finance/types';
import { linesAsCsv, newestFirst, saveBackup, saveCsv } from './export';

const saveFile = vi.hoisted(() => vi.fn<(blob: Blob, name: string) => void>());
vi.mock('../../../core/export/saveFile', () => ({ saveFile }));

const accounts: FinanceData['accounts'] = [{ id: 'a', name: 'Checking, joint', kind: 'checking' }];
const row = (more: Partial<Transaction>): Transaction =>
  ({ id: '1', accountId: 'a', importId: 'i', date: '2026-12-12', description: 'NETFLIX.COM', amount: -1549, ...more });
const cells = (more: Partial<Transaction>) => linesAsCsv([row(more)], []).split('\r\n')[1]!;
/** jsdom cannot read a Blob by itself. */
const textOf = (blob: Blob) => new Promise<string>((resolve) => {
  const reader = new FileReader();
  reader.onload = () => resolve(new TextDecoder('utf-8', { ignoreBOM: true }).decode(reader.result as ArrayBuffer));
  reader.readAsArrayBuffer(blob);
});

beforeEach(() => saveFile.mockReset());
afterEach(() => vi.unstubAllGlobals());

it('has exactly the agreed first line, and one line for each payment', () => {
  expect(linesAsCsv([row({ company: 'Netflix', category: 'Subscriptions', note: 'He said "keep it"' })], accounts)).toBe(
    'Date,Description,Company,Category,Amount,Account,Note\r\n' +
    '2026-12-12,NETFLIX.COM,Netflix,Subscriptions,-15.49,"Checking, joint","He said ""keep it"""\r\n'
  );
  expect(linesAsCsv([], accounts)).toBe('Date,Description,Company,Category,Amount,Account,Note\r\n');
});

it('writes every amount to the cent', () => {
  for (const [amount, words] of [[0, '0.00'], [5, '0.05'], [-5, '-0.05'], [-1450_00, '-1450.00'], [2148_36, '2148.36'], [-100_000_000_01, '-100000000.01']] as const) {
    expect(cells({ amount })).toBe(`2026-12-12,NETFLIX.COM,,,${words},,`);
  }
});

it('makes plain words of whatever a spreadsheet would run, and leaves the amount alone', () => {
  expect(cells({ description: '=1+1' })).toBe("2026-12-12,'=1+1,,,-15.49,,");
  expect(cells({ company: '+Plus', note: '@home' })).toBe("2026-12-12,NETFLIX.COM,'+Plus,,-15.49,,'@home");
  expect(cells({ description: '=HYPERLINK("http://example.invalid","A")' })).toBe(
    `2026-12-12,"'=HYPERLINK(""http://example.invalid"",""A"")",,,-15.49,,`
  );
  expect(linesAsCsv([row({})], [{ id: 'a', name: '-Savings', kind: 'savings' }])).toContain(",'-Savings,");
  // One that has an apostrophe there already gets a second one, so taking one away gives back what it was.
  expect(cells({ description: "'=1+1" })).toBe("2026-12-12,''=1+1,,,-15.49,,");
  expect(cells({ description: "'tis fine" })).toBe("2026-12-12,'tis fine,,,-15.49,,");
});

it('keeps line breaks and the spaces of the bank inside of quotes', () => {
  expect(cells({ description: 'CHECK 1043  ', note: 'one\ntwo' })).toBe('2026-12-12,"CHECK 1043  ",,,-15.49,,"one\ntwo"');
});

it('puts the newest line first and changes nothing in what it was given', () => {
  const rows = [row({ id: 'old', date: '2026-10-01' }), row({ id: 'new', date: '2026-12-31' }), row({ id: 'same', date: '2026-10-01' })];
  expect(newestFirst(rows).map(({ id }) => id)).toEqual(['new', 'old', 'same']);
  expect(rows.map(({ id }) => id)).toEqual(['old', 'new', 'same']);
});

it('names the files after the day here, not the day in London', async () => {
  const lateEvening = new Date(2026, 11, 31, 23, 30);
  expect(saveCsv([row({ company: 'Café' })], accounts, lateEvening)).toBe('finance-2026-12-31.csv');
  const data: FinanceData = { ...EMPTY_FINANCE, accounts, rows: [row({ note: '=1+1' })] };
  expect(saveBackup(data, lateEvening)).toBe('finance-backup-2026-12-31.json');
  const [[csv, csvName], [json, jsonName]] = saveFile.mock.calls as [[Blob, string], [Blob, string]];
  expect([csvName, jsonName]).toEqual(['finance-2026-12-31.csv', 'finance-backup-2026-12-31.json']);
  expect((await textOf(csv)).startsWith('\uFEFFDate,Description,')).toBe(true);
  expect(await textOf(csv)).toContain('Café');
  // The backup is the data as it is, without any guard.
  expect(JSON.parse(await textOf(json))).toEqual(data);
  // Somebody with many years of lines has to be able to take it in again. So nothing in it is there for the eye.
  expect(await textOf(json)).toBe(JSON.stringify(data));
});

it('says in a backup which reader it needs, and comes back the same', async () => {
  const imports = [{ id: 'i', accountId: 'a', fileName: 'a.csv', at: 1, lines: 2, from: '2026-12-12', to: '2026-12-13' }];
  const withFine = (...fine: Fine[]): FinanceData =>
    ({ ...EMPTY_FINANCE, accounts, imports, rows: [row({}), row({ id: '2', date: '2026-12-13', ...(fine.length ? { fine } : {}) })] });
  const written = async (data: FinanceData) => {
    saveBackup(data);
    return textOf(saveFile.mock.lastCall![0]);
  };
  // Without one of the newer words it is, letter for letter, what every app before this one wrote and can read.
  for (const data of [withFine(), withFine('duplicate'), withFine('duplicate', 'unusual')]) {
    expect(await written(data)).toBe(JSON.stringify(data));
    expect(readBackup(await written(data))).toEqual(data);
  }
  for (const data of [withFine('price'), withFine('new'), withFine('fee'), withFine('unusual', 'price')]) {
    expect(await written(data)).toBe(JSON.stringify(data).replace('"version":1', '"version":2'));
    expect(readBackup(await written(data))).toEqual(data);
    expect(data.version).toBe(1);
  }
});
