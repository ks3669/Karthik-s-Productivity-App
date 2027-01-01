import type { Cents, Day, FileAccount, FileProblem, StatementFile, StatementLine } from '../../types';
import { formatOf, LONGEST_WORDS, MOST_LINES, oldestFirst, oneLine, severalAccounts, TOO_LONG } from '../lines';
import { CANNOT_TELL, isTurned } from '../sign';
import { entriesOf, type How } from './entries';
import { balancesOf, factsOf, type Facts, type Named } from './facts';
import { fullDay, periodOf, type Period } from './period';
import { rowsOf, type Page, type PaperRow } from './rows';
import { likelySigns, readingsOf, type Paid, type Reading } from './signs';

export type { Page, Piece } from './rows';

/**
 * Whether the lines of a PDF are right, by what the statement says itself: what was there at the start and all lines
 * together have to give what is there at the end.
 *  - `no balance`: it names no start or no end.
 *  - `other balance`: they do not fit. `off` is by how much.
 *  - `unclear`: they fit, but something else does not, like the balance beside a line. Two mistakes can hide each other.
 */
export type Check =
  | { fits: true; start: Cents; end: Cents }
  | { fits: false; why: 'no balance' | 'unclear' }
  | { fits: false; why: 'other balance'; off: Cents };

/** A statement that was read from a PDF. */
export interface PrintedFile extends StatementFile {
  check: Check;
}

const INSTEAD = 'Download the statement as CSV or QFX from your bank\'s site instead.';
const SCANNED = `This PDF is a picture of paper, without words that can be read. ${INSTEAD}`;
const NOTHING = `No payments were found in this PDF. ${INSTEAD}`;
const NO_YEAR = `This PDF does not clearly say which year its payments are from. ${INSTEAD}`;

/** A page with fewer letters than this is a picture with a stamp on it. */
const FEWEST_LETTERS = 30;

/** A row that is not among the lines. `cents` is there when it has an amount. */
type LeftOut = StatementFile['skipped'][number] & { cents?: Cents };

/** One way to read the rows, before the signs are known. */
interface Attempt {
  entries: Paid[];
  days: Day[];
  skipped: LeftOut[];
}

const wordsOf = (description: string) => oneLine(description).slice(0, 40);

/** The payments with their days, and what had to be left out. Nothing when the paper does not say the year. */
function attempt(rows: readonly PaperRow[], how: How): Attempt | 'no year' {
  const found = entriesOf(rows, how);
  const paid = found.filter((entry): entry is Paid => entry.amount !== undefined);
  const period = periodOf(rows, paid.map(({ day }) => day));
  if (!period && paid.some(({ day }) => day.year === undefined)) return 'no year';
  const result: Attempt = { entries: [], days: [], skipped: [] };
  for (const entry of found) {
    const day = dayOf(entry, period);
    const { amount, page, description, rows: [row = 0] } = entry;
    const why = !amount ? 'has no amount.' : !day ? 'has a day outside of the time of this statement.' : '';
    if (why) result.skipped.push({ row: row + 1, why: `Page ${page}: "${wordsOf(description)}" ${why}`, ...(amount ? { cents: amount.cents } : {}) });
    else if (amount?.cents && day) {
      result.entries.push({ ...entry, amount });
      result.days.push(day);
    }
  }
  return result;
}

const isFee = ({ description }: Pick<Paid, 'description'>) => /\b(?:interest|fees?)\b/i.test(description);

/** The interest of a month often stands there without a day. It is taken when the month ends. */
const dayOf = (entry: Pick<Paid, 'isUndated' | 'description' | 'day'>, period: Period | undefined) =>
  (entry.isUndated && period && isFee(entry) ? period.to : fullDay(entry.day, period));

/** A reading, and how far its lines are from what the paper says. */
interface Tried {
  attempt: Attempt;
  reading: Reading;
  check: Check;
}

const sumOf = (amounts: readonly Cents[]) => amounts.reduce((sum, cents) => sum + cents, 0);

interface Balances {
  starts: Named[];
  ends: Named[];
}

/** Whether every balance that stands beside a line is the start with all lines up to there. The newest line can also come first. */
function fitsBeside(entries: readonly Paid[], { amounts, isCard }: Reading, start: Cents): boolean {
  const fits = (order: readonly number[]) => {
    let now = start;
    return order.every((at) => {
      now += (amounts[at] ?? 0) * (isCard ? -1 : 1);
      const beside = entries[at]?.balance;
      return !beside || beside.cents === now;
    });
  };
  const order = entries.map((_, at) => at);
  return fits(order) || fits([...order].reverse());
}

/** Compares the lines with every start and every end that the paper names, and gives the one that fits, or else the nearest. */
function checkOf(entries: readonly Paid[], reading: Reading, { starts, ends }: Balances): Check {
  const sum = sumOf(reading.amounts) * (reading.isCard ? -1 : 1);
  let off = Infinity;
  for (const start of starts) {
    for (const end of ends) {
      const now = Math.abs(start.cents + sum - end.cents);
      if (now === 0) {
        return fitsBeside(entries, reading, start.cents) ? { fits: true, start: start.cents, end: end.cents } : { fits: false, why: 'unclear' };
      }
      off = Math.min(off, now);
    }
  }
  return off === Infinity ? { fits: false, why: 'no balance' } : { fits: false, why: 'other balance', off };
}

/**
 * How many accounts the lines belong to. Each start of an account begins a new group of lines, and when every group fits
 * to a start and an end of its own, they are accounts of their own. Months of one account go on where the last one ended.
 */
function accountsIn(entries: readonly Paid[], { amounts, isCard }: Reading, { starts, ends }: Balances): number {
  const groups: Array<{ start: Cents; sum: Cents }> = [];
  entries.forEach(({ rows: [row = 0] }, at) => {
    const start = starts.filter((one) => one.row < row).at(-1)?.cents;
    if (start === undefined) return;
    if (groups.at(-1)?.start !== start) groups.push({ start, sum: 0 });
    const group = groups.at(-1);
    if (group) group.sum += (amounts[at] ?? 0) * (isCard ? -1 : 1);
  });
  const fits = groups.every(({ start, sum }) => ends.some(({ cents }) => cents === start + sum));
  const goesOn = groups.every(({ start }, at) => at === 0 || start === (groups[at - 1]?.start ?? 0) + (groups[at - 1]?.sum ?? 0));
  return groups.length > 1 && fits && !goesOn ? groups.length : 1;
}

const linesOf = ({ entries, days }: Attempt, amounts: ReadonlyArray<Cents | undefined>, isCard: boolean): StatementLine[] =>
  entries.flatMap(({ description, checkNumber, balance }, at) => {
    const [amount, date] = [amounts[at], days[at]];
    if (amount === undefined || date === undefined) return [];
    return [{
      date, description: oneLine(description.slice(0, LONGEST_WORDS)), amount, ...(checkNumber ? { checkNumber } : {}),
      // on a card it is what somebody owes, and not what is left
      ...(balance && !isCard ? { balance: balance.cents } : {})
    }];
  });

const isSame = (a: Reading, b: Reading) => a.amounts.every((cents, at) => cents === b.amounts[at]);

/**
 * Tries the lines with every meaning their signs can have, and gives the one that the balances prove. When two of them
 * fit and do not say the same about each line, nothing is proven.
 */
function proven(one: Attempt, account: FileAccount, balances: Balances): Tried | { accounts: number } | undefined {
  const fitting: Tried[] = [];
  for (const reading of readingsOf(one.entries, account.kind, balances.starts)) {
    if (isTurned(linesOf(one, reading.amounts, reading.isCard))) continue;
    const accounts = accountsIn(one.entries, reading, balances);
    if (accounts > 1) return { accounts };
    const check = checkOf(one.entries, reading, balances);
    if (check.fits) fitting.push({ attempt: one, reading, check });
  }
  const [first] = fitting;
  return first && fitting.every(({ reading }) => isSame(reading, first.reading)) ? first : undefined;
}

/** An attempt together with what the rest of the paper says. */
interface Known {
  attempt: Attempt;
  facts: Facts;
  balances: Balances;
}

/** The rows of payments are taken out first: they name other banks, and a shop can be called New Balance. */
function knownFor(one: Attempt, rows: readonly PaperRow[]): Known {
  const used = new Set(one.entries.flatMap((entry) => entry.rows));
  const rest = rows.map((row, at) => (used.has(at) ? { ...row, words: [], text: '' } : row));
  const facts = factsOf(rest);
  return { attempt: one, facts, balances: balancesOf(rest, facts.account.kind === 'card') };
}

/** The same attempt with only some of its payments. The others are named as left out. */
function only(one: Attempt, isIn: (entry: Paid) => boolean): Attempt {
  const kept = one.entries.map(isIn);
  const without = one.entries.filter((_, at) => !kept[at])
    .map(({ page, description, amount: { cents }, rows: [row = 0] }) => ({ row: row + 1, why: `Page ${page}: "${wordsOf(description)}" has no day.`, cents }));
  return { entries: one.entries.filter((_, at) => kept[at]), days: one.days.filter((_, at) => kept[at]), skipped: [...one.skipped, ...without] };
}

/** Rows without a day can be payments or sums. So it is tried without them, with fees and interest, and with all. The balances choose. */
function withAndWithout(one: Attempt): Attempt[] {
  const undated = one.entries.filter(({ isUndated }) => isUndated);
  const fees = undated.filter(isFee).length;
  return [
    ...(undated.length ? [only(one, ({ isUndated }) => !isUndated)] : []),
    ...(fees && fees < undated.length ? [only(one, (entry) => !entry.isUndated || isFee(entry))] : []),
    one
  ];
}

/** More sums than these are not counted. Then the rows are named, which is never wrong. */
const MOST_SUMS = 4_000;

/**
 * The rows that the balances cannot miss: a fee and its refund are worth nothing together, so the end is right without
 * them. Any other row that is left out while the balances fit is no payment, and nobody has to hear of it.
 */
function unnoticed(skipped: readonly LeftOut[]): LeftOut[] {
  const paid = skipped.filter(({ cents }) => cents);
  let sums = new Set([0]);
  for (const { cents = 0 } of paid) {
    // what is left out may have lost its sign, so both are tried
    const more = [...sums].flatMap((sum) => [sum + cents, sum - cents]);
    if (more.includes(0) || more.length > MOST_SUMS) return paid;
    sums = new Set([...sums, ...more]);
  }
  return [];
}

function finished({ attempt: one, facts: { account } }: Known, amounts: ReadonlyArray<Cents | undefined>, isCard: boolean, check: Check): PrintedFile {
  const unclear = one.entries.flatMap(({ page, description, rows: [row = 0] }, at) =>
    (amounts[at] === undefined ? [{ row: row + 1, why: `Page ${page}: "${wordsOf(description)}" does not show if it is money in or money out.` }] : []));
  return {
    format: formatOf(account, 'PDF'), account, lines: oldestFirst(linesOf(one, amounts, isCard)),
    skipped: (check.fits ? unnoticed(one.skipped) : [...one.skipped, ...unclear])
      .map(({ row, why }) => ({ row, why })).sort((a, b) => a.row - b.row),
    check
  };
}

/** The lines as they most likely are, when nothing on the paper proves them. Nobody takes them for checked: `check` says so. */
function unproven(known: Known): { file: PrintedFile; off: number } | FileProblem {
  const { attempt: { entries }, facts: { account: { kind } }, balances } = known;
  const signs = likelySigns(entries, kind);
  if ('problem' in signs) return signs;
  const amounts = signs.map((cents) => cents ?? 0);
  const isSure = signs.every((cents) => cents !== undefined);
  const checks = (kind ? [kind === 'card'] : [false, true]).map((isCard) => ({ isCard, check: checkOf(entries, { amounts, isCard }, balances) }));
  const [best] = checks.sort((a, b) => offOf(a.check) - offOf(b.check));
  if (!best) return { problem: CANNOT_TELL };
  // without a kind the words gave the signs, and here the balances agree with them
  const check: Check = best.check.fits && !(isSure && !kind) ? { fits: false, why: 'unclear' } : best.check;
  return { file: finished(known, signs, best.isCard, check), off: offOf(best.check) };
}

const offOf = (check: Check) => (check.fits || check.why === 'unclear' ? 0 : check.why === 'other balance' ? check.off : Infinity);

const distinct = (named: readonly Named[]) => new Set(named.map(({ cents }) => cents)).size;
/** Several account numbers, each with its own start and end, and lines that fit to none of them. */
const holdsSeveral = ({ facts: { account, numbers }, balances: { starts, ends } }: Known) =>
  account.kind !== 'card' && numbers > 1 && distinct(starts) > 1 && distinct(ends) > 1;

/** What makes a paper unreadable before its lines are looked at. */
function problemOf(rows: readonly PaperRow[]): string | undefined {
  const text = rows.map((row) => row.text).join('\n');
  if (text.replace(/[^\p{L}\d]/gu, '').length < FEWEST_LETTERS) return SCANNED;
  const other = /[\u20ac\u00a3\u00a5\u20b9](?=\s?\d)/.exec(text)?.[0];
  return other && !text.includes('$') ? `The amounts in this file are in ${other}. Finance only counts US dollars.` : undefined;
}

/**
 * Reads the words of a PDF as a statement. The columns are looked for in several ways, by their names first. Of all that
 * comes out, only what the balances of the statement prove is called checked.
 */
export function readPages(pages: readonly Page[]): PrintedFile | FileProblem {
  const rows = rowsOf(pages);
  const problem = problemOf(rows);
  if (problem) return { problem };
  const attempts = (['names', 'places', 'single'] as const).map((how) => attempt(rows, how));
  const read = attempts.filter((one) => one !== 'no year').filter(({ entries }) => entries.length);
  if (!read.length) return { problem: attempts.includes('no year') ? NO_YEAR : NOTHING };
  if (read.some(({ entries }) => entries.length > MOST_LINES)) return { problem: TOO_LONG };
  const all = read.flatMap(withAndWithout).filter(({ entries }) => entries.length).map((one) => knownFor(one, rows));
  for (const known of all) {
    const found = proven(known.attempt, known.facts.account, known.balances);
    if (!found) continue;
    if ('accounts' in found) return { problem: severalAccounts(found.accounts) };
    return finished(known, found.reading.amounts, found.reading.isCard, found.check);
  }
  const several = all.find(holdsSeveral);
  if (several) return { problem: severalAccounts(several.facts.numbers) };
  return nearest(all);
}

/** Of several attempts that prove nothing: the one that is nearest to the balances, and then the one with more lines. */
function nearest(all: readonly Known[]): PrintedFile | FileProblem {
  let best: { file: PrintedFile; off: number } | undefined;
  let problem: FileProblem | undefined;
  for (const known of all) {
    const one = unproven(known);
    if ('problem' in one) problem ??= one;
    else if (!best || one.off < best.off || (one.off === best.off && one.file.lines.length > best.file.lines.length)) best = one;
  }
  return best?.file.lines.length ? best.file : problem ?? { problem: NOTHING };
}
