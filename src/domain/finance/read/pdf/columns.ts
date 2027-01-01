import { guessColumns } from '../columns';
import { firstAmounts, lastAmounts, type Amount } from './amounts';
import { dayAt } from './period';
import { cellsOf, type Cell, type PaperRow, type Piece } from './rows';

/** What a column of a printed table holds. `extra` are numbers of the bank and kinds of payment, which are no words of the line. */
export type Role = 'day' | 'booked' | 'words' | 'check' | 'extra' | 'amount' | 'debit' | 'credit' | 'balance' | 'other';

/** A column, and where its name stands. */
export interface Column {
  role: Role;
  x: number;
  right: number;
  /** It stands where its amounts are, and not only its name. */
  isPlaced?: boolean;
  /** Which way its money went is a guess, or depends on whether this is a card. */
  isVague?: boolean;
}

const MONEY_ROLES: ReadonlySet<Role> = new Set(['amount', 'debit', 'credit', 'balance']);

/** What the name of a column says. The first that fits counts. */
const NAMES: ReadonlyArray<[Role, RegExp]> = [
  ['extra', /^(?:ref(?:erence)?|account|acct|card|trace|code)\b.*$|\btype$|\bcategory$/],
  ['check', /\b(?:check|cheque|serial)\b.*(?:number|no|num|#)|^(?:number|check|check or slip)$/],
  ['booked', /\bpost(?:ed|ing)?\b(?! amount)|\bsettle(?:d|ment)?\b/],
  ['day', /\bdate\b|^trans?$/],
  ['balance', /\bbalance\b|\bbal\b/],
  ['amount', /\b(?:debit|withdrawal)s?\b.*\b(?:credit|deposit)s?\b|\b(?:credit|deposit)s?\b.*\b(?:debit|withdrawal)s?\b/],
  ['debit', /\bdebits?\b|\bwithdrawals?\b|\bsubtract(?:ions?|ed)\b|\bmoney out\b|\bpaid out\b|^charges?$/],
  ['credit', /\bcredits?\b|\bdeposits?\b|\badd(?:itions?|ed)\b|\bmoney in\b|\bpaid in\b|^payments?$/],
  ['amount', /\bamount\b|\bamt\b/],
  ['words', /\bdescriptions?\b|\bdetails?\b|\btransactions?\b|\bmerchant\b|\bpayee\b|\bactivity\b|\bexplanation\b/]
];

/** What they say depends on whether the balance is a debt. */
const VAGUE = /\bpayments?\b|\badd(?:itions?|ed)\b|\bsubtract(?:ions?|ed)\b/g;

const plain = (text: string) => text.toLowerCase().replace(/[^a-z#]+/g, ' ').trim();
const roleOf = (text: string): Role => NAMES.find(([, name]) => name.test(plain(text)))?.[0] ?? 'other';

const overlaps = (a: Cell, b: Cell) => a.x < b.right && b.x < a.right;

/** A name together with the words right above it, when it goes over two or three rows: 'Withdrawals' above 'Amount'. */
export function above(rows: readonly PaperRow[], at: number, cell: Cell): string {
  const words: string[] = [];
  for (let up = at - 1; up >= Math.max(0, at - 2); up -= 1) {
    const [row, below] = [rows[up], rows[up + 1]];
    if (!row || !below || row.page !== below.page || below.y - row.y > 1.9 * below.height || lastAmounts(row.words).length) break;
    words.unshift(...row.words.filter((one) => overlaps(one, cell)).map(({ text }) => text));
  }
  return [...words, cell.text].join(' ');
}

/** The cells of a row that can be names. A table can stand beside a box with amounts: then they end with the last name for money. */
function namesIn(row: PaperRow): Cell[] {
  const cells = cellsOf(row);
  if (!lastAmounts(row.words).length) return cells;
  const last = cells.map(({ text }) => /^(?:amount|balance)$/i.test(text)).lastIndexOf(true);
  return roleOf(cells[0]?.text ?? '') === 'day' ? cells.slice(0, last + 1) : [];
}

/** The columns of a table when this row holds their names: a day or words, and money. */
export function columnsIn(rows: readonly PaperRow[], at: number): Column[] | undefined {
  const row = rows[at];
  if (!row || row.words.length > 30 || dayAt(row.words.map(({ text }) => text), 0)) return undefined;
  const cells = namesIn(row);
  if (cells.length < 2 || !cells.some(({ text }) => MONEY_ROLES.has(roleOf(text)))) return undefined;
  const several = cells.filter(({ text }) => roleOf(text) === 'amount').length > 1;
  const columns = cells.map((cell): Column => {
    const alone = roleOf(cell.text);
    const isOpen = alone === 'other' || alone === 'day' || alone === 'check' || (alone === 'amount' && several);
    const text = isOpen ? above(rows, at, cell) : cell.text;
    const role = roleOf(text);
    // a title above the name of the day is no name of a column
    const isVague = (role === 'credit' || role === 'debit') && roleOf(plain(text).replace(VAGUE, ' ')) !== role;
    return { role: alone === 'day' && role !== 'booked' ? 'day' : role, x: cell.x, right: cell.right, ...(isVague ? { isVague } : {}) };
  });
  const has = (...roles: Role[]) => columns.some(({ role }) => roles.includes(role));
  return has('day', 'booked', 'words') && has('amount', 'debit', 'credit', 'balance') ? columns : undefined;
}

/** Whether a table with these columns can hold payments. One with days and balances only cannot. */
export const holdsPayments = (columns: readonly Column[]) =>
  columns.some(({ role }) => role === 'amount' || role === 'debit' || role === 'credit');

/** Whether the amounts stand in front of the words. */
export function isMoneyFirst(columns: readonly Column[]): boolean {
  const words = columns.find(({ role }) => role === 'words');
  const money = columns.filter(({ role }) => MONEY_ROLES.has(role));
  return words !== undefined && money.length > 0 && money.every(({ right }) => right < words.x);
}

/** Where a table ends. Nothing stands behind its last amounts, so a box beside it can be near. */
export function endOf(columns: readonly Column[], height: number): number {
  const last = [...columns].filter(({ role }) => role !== 'other').sort((a, b) => b.right - a.right)[0];
  return last ? last.right + (last.isPlaced ? 1.2 : 2.5) * height : Infinity;
}

/** No sheet has room for as many columns of amounts. */
const MOST_PLACES = 100;

/** Amounts that end at nearly the same place stand in one column. Gives the columns from left to right, or none when they stand all over the paper. */
export function byPlace(amounts: readonly Amount[], height: number): Cell[] {
  const places: Cell[] = [];
  for (const { x, right } of [...amounts].sort((a, b) => a.right - b.right)) {
    const last = places.at(-1);
    if (last && right - last.right < height) {
      last.x = Math.min(last.x, x);
      last.right = right;
    } else places.push({ text: '', x, right });
  }
  return places.length > MOST_PLACES ? [] : places;
}

/** How far apart two things stand beside each other. 0 when one is above the other. */
const apart = (a: Cell | Column | Amount, b: Cell | Column | Amount) => Math.max(0, a.x - b.right, b.x - a.right);

/**
 * The same columns at the places where their amounts really stand. A name can begin far to the left of its numbers, so
 * when there are as many places as names, the first belongs to the first. Else the nearest name counts.
 */
export function placed(columns: readonly Column[], amounts: readonly Amount[], height: number): Column[] {
  const money = columns.filter(({ role }) => MONEY_ROLES.has(role));
  // a number that ends in front of all names of money is a price among the words
  const places = byPlace(amounts, height).filter(({ right }) => money.some(({ x }) => x < right));
  if (!places.length) return [...columns];
  const nearest = (place: Cell) => columns.reduce<Column | undefined>((best, column) => {
    if (column.role === 'words' || column.role === 'day' || column.role === 'booked') return best;
    const [far, near] = [apart(place, column), best ? apart(place, best) : Infinity];
    return far < near || (far === near && best && Math.abs(place.right - column.right) < Math.abs(place.right - best.right)) ? column : best;
  }, undefined);
  const named = places.length === money.length ? money : places.map(nearest);
  return [
    ...columns.filter((column) => !MONEY_ROLES.has(column.role)),
    ...places.flatMap(({ x, right }, at) => (named[at] ? [{ ...named[at], x, right, isPlaced: true }] : []))
  ];
}

/** What the column holds that an amount stands in. The end of a number counts, because numbers end below each other. */
export function roleAt(columns: readonly Column[], { right }: Amount): Role | undefined {
  const inside = columns.filter((column) => MONEY_ROLES.has(column.role) && right > column.x && right < column.right + 1);
  return inside.sort((a, b) => a.right - b.right)[0]?.role;
}

interface Line {
  words: readonly Piece[];
  amounts: readonly Amount[];
}

/** The rows with amounts, and the places where those stand. */
function amountsOf(rows: readonly PaperRow[]): { lines: Line[]; places: Cell[] } {
  const lines = rows.map(({ words }) => ({ words, amounts: lastAmounts(words) })).filter(({ amounts }) => amounts.length);
  return { lines, places: byPlace(lines.flatMap(({ amounts }) => amounts), rows[0]?.height ?? 0) };
}

/** The columns of a paper where each payment has one amount, wherever it stands. Nothing when many rows have two. */
export function singleColumns(rows: readonly PaperRow[]): Column[] {
  const { lines, places } = amountsOf(rows);
  const isSingle = lines.filter(({ amounts }) => amounts.length > 1).length <= lines.length / 5;
  return isSingle ? places.map(({ x, right }) => ({ role: 'amount', x, right, isPlaced: true })) : [];
}

/** The columns of a paper where most amounts stand in front of the words. `rows` are its lines without their days. */
export function frontColumns(rows: ReadonlyArray<readonly Piece[]>): Column[] | undefined {
  const lines = rows.flatMap((words) => {
    const amounts = firstAmounts(words);
    const said = words[amounts.at(-1)?.to ?? 0];
    return amounts.length === 1 && said && /\p{L}/u.test(said.text) ? [{ amount: amounts[0]!, x: said.x }] : [];
  });
  if (!lines.length || lines.length < rows.length / 2) return undefined;
  const [x, right] = [Math.min(...lines.map((line) => line.x)), Math.max(...lines.map(({ amount }) => amount.right))];
  return right < x ? [{ role: 'amount', x: Math.min(...lines.map(({ amount }) => amount.x)), right, isPlaced: true }, { role: 'words', x, right: x + 1 }] : undefined;
}

/** The columns of a table without names, by what stands in them. `rows` are its lines: a day, some words, amounts. */
export function guessedColumns(rows: readonly PaperRow[]): Column[] {
  const { lines, places } = amountsOf(rows);
  const table = lines.map(({ words, amounts }, row) => ({
    row,
    cells: ['01/01/2026', words.slice(0, amounts[0]?.from).map(({ text }) => text).join(' '), ...places.map((place) => {
      const amount = amounts.find(({ right }) => right <= place.right && right > place.x);
      return amount ? (amount.cents / 100).toFixed(2) : '';
    })]
  }));
  const found = guessColumns(table);
  return (['amount', 'debit', 'credit', 'balance'] as const).flatMap((role) => {
    const place = found[role] === undefined ? undefined : places[found[role] - 2];
    return place ? [{ role, x: place.x, right: place.right, isPlaced: true, isVague: true }] : [];
  });
}
