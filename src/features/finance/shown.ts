import { countedAs, keyOf, plainName, sidesOf } from '../../domain/finance/find';
import type { Account, Category, Day, Transaction } from '../../domain/finance/types';
import { accountWords, dayWords, monthOf, yearOf } from './words';

/** Lines whose category nobody knows. */
export const NO_CATEGORY = 'none';

/** One thing that a chart or a line leads to. */
export type Only =
  | { by: 'in' }
  | { by: 'out' }
  /** What a bar of 'Where it went' has counted: these categories, or all but these. */
  | { by: 'bar'; name: string; categories: Category[]; but?: boolean }
  | { by: 'day'; day: Day }
  /** All lines of one merchant in one year. */
  | { by: 'merchant'; key: string; name: string; year: string }
  /** Certain lines, whatever month they are from. */
  | { by: 'rows'; ids: string[]; name: string };

/** What the list of lines shows. Empty words and no `only` mean all lines of the month. */
export interface Shown {
  find: string;
  account: string;
  category: Category | typeof NO_CATEGORY | '';
  only: Only | null;
}

export const ALL: Shown = { find: '', account: '', category: '', only: null };

export const isAll = ({ find, account, category, only }: Shown): boolean => !find.trim() && !account && !category && !only;

/** 'Unclear' is saved, but it says nothing, so it counts as no category. */
export const knownCategory = ({ category }: Pick<Transaction, 'category'>): Category | undefined =>
  category === 'Unclear' ? undefined : category;

/** What one of our models said about a line, and not the bank, a list or the person. Only this gets stars. */
export const isGuessedName = ({ company, companyBy }: Transaction): boolean => companyBy === 'model' && Boolean(company);
export const isGuessedKind = (row: Transaction): boolean => row.categoryBy === 'model' && knownCategory(row) !== undefined;

export const nameOf = (row: Transaction): string => row.company || plainName(row.description);

function fits(row: Transaction, only: Only, month: string, sideOf: typeof countedAs): boolean {
  if (only.by === 'merchant') return yearOf(row.date) === only.year && keyOf(row) === only.key;
  if (only.by === 'rows') return only.ids.includes(row.id);
  if (monthOf(row.date) !== month) return false;
  // The same rules as for the numbers of the charts, so what a bar leads to adds up to the bar. A day is only a part of
  // the month, and a purchase of that day stands there also when more came back for it later.
  const counted = only.by === 'day' ? countedAs(row) : sideOf(row);
  if (only.by === 'in') return counted.as === 'in';
  if (counted.as !== 'out') return false;
  if (only.by === 'day') return row.date === only.day;
  return only.by === 'out' || only.categories.includes(counted.category) !== Boolean(only.but);
}

function hasWords(row: Transaction, words: string[]): boolean {
  const all = [row.company, row.description, row.memo, row.note, row.category, row.checkNumber, (Math.abs(row.amount) / 100).toFixed(2)]
    .filter(Boolean).join(' ').toLowerCase();
  return words.every((word) => all.includes(word));
}

/** The lines to show, newest first. */
export function pick(rows: readonly Transaction[], month: string, { find, account, category, only }: Shown): Transaction[] {
  // '$1,204.50' is found as well as '1204.50'.
  const words = find.toLowerCase().replace(/\$|(?<=\d),(?=\d{3})/g, '').split(/\s+/).filter(Boolean);
  const sideOf = only ? sidesOf(rows, month) : countedAs;
  return rows
    .filter((row) =>
      (only ? fits(row, only, month, sideOf) : monthOf(row.date) === month) &&
      (!account || row.accountId === account) &&
      (!category || (knownCategory(row) ?? NO_CATEGORY) === category) &&
      (!words.length || hasWords(row, words)))
    // Two lines of one day keep the order of the bank.
    .sort((a, b) => (a.date === b.date ? 0 : a.date < b.date ? 1 : -1));
}

function onlyWords(only: Only): string {
  switch (only.by) {
    case 'in': return 'Money in';
    case 'out': return 'Money out';
    case 'day': return `Spent on ${dayWords(only.day)}`;
    case 'merchant': return `${only.name} in ${only.year}`;
    case 'bar':
    case 'rows': return only.name;
  }
}

/** The heading above the list: what it shows right now. */
export function shownWords({ find, account, category, only }: Shown, accounts: readonly Account[]): string {
  const from = accounts.find(({ id }) => id === account);
  const words = [
    only && onlyWords(only),
    category === NO_CATEGORY ? 'No category' : category,
    from && accountWords(from),
    find.trim() && `“${find.trim()}”`
  ].filter(Boolean);
  return words.length ? words.join(', ') : 'All lines';
}

/** What stays when another month is chosen. A day or a merchant belongs to what was open before. */
export const forNewMonth = (shown: Shown): Shown =>
  shown.only && shown.only.by !== 'in' && shown.only.by !== 'out' ? { ...shown, only: null } : shown;
