import { isDay } from './day';
import { isBlank, readMoney } from './money';
import type { Row } from './rows';

/** What a column of a statement can hold. Everything else in a file is left alone, also the bank's own category. */
export type Role =
  | 'posted' | 'date' | 'description' | 'memo' | 'amount' | 'debit' | 'credit' | 'type' | 'balance' | 'check'
  | 'account' | 'status' | 'currency';

/** Which column holds what, counted from 0. */
export type Columns = Partial<Record<Role, number>>;

/** The names banks give their columns, the best one first. Written as `plainHeader` returns them. */
const NAMES: Record<Role, readonly string[]> = {
  posted: ['posting date', 'posted date', 'post date', 'date posted', 'posted on', 'clearing date', 'cleared date',
    'settlement date', 'booking date', 'process date', 'processed date', 'effective date'],
  date: ['date', 'transaction date', 'trans date', 'tran date', 'trans dt', 'txn date', 'date of transaction', 'purchase date',
    'activity date', 'transaction date time', 'date time', 'datetime', 'timestamp'],
  description: ['original description', 'transaction description', 'description', 'full description', 'long description',
    'bank description', 'statement description', 'merchant description', 'transaction details', 'extended description', 'payee',
    'name', 'payee name', 'merchant name', 'merchant', 'narrative', 'narration', 'particulars', 'text', 'details', 'transaction', 'memo'],
  memo: ['memo', 'notes', 'note', 'comments', 'comment', 'additional info', 'additional information', 'details', 'description'],
  amount: ['amount', 'transaction amount', 'trans amount', 'txn amount', 'billing amount', 'posted amount', 'amt', 'net amount', 'net', 'value', 'sum'],
  debit: ['debit', 'debits', 'debit amount', 'amount debit', 'withdrawal', 'withdrawals', 'withdrawal amount', 'withdrawals debits',
    'withdrawal debit', 'money out', 'paid out', 'charge', 'charges', 'charge amount', 'spent'],
  credit: ['credit', 'credits', 'credit amount', 'amount credit', 'deposit', 'deposits', 'deposit amount', 'deposits credits',
    'deposit credit', 'money in', 'paid in', 'payment', 'payments', 'payments credits', 'received'],
  type: ['credit debit indicator', 'debit credit indicator', 'credit debit', 'debit credit', 'cr dr', 'dr cr', 'type', 'transaction type',
    'trans type', 'tran type', 'txn type', 'transaction', 'details'],
  balance: ['balance', 'running bal', 'running balance', 'runningbalance', 'account running balance', 'account balance', 'ending balance',
    'available balance', 'new balance', 'balance after'],
  check: ['check number', 'checknumber', 'check no', 'check #', 'check', 'check or slip #', 'check serial number', 'check serial #',
    'serial number', 'cheque number', 'slip #'],
  account: ['account number', 'account #', 'account no', 'account', 'card no', 'card number', 'card #', 'card ending', 'card'],
  status: ['status', 'transaction status'],
  currency: ['currency', 'currency code']
};

/** A name of a column without capitals and signs: 'Trans. Date' is 'trans date', 'Amount (USD)' is 'amount'. */
export const plainHeader = (cell: string) =>
  cell.slice(0, 80).toLowerCase().replace(/[^a-z0-9#]+/g, ' ').trim().replace(/ (?:in )?(?:usd|us dollars?)$/, '');

const has = (columns: Columns, role: Role) => columns[role] !== undefined;

/** Whether these columns are enough to read a line: a day, and some amount. */
export const isEnough = (columns: Columns) =>
  (has(columns, 'posted') || has(columns, 'date')) && (has(columns, 'amount') || has(columns, 'debit') || has(columns, 'credit'));

/** The words that tell what a column is when its whole name is unknown, like 'Date (local)' or 'Amount charged'. */
const WORDS: ReadonlyArray<[Role, RegExp]> = [
  ['date', /\bdate\b/], ['amount', /\bamount\b/], ['description', /\b(?:description|merchant|payee)\b/], ['balance', /\bbalance\b/]
];
/** Never the amount of the line, although the name has the word in it. */
const OTHER_AMOUNTS = /\b(?:instructed|original|foreign|local|fee|tax|tip|due|rate|limit|reward|rewards|cash ?back)\b/;

/** Finds the columns by their names. Names in `ignore` count as unknown. */
export function columnsOf(names: readonly string[], ignore: readonly string[] = []): Columns {
  const found: Columns = {};
  const taken = new Set<number>();
  const take = (role: Role, at: number) => {
    if (at < 0 || has(found, role)) return;
    found[role] = at;
    taken.add(at);
  };
  const usable = names.map((name) => (ignore.includes(name) ? '' : name));
  for (const role of Object.keys(NAMES) as Role[]) {
    for (const name of NAMES[role]) take(role, usable.findIndex((it, at) => it === name && !taken.has(at)));
  }
  for (const [role, words] of WORDS) {
    if (role === 'date' && has(found, 'posted')) continue;
    if (role === 'amount' && (has(found, 'debit') || has(found, 'credit'))) continue;
    take(role, usable.findIndex((name, at) => !taken.has(at) && words.test(name) && !OTHER_AMOUNTS.test(name)));
  }
  // next to an amount, a single column called 'Payment' or 'Charge' is no second amount but a word like 'Visa'
  if (has(found, 'amount') && !(has(found, 'debit') && has(found, 'credit'))) {
    delete found.debit;
    delete found.credit;
  }
  return found;
}

/** Whether a row holds names of columns, and not a payment. */
export function isHeader({ cells }: Row): boolean {
  return cells.length > 1 && !cells.some(isDay) && isEnough(columnsOf(cells.map(plainHeader)));
}

/** How many rows are looked at to find out what a column holds. */
const LOOK = 60;

const share = (cells: readonly string[], fits: (cell: string) => boolean) =>
  cells.length ? cells.filter(fits).length / cells.length : 0;

const letters = (cells: readonly string[]) => cells.reduce((sum, cell) => sum + cell.replace(/[^a-z]/gi, '').length, 0);

/**
 * How well the numbers of one column fit to a balance in another one: between two lines the balance changes by the
 * amount. Counts for a list with the oldest line first and for one with the newest first, and takes the better one.
 * `same` is the share where a plus makes the balance higher, `turned` the one where it makes it lower.
 */
export function fitsBalance(lines: ReadonlyArray<{ cents: number; balance?: number }>): { same: number; turned: number; newestFirst: boolean } {
  const count = (step: 1 | -1) => {
    let [same, turned, pairs] = [0, 0, 0];
    lines.forEach(({ cents, balance }, at) => {
      const before = lines[at - step]?.balance;
      if (balance === undefined || before === undefined || cents === 0) return;
      pairs += 1;
      if (balance - before === cents) same += 1;
      if (before - balance === cents) turned += 1;
    });
    return pairs ? { same: same / pairs, turned: turned / pairs } : { same: 0, turned: 0 };
  };
  const [oldest, newest] = [count(1), count(-1)];
  const newestFirst = Math.max(newest.same, newest.turned) > Math.max(oldest.same, oldest.turned);
  return { ...(newestFirst ? newest : oldest), newestFirst };
}

/** Of several columns with numbers: the amount and the balance, or money out and money in, or just the first one. */
function amountColumns(rows: readonly Row[], numbers: readonly number[]): Columns {
  const [first, second] = numbers;
  if (first === undefined) return {};
  if (second === undefined) return { amount: first };
  const cents = (row: Row, at: number) => readMoney(row.cells[at] ?? '')?.cents;
  const fit = (amount: number, balance: number) => {
    const { same, turned } = fitsBalance(rows.map((row) => ({ cents: cents(row, amount) ?? 0, balance: cents(row, balance) })));
    return Math.max(same, turned) > 0.7;
  };
  if (fit(first, second)) return { amount: first, balance: second };
  if (fit(second, first)) return { amount: second, balance: first };
  const oneOfTwo = rows.every((row) => isBlank(row.cells[first] ?? '') !== isBlank(row.cells[second] ?? ''));
  if (!oneOfTwo) return { amount: first };
  return { debit: first, credit: second, ...(numbers[2] === undefined ? {} : { balance: numbers[2] }) };
}

/** Finds the columns by what stands in them, for a file without names or with names nobody knows. */
export function guessColumns(all: readonly Row[]): Columns {
  const rows = all.slice(0, LOOK).filter(({ cells }) => cells.some(isDay));
  if (!rows.length) return {};
  const width = rows.reduce((most, { cells }) => Math.max(most, cells.length), 0);
  const places = Array.from({ length: Math.min(width, 60) }, (_, at) => at);
  const cellsOf = (at: number) => rows.map(({ cells }) => cells[at] ?? '').filter((cell) => !isBlank(cell));
  const date = places.find((at) => cellsOf(at).length === rows.length && share(cellsOf(at), isDay) > 0.8);
  if (date === undefined) return {};
  // an amount has cents. A whole number is more likely a check or a reference
  const isAmount = (cell: string) => /[.,]\d{1,4}\)?\s*(?:-|CR|DR)?$/i.test(cell.trim()) && readMoney(cell) !== undefined;
  const numbers = places.filter((at) => at !== date && cellsOf(at).length > 0 && share(cellsOf(at), isAmount) > 0.8);
  const words = places.filter((at) => at !== date && !numbers.includes(at) && share(cellsOf(at), isDay) < 0.5);
  const description = words.reduce<number | undefined>(
    (best, at) => (letters(cellsOf(at)) > (best === undefined ? 0 : letters(cellsOf(best))) ? at : best), undefined);
  return { date, ...(description === undefined ? {} : { description }), ...amountColumns(rows, numbers) };
}
