import type { Cents, Day, FileProblem, StatementFile, StatementLine } from '../../types';
import { formatOf, LONGEST_WORDS, MOST_LINES, oldestFirst, oneLine, severalAccounts, TOO_LONG } from '../lines';
import { CANNOT_TELL, isTurned } from '../sign';
import { entriesOf, type How } from './entries';
import { balancesOf, factsOf, type Facts, type Named } from './facts';
import { fullDay, periodOf, type Period } from './period';
import { rowsOf, type Page, type PaperRow } from './rows';
import { accountsNamed } from './several';
import { likelySigns, readingsOf, type Paid, type Reading } from './signs';
import { SUM } from './titles';

export { lettersOf, MOST_LETTERS } from './rows';
export type { Page, Piece } from './rows';

/**
 * Whether the lines of a PDF are right, by what the statement says itself: what was there at the start and all lines
 * together have to give what is there at the end.
 *  - `no balance`: it names no start or no end.
 *  - `other balance`: they do not fit. `off` is by how much.
 *  - `unclear`: they fit, but something else does not, like the balance beside a line. Two mistakes can hide each other.
 *  - `no kind`: they fit, but they would fit as well with money in and money out the wrong way round, because the paper does
 *    not clearly say if it is a card or an account.
 */
export type Check =
  | { fits: true; start: Cents; end: Cents }
  | { fits: false; why: 'no balance' | 'unclear' | 'no kind' }
  | { fits: false; why: 'other balance'; off: Cents };

/** A statement that was read from a PDF. */
export interface PrintedFile extends StatementFile {
  check: Check;
}

const INSTEAD = 'Download the statement as CSV or QFX from your bank\'s site instead.';
const SCANNED = `This PDF is a picture of paper, without words that can be read. ${INSTEAD}`;
const NOTHING = `No payments were found in this PDF. ${INSTEAD}`;
const NO_YEAR = `This PDF does not clearly say which year its payments are from. ${INSTEAD}`;

const TOO_MUCH = `This PDF holds more text than a statement does. ${INSTEAD}`;
const UNREAD = `This PDF could not be read. ${INSTEAD}`;

/** A page with fewer letters than this is a picture with a stamp on it. */
const FEWEST_LETTERS = 30;

/** A row that is not among the lines. `cents` is there when it has an amount. */
type LeftOut = StatementFile['skipped'][number] & { cents?: Cents };

/** One way to read the rows, before the signs are known. */
interface Attempt {
  entries: Paid[];
  days: Day[];
  skipped: LeftOut[];
  /** The amounts of rows with a day that were not understood, each list from rows that follow each other. */
  open: Cents[][];
}

/** An amount within other words. */
const AMOUNT = /(?:\d[\d,]*)?\.\d{2}\b/g;
const amountsOf = (text: string): Cents[] => (text.match(AMOUNT) ?? []).map((amount) => Math.round(Number(amount.replace(/,/g, '')) * 100));

const wordsOf = (description: string) => oneLine(description).slice(0, 40);

/** The payments with their days, and what had to be left out. Nothing when the paper does not say the year. */
function attempt(rows: readonly PaperRow[], how: How): Attempt | 'no year' {
  const found = entriesOf(rows, how);
  const paid = found.filter((entry): entry is Paid => entry.amount !== undefined);
  const period = periodOf(rows, paid.map(({ day }) => day));
  if (!period && paid.some(({ day }) => day.year === undefined)) return 'no year';
  const result: Attempt = { entries: [], days: [], skipped: [], open: [] };
  let isNext = false;
  for (const entry of found) {
    const day = dayOf(entry, period);
    const { amount, page, description, rows: [row = 0] } = entry;
    const open = amount ? [] : amountsOf(description);
    if (open.length && isNext) result.open.at(-1)?.push(...open);
    else if (open.length) result.open.push(open);
    isNext = open.length > 0;
    const why = open.length ? 'was not understood.' : !amount ? 'has no amount.' : !day ? 'has a day outside of the time of this statement.' : '';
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

/**
 * Whether one of the lines can be the sum of rows that were not understood. It is worth as much as they are, so the
 * balances fit, and nobody would hear that the lines themselves are missing.
 */
const canHideRows = ({ entries, open }: Attempt): boolean => open.length > 0 && entries.some((entry) =>
  (entry.isUndated && !isFee(entry)) || SUM.test(entry.description)
  || open.some((amounts) => amounts.length > 1 && sumOf(amounts) === Math.abs(entry.amount.cents)));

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

/**
 * Whether these two balances are the ones of the whole paper. A start that is also an end is one between two months, or the
 * one of an account where nothing happened. When the others are more than one start and one end, two statements are in the
 * PDF, and then the lines of one of them fit while those of the other are missing.
 */
function isWhole({ starts, ends }: Balances, start: Cents, end: Cents): boolean {
  const [from, to] = [new Set(starts.map(({ cents }) => cents)), new Set(ends.map(({ cents }) => cents))];
  const [first, last] = [[...from].filter((cents) => !to.has(cents)), [...to].filter((cents) => !from.has(cents))];
  return !(first.length > 1 && last.length > 1) && (!first.length || first.includes(start)) && (!last.length || last.includes(end));
}

/** Compares the lines with every start and every end that the paper names, and gives the one that fits, or else the nearest. */
function checkOf(entries: readonly Paid[], reading: Reading, balances: Balances): Check {
  const sum = sumOf(reading.amounts) * (reading.isCard ? -1 : 1);
  let off = Infinity;
  for (const { cents: start } of balances.starts) {
    for (const { cents: end } of balances.ends) {
      const now = Math.abs(start + sum - end);
      if (now === 0 && fitsBeside(entries, reading, start) && isWhole(balances, start, end)) return { fits: true, start, end };
      off = Math.min(off, now);
    }
  }
  if (off === 0) return { fits: false, why: 'unclear' };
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

/** An attempt together with what the rest of the paper says. */
interface Known {
  attempt: Attempt;
  facts: Facts;
  balances: Balances;
  /** How many accounts the lines belong to, by the names above them. */
  named: ReturnType<typeof accountsNamed>;
}

/** The rows of payments are taken out first: they name other banks, and a shop can be called New Balance. */
function knownFor(one: Attempt, rows: readonly PaperRow[]): Known {
  const used = new Set(one.entries.flatMap((entry) => entry.rows));
  const rest = rows.map((row, at) => (used.has(at) ? { ...row, words: [], text: '' } : row));
  const facts = factsOf(rest);
  const isCard = facts.sure === 'card';
  return {
    attempt: one, facts, balances: balancesOf(rest, isCard),
    named: isCard ? { many: 1, isOpen: false } : accountsNamed(rest, new Set(one.entries.map(({ rows: [row = 0] }) => row)))
  };
}

/**
 * Tries the lines with every meaning their signs can have, and gives the one that the balances prove. When two of them
 * fit and do not say the same about each line, nothing is proven. How many accounts there are is asked before that.
 */
function proven({ attempt: one, facts, balances, named }: Known): Tried | { accounts: number } | undefined {
  const { entries } = one;
  const printed = accountsIn(entries, { amounts: entries.map(({ amount }) => amount.cents), isCard: false }, balances);
  if (Math.max(named.many, printed) > 1) return { accounts: Math.max(named.many, printed) };
  // with two numbers the balance can be the one of both together
  if (named.isOpen || canHideRows(one) || (facts.sure !== 'card' && facts.numbers > 1)) return undefined;
  const fitting: Tried[] = [];
  for (const reading of readingsOf(entries, facts, balances.starts)) {
    if (isTurned(linesOf(one, reading.amounts, reading.isCard))) continue;
    const accounts = accountsIn(entries, reading, balances);
    if (accounts > 1) return { accounts };
    const check = checkOf(entries, reading, balances);
    if (check.fits) fitting.push({ attempt: one, reading, check });
  }
  const [first] = fitting;
  return first && fitting.every(({ reading }) => isSame(reading, first.reading)) ? first : undefined;
}

/** The same attempt with only some of its payments. The others are named as left out. */
function only(one: Attempt, isIn: (entry: Paid) => boolean): Attempt {
  const kept = one.entries.map(isIn);
  const without = one.entries.filter((_, at) => !kept[at])
    .map(({ page, description, amount: { cents }, rows: [row = 0] }) => ({ row: row + 1, why: `Page ${page}: "${wordsOf(description)}" has no day.`, cents }));
  return { ...one, entries: one.entries.filter((_, at) => kept[at]), days: one.days.filter((_, at) => kept[at]), skipped: [...one.skipped, ...without] };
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

function finished({ attempt: one, facts }: Known, amounts: ReadonlyArray<Cents | undefined>, isCard: boolean, check: Check): PrintedFile {
  const isKnown = check.fits || facts.sure !== undefined;
  const account = { ...facts.account, ...(isKnown ? { kind: isCard ? 'card' as const : facts.called } : {}) };
  const unclear = one.entries.flatMap(({ page, description, rows: [row = 0] }, at) =>
    (amounts[at] === undefined ? [{ row: row + 1, why: `Page ${page}: "${wordsOf(description)}" does not show if it is money in or money out.` }] : []));
  return {
    format: formatOf(account, 'PDF'), account, lines: oldestFirst(linesOf(one, amounts, isCard || !isKnown)),
    skipped: (check.fits ? unnoticed(one.skipped) : [...one.skipped, ...unclear])
      .map(({ row, why }) => ({ row, why })).sort((a, b) => a.row - b.row),
    check
  };
}

/** The lines as they most likely are, when nothing on the paper proves them. They are never called checked. */
function unproven(known: Known): { file: PrintedFile; off: number } | FileProblem {
  const { attempt: one, facts: { sure, called, numbers }, balances, named } = known;
  const { entries } = one;
  const signs = likelySigns(entries, sure === 'card' ? sure : sure && called);
  if ('problem' in signs) return signs;
  const amounts = signs.map((cents) => cents ?? 0);
  const checks = (sure ? [sure === 'card'] : [false, true]).map((isCard) => ({ isCard, check: checkOf(entries, { amounts, isCard }, balances) }));
  const [best] = checks.sort((a, b) => offOf(a.check) - offOf(b.check));
  if (!best) return { problem: CANNOT_TELL };
  const check: Check = offOf(best.check) ? best.check : { fits: false, why: sure || named.isOpen || numbers > 1 || canHideRows(one) ? 'unclear' : 'no kind' };
  return { file: finished(known, signs, best.isCard, check), off: offOf(best.check) };
}

const offOf = (check: Check) => (check.fits ? 0 : check.why === 'other balance' ? check.off : check.why === 'no balance' ? Infinity : 0);

const distinct = (named: readonly Named[]) => new Set(named.map(({ cents }) => cents)).size;
/** Several account numbers, each with its own start and end, and lines that fit to none of them. */
const holdsSeveral = ({ facts: { sure, numbers }, balances: { starts, ends } }: Known) =>
  sure !== 'card' && numbers > 1 && distinct(starts) > 1 && distinct(ends) > 1;

/** What makes a paper unreadable before its lines are looked at. */
function problemOf(rows: readonly PaperRow[]): string | undefined {
  const text = rows.map((row) => row.text).join('\n');
  if (text.replace(/[^\p{L}\d]/gu, '').length < FEWEST_LETTERS) return SCANNED;
  const other = /[\u20ac\u00a3\u00a5\u20b9](?=\s?\d)/.exec(text)?.[0];
  return other && !text.includes('$') ? `The amounts in this file are in ${other}. Finance only counts US dollars.` : undefined;
}

/**
 * Reads the words of a PDF as a statement. The columns are looked for in several ways, by their names first. Of all that
 * comes out, only what the balances of the statement prove is called checked. It never throws.
 */
export function readPages(pages: readonly Page[]): PrintedFile | FileProblem {
  try {
    const rows = rowsOf(pages);
    return rows ? readRows(rows) : { problem: TOO_MUCH };
  } catch {
    return { problem: UNREAD };
  }
}

function readRows(rows: readonly PaperRow[]): PrintedFile | FileProblem {
  const problem = problemOf(rows);
  if (problem) return { problem };
  const attempts = (['names', 'places', 'single'] as const).map((how) => attempt(rows, how));
  const read = attempts.filter((one) => one !== 'no year').filter(({ entries }) => entries.length);
  if (!read.length) return { problem: attempts.includes('no year') ? NO_YEAR : NOTHING };
  if (read.some(({ entries }) => entries.length > MOST_LINES)) return { problem: TOO_LONG };
  const all = read.flatMap(withAndWithout).filter(({ entries }) => entries.length).map((one) => knownFor(one, rows));
  for (const known of all) {
    const found = proven(known);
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
