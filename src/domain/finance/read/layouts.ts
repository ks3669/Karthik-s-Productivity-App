import type { AccountKind } from '../types';
import { plainHeader } from './columns';

/**
 * How a file says which way the money went:
 *  - `minus is out`: one column, money out has a minus. Like our own data.
 *  - `plus is out`: one column, a purchase has no minus and a payment has one. American Express and Discover do that.
 *  - `type says`: the amounts have no sign, another column says Debit or Credit.
 * Files with one column for money out and one for money in need none of it.
 */
export type SignRule = 'minus is out' | 'plus is out' | 'type says';

/** A download of a bank that we know by the names of its columns. */
export interface Layout {
  bank: string;
  kind?: AccountKind;
  /** The names that all have to be there, as `plainHeader` writes them. */
  names: readonly string[];
  sign?: SignRule;
  /** Columns that are something else here than their name says. */
  ignore?: readonly string[];
}

/** The header of our own export. The features that write the file use the same one. */
export const OWN_HEADER = 'Date,Description,Company,Category,Amount,Account,Note';

/** The name `format` and `account` show for our own export. */
export const OWN = 'Own export';

export const LAYOUTS: readonly Layout[] = [
  { bank: OWN, kind: 'other', names: OWN_HEADER.split(',').map(plainHeader), sign: 'minus is out' },
  { bank: 'Chase', kind: 'checking', names: ['details', 'posting date', 'description', 'amount', 'type', 'balance'], sign: 'minus is out', ignore: ['details'] },
  { bank: 'Chase', kind: 'card', names: ['transaction date', 'post date', 'description', 'category', 'type', 'amount'], sign: 'minus is out' },
  { bank: 'Bank of America', kind: 'checking', names: ['date', 'description', 'amount', 'running bal'], sign: 'minus is out' },
  { bank: 'Bank of America', kind: 'card', names: ['posted date', 'reference number', 'payee', 'address', 'amount'], sign: 'minus is out' },
  { bank: 'Wells Fargo', names: ['date', 'description', 'amount', 'check #', 'status'], sign: 'minus is out' },
  { bank: 'Citi', kind: 'card', names: ['status', 'date', 'description', 'debit', 'credit'] },
  { bank: 'Capital One', kind: 'card', names: ['transaction date', 'posted date', 'card no', 'description', 'debit', 'credit'] },
  { bank: 'Capital One', kind: 'checking', names: ['account number', 'transaction description', 'transaction date', 'transaction type', 'transaction amount', 'balance'], sign: 'type says' },
  { bank: 'American Express', kind: 'card', names: ['date', 'description', 'card member', 'amount'], sign: 'plus is out' },
  { bank: 'American Express', kind: 'card', names: ['date', 'description', 'amount', 'extended details', 'appears on your statement as'], sign: 'plus is out' },
  { bank: 'Discover', kind: 'card', names: ['trans date', 'post date', 'description', 'amount', 'category'], sign: 'plus is out' },
  { bank: 'Apple Card', kind: 'card', names: ['transaction date', 'clearing date', 'description', 'merchant', 'type', 'amount'], sign: 'plus is out' },
  { bank: 'US Bank', names: ['date', 'transaction', 'name', 'memo', 'amount'], sign: 'minus is out' },
  { bank: 'PNC', kind: 'checking', names: ['date', 'description', 'withdrawals', 'deposits', 'balance'] },
  { bank: 'TD', kind: 'checking', names: ['date', 'bank rtn', 'account number', 'transaction type', 'description', 'debit', 'credit'] },
  { bank: 'Ally', kind: 'checking', names: ['date', 'time', 'amount', 'type', 'description'], sign: 'minus is out' },
  { bank: 'Charles Schwab', kind: 'checking', names: ['date', 'type', 'checknumber', 'description', 'withdrawal', 'deposit', 'runningbalance'] },
  { bank: 'Navy Federal', names: ['posting date', 'transaction date', 'amount', 'credit debit indicator', 'description'], sign: 'type says' },
  { bank: 'USAA', names: ['date', 'description', 'original description', 'category', 'amount', 'status'], sign: 'minus is out' }
];

export const layoutOf = (names: readonly string[]) => LAYOUTS.find((layout) => layout.names.every((name) => names.includes(name)));

/** Wells Fargo writes no names at all: date, amount, a star, the number of a check, description. */
export const WELLS_FARGO: Layout = { bank: 'Wells Fargo', names: [], sign: 'minus is out' };

export const isWellsFargo = (cells: readonly string[]) => cells.length === 5 && cells[2] === '*';

/** The banks that write a short name into a QFX file. */
const SHORT_NAMES: Readonly<Record<string, string>> = {
  'b1': 'Chase', 'chase bank': 'Chase', 'han': 'Bank of America', 'citigroup': 'Citi', 'citibank': 'Citi', 'amex': 'American Express',
  'discover financial services': 'Discover', 'discover card account center': 'Discover', 'usaa federal savings bank': 'USAA'
};

/** The name of a bank as people say it, from what its QFX file says. */
export const bankName = (short: string) => (Object.hasOwn(SHORT_NAMES, short.toLowerCase()) ? SHORT_NAMES[short.toLowerCase()] : short) ?? short;

const BANKS = new Set([...LAYOUTS.map(({ bank }) => bank), ...Object.values(SHORT_NAMES)].filter((bank) => bank !== OWN).map((bank) => bank.toLowerCase()));
/** Whether we write this bank ourselves into the name of a new account. */
export const isBankName = (name: string) => BANKS.has(name.toLowerCase());
