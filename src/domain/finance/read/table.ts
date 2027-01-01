import type { AccountKind, FileAccount, FileProblem, StatementFile, StatementLine } from '../types';
import { columnsOf, guessColumns, isEnough, isHeader, plainHeader } from './columns';
import type { Columns, Role } from './columns';
import { isDay, readDay, writesDayFirst } from './day';
import { isWellsFargo, layoutOf, OWN, WELLS_FARGO } from './layouts';
import type { Layout } from './layouts';
import { checkOf, finish, formatOf, lastDigitsOf, LONGEST_TEXT, LONGEST_WORDS, memoText, mixedAccounts, MOST_LINES, oneLine, severalAccounts, TOO_LONG } from './lines';
import { below, isBlank, readMoney } from './money';
import { MARKS_OF_BANKS, OUR_MARKS, splitRows } from './rows';
import type { Row } from './rows';
import { shopFirst } from './shop';
import { signsOf } from './sign';
import type { OpenAmount } from './sign';

/** The header is never deeper in a file than this. */
const DEEPEST_HEADER = 60;

/** A table with its columns found. `rows` are the ones below the header. */
interface Table {
  rows: Row[];
  columns: Columns;
  /** The names of the columns, empty for a file without a header. */
  names: string[];
  layout?: Layout;
}

/** A line that is read, except for the way the money went. */
interface Draft extends OpenAmount {
  row: number;
  date: string;
  memo?: string;
  checkNumber?: string;
}

const SEPARATORS = [',', ';', '\t', '|'];

/** The separator with which most of the first rows have the same number of cells. */
function likelySeparator(start: string): string {
  let best = { separator: ',', rows: 0 };
  for (const separator of SEPARATORS) {
    const counts = new Map<number, number>();
    for (const { cells } of splitRows(start, separator, 30)) {
      if (cells.length > 2) counts.set(cells.length, (counts.get(cells.length) ?? 0) + 1);
    }
    const rows = Math.max(0, ...counts.values());
    if (rows > best.rows) best = { separator, rows };
  }
  return best.separator;
}

/** The separator that shows a header, or else the one that fits best. */
function separatorOf(text: string): string {
  // Excel writes the separator into the first line: sep=;
  const told = /^sep=(.)/i.exec(text)?.[1];
  if (told) return told;
  const start = text.slice(0, 20_000);
  return SEPARATORS.find((separator) => splitRows(start, separator, DEEPEST_HEADER).some(isHeader)) ?? likelySeparator(start);
}

/** Whether the first line is the one of our own export. */
const isOurs = (text: string, separator: string) =>
  layoutOf((splitRows(text.slice(0, 500), separator, 1)[0]?.cells ?? []).map(plainHeader))?.bank === OWN;

/** Finds the columns: by a bank we know, by their names, or by what stands in them. */
function openTable(all: Row[]): Table | undefined {
  const at = all.slice(0, DEEPEST_HEADER).findIndex(isHeader);
  if (at >= 0) {
    const names = (all[at]?.cells ?? []).map(plainHeader);
    const rows = all.slice(at + 1);
    const layout = layoutOf(names);
    const columns = columnsOf(names, layout?.ignore);
    if (columns.description === undefined) columns.description = guessColumns(rows).description;
    return { rows, columns, names, layout };
  }
  // what stands above the first day is a title, or names of columns that nobody knows
  const rows = all.slice(Math.max(0, all.findIndex(({ cells }) => cells.some(isDay))));
  const layout = rows[0] && isWellsFargo(rows[0].cells) ? WELLS_FARGO : undefined;
  const columns: Columns = layout ? { date: 0, amount: 1, check: 3, description: 4 } : guessColumns(rows);
  if (!isEnough(columns)) return undefined;
  return { rows, columns, names: [], layout };
}

const isTrades = (names: readonly string[]) => names.includes('symbol') && names.includes('quantity');

const PENDING = /^(?:pending|processing|authori[sz]ed|scheduled)\b/i;
const FAILED = /^(?:declined|denied|failed|cancell?ed|void|voided|rejected)\b/i;
const TOTAL = /^(?:grand |sub)?totals?\b|\btotals?:?$/i;
const BALANCE = /^(?:beginning|opening|starting|previous|ending|closing) balance\b/i;

/** What has to be known about a whole table before its first row can be read. */
interface Reading extends Table {
  /** The column with the day the bank booked the line, if this file fills it in. */
  booked?: number;
  /** The column the day is taken from. */
  day: number;
  dayFirst: boolean;
  /** The sign most amounts have in the column for money out, and in the one for money in. */
  signs: { debit: number; credit: number };
}

const cellOf = ({ columns }: Table, { cells }: Row, role: Role): string => {
  const at = columns[role];
  return at === undefined ? '' : cells[at] ?? '';
};

function prepare(table: Table): Reading {
  const { rows, columns: { posted, date = 0 } } = table;
  const booked = posted !== undefined && rows.some(({ cells }) => cells[posted]) ? posted : undefined;
  const day = booked ?? date;
  const dayFirst = writesDayFirst(rows.map(({ cells }) => cells[day] ?? ''));
  const signOf = (role: Role) => (rows.reduce((sum, row) => sum + Math.sign(readMoney(cellOf(table, row, role))?.cents ?? 0), 0) < 0 ? -1 : 1);
  return { ...table, booked, day, dayFirst, signs: { debit: signOf('debit'), credit: signOf('credit') } };
}

/** Whether the row has the names of the columns once more: somebody put two files into one. */
const isHeaderAgain = ({ names }: Table, { cells }: Row) => names.length > 0 && cells.every((cell, at) => plainHeader(cell) === (names[at] ?? ''));

/** Why a row is no payment, whatever its amount is. */
function leaveOut(reading: Reading, row: Row): string | undefined {
  const { booked, day, dayFirst, layout } = reading;
  if (isHeaderAgain(reading, row)) return 'These are the names of the columns again.';
  // our own export holds payments only, whatever their words say
  if (layout?.bank === OWN) return undefined;
  const words = cellOf(reading, row, 'description') || (row.cells.find(Boolean) ?? '');
  if (BALANCE.test(words)) return 'This row is a balance, not a payment.';
  const written = row.cells[day] ?? '';
  if (TOTAL.test(words) && !('day' in readDay(written, dayFirst))) return 'This row is a total, not a payment.';
  const notBooked = booked !== undefined && !written && cellOf(reading, row, 'date') !== '';
  const status = cellOf(reading, row, 'status');
  if (FAILED.test(status)) return 'This payment did not go through.';
  if (notBooked || PENDING.test(status)) return 'This payment is still pending. It comes again once the bank has booked it.';
  const currency = cellOf(reading, row, 'currency');
  return currency && !/^(?:usd|us\$|\$)$/i.test(currency) ? `This amount is in ${oneLine(currency).slice(0, 20)}, not in US dollars.` : undefined;
}

/** An amount, and whether the file itself says which way it went. Or why there is none. */
type AmountRead = { cents: number; settled: boolean } | string;

const notAnAmount = (cell: string) => `"${oneLine(cell).slice(0, 30)}" is not an amount.`;

function oneAmount(cell: string): AmountRead {
  if (isBlank(cell)) return 'This row has no amount.';
  const money = readMoney(cell);
  return money ? { cents: money.cents, settled: money.said !== undefined } : notAnAmount(cell);
}

/**
 * The amount of a file with one column for money out and one for money in. Whole columns with a minus are fine: some banks
 * write one in front of money that came in, because it makes the debt of a card smaller. A single one with another sign
 * than the rest may be a payment that was taken back, but the file does not say so.
 */
function twoAmounts(debit: string, credit: string, signs: Reading['signs']): AmountRead {
  const [out, into] = [debit, credit].map((cell) => (isBlank(cell) ? { cents: 0 } : readMoney(cell)));
  if (!out || !into) return notAnAmount(out ? credit : debit);
  if (out.cents && into.cents) return 'This row has money in and money out at once.';
  const turned = out.cents ? Math.sign(out.cents) !== signs.debit : into.cents !== 0 && Math.sign(into.cents) !== signs.credit;
  if (turned) return 'This amount has another sign than the rest of its column. The file does not show what that means.';
  return { cents: out.cents ? below(out.cents) : Math.abs(into.cents), settled: true };
}

function amountOf(reading: Reading, row: Row): AmountRead {
  const [debit, credit, amount] = (['debit', 'credit', 'amount'] as const).map((role) => cellOf(reading, row, role)) as [string, string, string];
  return isBlank(debit) && isBlank(credit) ? oneAmount(amount) : twoAmounts(debit, credit, reading.signs);
}

/** The second text of a row, without what says nothing: the same words again, or numbers only. */
function memoOf(cell: string, description: string): string | undefined {
  const memo = memoText(cell);
  return /\p{L}/u.test(memo) && memo.toLowerCase() !== description.toLowerCase() ? memo : undefined;
}

/** Our own export puts one ' in front of a text that a spreadsheet would run as a formula, also where one stands already. */
const withoutGuard = (cell: string) => cell.replace(/^'(?='*[=+\-@\t\r])/, '');

/** The words of a row. From our own export they come back as they were, letter by letter: no description of ours is longer. */
function wordsOf(reading: Reading, row: Row): { description: string; memo?: string } {
  const first = cellOf(reading, row, 'description');
  const second = cellOf(reading, row, 'memo');
  if (reading.layout?.bank === OWN) {
    const description = first.trim() ? withoutGuard(first).slice(0, LONGEST_WORDS) : 'No description';
    return { description, ...(second.trim() ? { memo: withoutGuard(second).slice(0, LONGEST_TEXT) } : {}) };
  }
  const description = oneLine(first) || oneLine(second) || oneLine(cellOf(reading, row, 'type')) || 'No description';
  const memo = memoOf(second, description);
  return { description, ...(memo ? { memo } : {}) };
}

/** Reads one row, or says why it is no payment. */
function draftOf(reading: Reading, row: Row): Draft | string {
  const why = leaveOut(reading, row);
  if (why) return why;
  const day = readDay(row.cells[reading.day] ?? '', reading.dayFirst);
  if ('why' in day) return day.why;
  const amount = amountOf(reading, row);
  if (typeof amount === 'string') return amount;
  if (amount.cents === 0) return 'The amount is zero.';
  const type = cellOf(reading, row, 'type');
  const checkNumber = checkOf(cellOf(reading, row, 'check'));
  const balance = readMoney(cellOf(reading, row, 'balance'))?.cents;
  return {
    row: row.row, date: day.day, ...wordsOf(reading, row), type, ...amount,
    ...(checkNumber ? { checkNumber } : {}), ...(balance === undefined ? {} : { balance })
  };
}

/** Whether the bank wrote the second text. Notes and comments are from the person, and a shop never moves there. */
const bankWroteMemo = ({ names, columns: { memo }, layout }: Table) =>
  layout?.bank !== OWN && memo !== undefined && !/^(?:notes?|comments?)$/.test(names[memo] ?? '');

/** The names of the accounts in our own list as a file, each one once. */
const ownAccounts = (table: Table): string[] =>
  [...new Set(table.rows.filter((row) => !isHeaderAgain(table, row)).map((row) => cellOf(table, row, 'account')).filter(Boolean))];

/** What the columns say about the account. Digits only when all rows agree, a card can have several numbers. */
function accountOf(table: Table, fileName: string): FileAccount {
  const { rows, columns, layout } = table;
  if (layout?.bank === OWN) {
    const [name] = ownAccounts(table);
    return name ? { name: oneLine(withoutGuard(name)).slice(0, 80) } : {};
  }
  const at = columns.account;
  const written = new Set(at === undefined ? [] : rows.map(({ cells }) => cells[at] ?? '').filter(Boolean));
  const [only = ''] = written.size === 1 ? written : [];
  const kind: AccountKind | undefined = layout?.kind === 'checking' && /saving/i.test(fileName) ? 'savings' : layout?.kind;
  // Chase and Capital One put the last digits into the name of the file: Chase1234_Activity_20261231.CSV
  const named = /^chase(\d{4})_/i.exec(fileName)?.[1] ?? /\.\.\.(\d{4})\b/.exec(fileName)?.[1];
  const lastDigits = lastDigitsOf(only) ?? (written.size > 1 ? undefined : named);
  return { ...(layout ? { bank: layout.bank } : {}), ...(kind ? { kind } : {}), ...(lastDigits ? { lastDigits } : {}) };
}

/** How many accounts the rows belong to. The numbers of several cards do not count, because they can share one account. */
function accountsIn({ rows, columns, names, layout }: Table): number {
  const at = columns.account;
  if (at === undefined || !names[at]?.startsWith('account') || layout?.kind === 'card') return 1;
  return new Set(rows.map(({ cells }) => cells[at] ?? '').filter(Boolean)).size;
}

/** Reads a statement that is a table: CSV, or the same with semicolons or tabs. */
export function readTable(text: string, fileName: string): StatementFile | FileProblem {
  // a few rows more than allowed, for what stands above the header
  const separator = separatorOf(text);
  const all = splitRows(text, separator, MOST_LINES + DEEPEST_HEADER + 1, isOurs(text, separator) ? OUR_MARKS : MARKS_OF_BANKS);
  const table = openTable(all);
  if (!table) {
    return { problem: 'No dates and amounts were found in this file. Download the statement as CSV or QFX from your bank\'s site and try that file.' };
  }
  if (table.rows.length > MOST_LINES) return { problem: TOO_LONG };
  if (isTrades(table.names)) {
    return { problem: 'This is a list of trades from an investment account. Finance reads the statements of bank accounts and cards.' };
  }
  const isOwn = table.layout?.bank === OWN;
  const accounts = isOwn ? ownAccounts(table).length : accountsIn(table);
  if (accounts > 1) return { problem: isOwn ? mixedAccounts(accounts) : severalAccounts(accounts) };
  const reading = prepare(table);
  const drafts: Draft[] = [];
  const skipped: StatementFile['skipped'] = [];
  for (const row of table.rows) {
    const draft = draftOf(reading, row);
    if (typeof draft === 'string') skipped.push({ row: row.row, why: draft });
    else drafts.push(draft);
  }
  const signs = signsOf(drafts, table.layout?.sign, table.layout?.kind);
  if ('problem' in signs) return signs;
  const lines: StatementLine[] = [];
  const canMove = bankWroteMemo(table);
  // the shop moves only now, because the words 'withdrawal' and 'deposit' helped to find the signs
  drafts.forEach(({ row, date, description, memo, checkNumber, balance }, at) => {
    const amount = signs[at];
    if (amount === undefined) skipped.push({ row, why: 'The file does not show if this is money in or money out.' });
    else lines.push({
      date, ...(canMove ? shopFirst({ description, memo }) : { description, ...(memo ? { memo } : {}) }), amount,
      ...(checkNumber ? { checkNumber } : {}), ...(balance === undefined ? {} : { balance })
    });
  });
  skipped.sort((a, b) => a.row - b.row);
  const account = accountOf(table, fileName);
  return finish(isOwn ? `${OWN}, CSV` : formatOf(account, 'CSV'), account, lines, skipped);
}
