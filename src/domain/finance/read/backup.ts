import { CATEGORIES } from '../types';
import type { Account, FileProblem, FinanceData, Fine, ImportRecord, OwnRule, SeriesMark, Transaction } from '../types';
import { readDay } from './day';
import { LONGEST_TEXT, LONGEST_WORDS } from './lines';

/**
 * A backup comes from outside, so nothing in it is believed. Every field is looked at, and only the fields we know are
 * copied into new objects. One wrong field and the whole file is refused: half a backup would be worse than none.
 */

/** Thrown inside of this file only, with the place that is wrong. */
class Wrong extends Error {}

const wrong = (where: string): never => {
  throw new Wrong(where);
};

type Fields = Record<string, unknown>;

const fieldsOf = (value: unknown, where: string): Fields =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Fields) : wrong(where);

/** The value of a field that is really in the file. What every object has by birth does not count. */
const field = (fields: Fields, name: string): unknown => (Object.hasOwn(fields, name) ? fields[name] : undefined);

/** The most of anything in one backup. A person never gets near it. */
const MOST = 500_000;

function text(fields: Fields, name: string, where: string, mayBeEmpty = false, longest = LONGEST_TEXT): string {
  const value = field(fields, name);
  if (typeof value !== 'string' || value.length > longest || (!value && !mayBeEmpty)) return wrong(`${where}, ${name}`);
  return value;
}

function whole(fields: Fields, name: string, where: string): number {
  const value = field(fields, name);
  return Number.isSafeInteger(value) ? (value as number) || 0 : wrong(`${where}, ${name}`);
}

function time(fields: Fields, name: string, where: string): number {
  const value = field(fields, name);
  return typeof value === 'number' && value >= 0 && value <= 8.64e15 ? value : wrong(`${where}, ${name}`);
}

function yesNo(fields: Fields, name: string, where: string): boolean {
  const value = field(fields, name);
  return typeof value === 'boolean' ? value : wrong(`${where}, ${name}`);
}

function oneOf<T extends string>(allowed: readonly T[]) {
  return (fields: Fields, name: string, where: string): T => {
    const value = field(fields, name);
    return allowed.find((it) => it === value) ?? wrong(`${where}, ${name}`);
  };
}

function day(fields: Fields, name: string, where: string): string {
  const value = text(fields, name, where);
  const read = /^\d{4}-\d{2}-\d{2}$/.test(value) ? readDay(value) : { why: '' };
  return 'day' in read ? read.day : wrong(`${where}, ${name}`);
}

/** Digits of an account, and never more of them than we show ourselves. */
function lastDigits(fields: Fields, name: string, where: string): string {
  const value = text(fields, name, where);
  return /^\d{1,4}$/.test(value) ? value : wrong(`${where}, ${name}`);
}

type Check<T> = (fields: Fields, name: string, where: string) => T;

/** Fields that may be missing. One that is there has to be right. */
function maybe<T extends object>(fields: Fields, where: string, checks: { [K in keyof T]-?: Check<NonNullable<T[K]>> }): T {
  const found: Partial<T> = {};
  for (const name of Object.keys(checks) as Array<keyof T & string>) {
    if (field(fields, name) !== undefined) found[name] = checks[name](fields, name, where);
  }
  return found as T;
}

const anyText: Check<string> = (fields, name, where) => text(fields, name, where, true);
const kindOf = oneOf(['checking', 'savings', 'card', 'other'] as const);
const saidBy = oneOf(['you', 'list', 'rule', 'model'] as const);
const category = oneOf(CATEGORIES);
/** All of them, or a backup that we wrote ourselves would be refused. A new one that is missing here does not compile. */
const fineOnes = Object.keys({ duplicate: 0, unusual: 0, price: 0, new: 0, fee: 0 } satisfies Record<Fine, 0>) as Fine[];

const fine: Check<Fine[]> = (fields, name, where) => {
  const value = field(fields, name);
  if (!Array.isArray(value) || value.length > fineOnes.length) return wrong(`${where}, ${name}`);
  return value.map((it) => fineOnes.find((known) => known === it) ?? wrong(`${where}, ${name}`));
};

/** The other imports of a line. Whether they are there is looked at once all of them are known. */
const otherImports: Check<string[]> = (fields, name, where) => {
  const value = field(fields, name);
  if (!Array.isArray(value) || value.length > MOST) return wrong(`${where}, ${name}`);
  return value.map((it) => (typeof it === 'string' ? it : wrong(`${where}, ${name}`)));
};

/** Reads one list of the backup, each item with `read`. `where` names the item in the words for the person. */
function list<T>(data: Fields, name: string, read: (fields: Fields, where: string) => T): T[] {
  const value = field(data, name);
  if (!Array.isArray(value) || value.length > MOST) return wrong(name);
  return value.map((item, at) => read(fieldsOf(item, `${name} ${at + 1}`), `${name} ${at + 1}`));
}

/** Two items with the same name would be one for the app, so there may be none. */
function names(items: ReadonlyArray<{ id: string }>, where: string): Set<string> {
  const all = new Set(items.map(({ id }) => id));
  return all.size === items.length ? all : wrong(`${where}, id`);
}

const accountOf = (fields: Fields, where: string): Account => ({
  id: text(fields, 'id', where),
  name: text(fields, 'name', where, true),
  kind: kindOf(fields, 'kind', where),
  ...maybe<Pick<Account, 'lastDigits'>>(fields, where, { lastDigits })
});

function importOf(fields: Fields, where: string): ImportRecord {
  const lines = whole(fields, 'lines', where);
  if (lines < 0) return wrong(`${where}, lines`);
  return {
    id: text(fields, 'id', where),
    accountId: text(fields, 'accountId', where),
    fileName: text(fields, 'fileName', where, true),
    at: time(fields, 'at', where),
    lines,
    from: day(fields, 'from', where),
    to: day(fields, 'to', where),
    ...maybe<Pick<ImportRecord, 'read'>>(fields, where, { read: yesNo })
  };
}

const rowOf = (fields: Fields, where: string): Transaction => ({
  id: text(fields, 'id', where),
  accountId: text(fields, 'accountId', where),
  importId: text(fields, 'importId', where),
  date: day(fields, 'date', where),
  description: text(fields, 'description', where, true, LONGEST_WORDS),
  amount: whole(fields, 'amount', where),
  ...maybe<Omit<Transaction, 'id' | 'accountId' | 'importId' | 'date' | 'description' | 'amount'>>(fields, where, {
    memo: anyText, checkNumber: anyText, balance: whole, bankId: anyText, company: anyText, companyBy: saidBy,
    category, categoryBy: saidBy, note: anyText, noteId: anyText, fine, alsoIn: otherImports
  })
});

const ruleOf = (fields: Fields, where: string): OwnRule => ({
  key: text(fields, 'key', where, true),
  at: time(fields, 'at', where),
  ...maybe<Pick<OwnRule, 'company' | 'category'>>(fields, where, { company: anyText, category })
});

const markOf = (fields: Fields, where: string): SeriesMark => ({
  key: text(fields, 'key', where, true),
  ...maybe<Pick<SeriesMark, 'reminderId' | 'quiet'>>(fields, where, { reminderId: anyText, quiet: yesNo })
});

function dataOf(value: unknown): FinanceData {
  const data = fieldsOf(value, 'the beginning');
  const accounts = list(data, 'accounts', accountOf);
  const imports = list(data, 'imports', importOf);
  const rows = list(data, 'rows', rowOf);
  const knownAccounts = names(accounts, 'accounts');
  const knownImports = names(imports, 'imports');
  names(rows, 'rows');
  imports.forEach(({ accountId }, at) => knownAccounts.has(accountId) || wrong(`imports ${at + 1}, accountId`));
  rows.forEach(({ accountId, importId, alsoIn = [] }, at) => {
    if (!knownAccounts.has(accountId)) wrong(`rows ${at + 1}, accountId`);
    if (!knownImports.has(importId)) wrong(`rows ${at + 1}, importId`);
    const isRight = new Set([importId, ...alsoIn]).size === alsoIn.length + 1 && alsoIn.every((id) => knownImports.has(id));
    if (!isRight) wrong(`rows ${at + 1}, alsoIn`);
  });
  return { version: 1, accounts, imports, rows, rules: list(data, 'rules', ruleOf), series: list(data, 'series', markOf) };
}

/**
 * The version of this reader. The number in a backup is the lowest version that can read it, and `saveBackup` writes it: 2 when a
 * line carries 'price', 'new' or 'fee', and otherwise 1. Whatever the file says, the data that comes out is version 1.
 */
const READER = 2;

const NO_BACKUP = 'This is not a backup of Finance. Choose the file that you saved here with a full backup.';

/** Reads our own full backup. It either is right in every field, or there are words that say what is wrong with it. */
export function readBackup(written: string): FinanceData | FileProblem {
  let value: unknown;
  try {
    value = JSON.parse(written.replace(/^\uFEFF/, ''));
  } catch {
    return { problem: NO_BACKUP };
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return { problem: NO_BACKUP };
  const version = field(value as Fields, 'version');
  if (typeof version === 'number' && version > READER) {
    return { problem: 'This backup was made with a newer version of the app. Load this page again and then try it once more.' };
  }
  if (version !== 1 && version !== READER) return { problem: NO_BACKUP };
  try {
    return dataOf(value);
  } catch (error) {
    if (!(error instanceof Wrong)) return { problem: NO_BACKUP };
    return { problem: `This backup is damaged, so nothing was changed. The part that is wrong: ${error.message}.` };
  }
}
