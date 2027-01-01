import { saveFile } from '../../../core/export/saveFile';
import { toIsoDate } from '../../../domain/reminders/schedule';
import type { Account, Cents, FinanceData, Fine, Transaction } from '../../../domain/finance/types';
import { accountWords } from '../accountNames';

/** The first line of the file. Our own reader knows it by these words, so they never change. */
const CSV_HEADER = ['Date', 'Description', 'Company', 'Category', 'Amount', 'Account', 'Note'];

/**
 * A spreadsheet runs a cell that begins with one of these as a formula, whoever wrote it. An apostrophe in front makes
 * it plain words. A text that has apostrophes there already gets one more, so taking one away always gives the original.
 */
const LOOKS_LIKE_FORMULA = /^'*[=+\-@\t\r]/;

function textCell(text = ''): string {
  const safe = LOOKS_LIKE_FORMULA.test(text) ? `'${text}` : text;
  // Spaces at the ends stay as the bank wrote them: some programs cut them off without the quotes.
  return /[",\r\n]|^\s|\s$/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** 123456 cents as "1234.56". It never goes through a decimal number, so no cent gets lost. */
function plainAmount(amount: Cents): string {
  const cents = Math.abs(amount);
  return `${amount < 0 ? '-' : ''}${Math.floor(cents / 100)}.${String(cents % 100).padStart(2, '0')}`;
}

/** The lines as the text of a CSV file, in the order they are given. */
export function linesAsCsv(rows: readonly Transaction[], accounts: readonly Account[]): string {
  const names = new Map(accounts.map((one) => [one.id, accountWords(one)]));
  const lines = rows.map((row) => [
    row.date,
    textCell(row.description),
    textCell(row.company),
    textCell(row.category),
    plainAmount(row.amount),
    textCell(names.get(row.accountId)),
    textCell(row.note)
  ]);
  return [CSV_HEADER, ...lines].map((cells) => cells.join(',')).join('\r\n') + '\r\n';
}

/** The newest line first, as on the page. */
export const newestFirst = (rows: readonly Transaction[]): Transaction[] =>
  [...rows].sort((one, other) => other.date.localeCompare(one.date));

/** Downloads the lines and gives back the name of the file. */
export function saveCsv(rows: readonly Transaction[], accounts: readonly Account[], now = new Date()): string {
  const name = `finance-${toIsoDate(now)}.csv`;
  // The sign in front tells Excel that the letters are UTF-8. Without it "Café" comes out wrong there.
  saveFile(new Blob(['\uFEFF' + linesAsCsv(rows, accounts)], { type: 'text/csv;charset=utf-8' }), name);
  return name;
}

/** What the first reader of a backup already knew. It calls a file with any other word damaged. */
const FIRST_WORDS: readonly Fine[] = ['duplicate', 'unusual'];

/**
 * The number in front of a backup is the lowest version of the reader that can read this file (`readBackup`). A device that still
 * runs an older app then asks for the newest one. What is saved on the device has a number of its own, and that stays 1.
 */
const readerFor = (rows: readonly Transaction[]): number =>
  rows.some(({ fine }) => fine?.some((word) => !FIRST_WORDS.includes(word))) ? 2 : 1;

/**
 * Downloads everything Finance has, to be taken in again on any device, and gives back the name of the file. Without line
 * breaks and spaces for the eye: with them it is about 30 % bigger, and sooner too big to be taken in.
 */
export function saveBackup(data: FinanceData, now = new Date()): string {
  const name = `finance-backup-${toIsoDate(now)}.json`;
  saveFile(new Blob([JSON.stringify({ ...data, version: readerFor(data.rows) })], { type: 'application/json' }), name);
  return name;
}
