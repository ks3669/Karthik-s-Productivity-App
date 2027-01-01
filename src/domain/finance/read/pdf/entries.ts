import { amountsIn, lastAmounts, type Amount } from './amounts';
import { columnsIn, guessedColumns, holdsPayments, placed, roleAt, type Column } from './columns';
import { dayAt, type Written } from './period';
import { gapBefore, isWide, type PaperRow, type Piece } from './rows';

export type Way = 'in' | 'out';

/** What the paper has about one payment. Which way the money went may still be open. */
export interface Entry {
  page: number;
  /** The rows of the paper it was read from, counted from 0. */
  rows: number[];
  day: Written;
  description: string;
  amount?: Amount;
  /** The column of the amount, when the table has one for each way. */
  column?: Way;
  /** What the title of this part of the statement says: 'Withdrawals'. */
  way?: Way;
  balance?: Amount;
  checkNumber?: string;
  /** The row has no day of its own. It counts only when the balances say that it has to. */
  isUndated?: boolean;
}

/** A row that begins with a day. */
interface Dated {
  day: Written;
  /** The first word behind the days. */
  from: number;
  /** A number in front of the day, like the one of a check. */
  number?: string;
}

const textsOf = (words: readonly Piece[]) => words.map(({ text }) => text);

/** The day at the front of a row. A number of the bank can stand before it. */
function firstDay(texts: readonly string[]): (ReturnType<typeof dayAt> & { number?: string }) | undefined {
  const at = dayAt(texts, 0) ? 0 : /^[\d*#-]{2,}$/.test(texts[0] ?? '') ? 1 : -1;
  const first = at < 0 ? undefined : dayAt(texts, at);
  return first && { ...first, ...(at ? { number: texts[0] } : {}) };
}

/**
 * Where the second day of each row stands, when the paper has two: the day somebody paid and the day the bank booked it.
 * Only when most rows have one at the same place. 'MAY 5 TAQUERIA' is a name.
 */
function secondDayOf(rows: readonly PaperRow[]): number | undefined {
  const places = new Map<number, number>();
  let many = 0;
  for (const { words } of rows) {
    const texts = textsOf(words);
    const first = firstDay(texts);
    if (!first) continue;
    many += 1;
    const x = dayAt(texts, first.to) ? words[first.to]?.x : undefined;
    if (x !== undefined) places.set(Math.round(x), (places.get(Math.round(x)) ?? 0) + 1);
  }
  return [...places].find(([, count]) => count >= 0.6 * many)?.[0];
}

/** What a row begins with. Of two days the one counts on which the bank booked it, and that is the second one unless the table says so. */
function datedRow({ words }: PaperRow, columns: readonly Column[], secondX?: number): Dated | undefined {
  const texts = textsOf(words);
  const first = firstDay(texts);
  if (!first) return undefined;
  const number = first.number === undefined ? {} : { number: first.number };
  const isSecond = secondX !== undefined && Math.abs((words[first.to]?.x ?? Infinity) - secondX) < 4;
  const second = isSecond ? dayAt(texts, first.to) : undefined;
  if (!second) return { day: first.day, from: first.to, ...number };
  const isBookedFirst = columns.find(({ role }) => role === 'day' || role === 'booked')?.role === 'booked';
  return { day: isBookedFirst ? first.day : second.day, from: second.to, ...number };
}

/** The words of a row that describe the payment, and the number of its check. Numbers of the bank in columns of their own are left out. */
function describe(words: readonly Piece[], columns: readonly Column[]): { words: string[]; checkNumber?: string } {
  // from right to left, so the first one that begins before a word is its column
  const texts = columns.filter(({ role }) => !['amount', 'debit', 'credit', 'balance'].includes(role)).sort((a, b) => b.x - a.x);
  const kept: string[] = [];
  let checkNumber: string | undefined;
  let role: Column['role'] = 'words';
  words.forEach((word, at) => {
    // a new column begins only behind a gap, because long words run on below the next name
    if (at === 0 || isWide(gapBefore(words, at), word.height)) role = texts.find(({ x }) => x <= word.x + 3)?.role ?? 'words';
    if (role === 'check' && /^#?\d+\*?$/.test(word.text)) checkNumber = word.text.replace(/\D/g, '');
    else if (role !== 'extra') kept.push(word.text);
  });
  return { words: kept, ...(checkNumber ? { checkNumber } : {}) };
}

const IN = /\bdeposits\b|\badditions\b|\bcredits\b|\bmoney in\b|\bpayments?\b|\brefunds\b|\breturns\b|\binterest (?:earned|paid)\b/;
const OUT = /\bwithdrawals\b|\bsubtractions\b|\bdebits\b|\bchecks\b|\bpurchases?\b|\bcharges?\b|\bcharged\b|\bfees?\b|\bcash advances?\b|\bbalance transfers\b|\bmoney out\b/;
/** Paid from an account. On the paper of a card, a payment without such a word comes in. */
const PAID = /\b(?:electronic|bill|online|other) payments?\b/;
/** A list of days and balances, or of rates. None of its rows is a payment. */
const NO_PAYMENTS = /\bdaily\b.*\bbalances?\b|\bbalances? by (?:day|date)\b|\binterest (?:charge |rate )?(?:calculation|summary)\b|\byear[- ]to[- ]date\b|\bupcoming\b|\bscheduled\b|\bpending\b/;
/** A title that says nothing about the way, so the one of an older title ends here. */
const ANY_WAY = /\b(?:transactions?|activity|history)\b/;
/** A title is short. Anything longer is a sentence. */
const LONGEST_TITLE = 12;

/** What a title says about the rows below it. Nothing when it names both ways, or none. */
function wayOfTitle(words: string): Way | undefined {
  const isPaid = PAID.test(words);
  const out = OUT.test(words) || isPaid;
  const into = IN.test(isPaid ? words.replace(PAID, ' ') : words);
  return out === into ? undefined : out ? 'out' : 'in';
}

/** A row that is a balance and nothing else. 'NEW BALANCE BOSTON' is a shop. */
const BALANCE = /^(?:(?:beginning|opening|starting|previous|prior|last|ending|closing|new|current)\s+(?:statement\s+|account\s+|daily\s+)?)?balance(?:\s+(?:brought\s+|carried\s+)?forward)?(?:\s+(?:on|as of|at|for|from|this|last)\b.*)?[\s.:]*$/i;
const TOTAL = /^(?:grand |sub)?totals?\b|\btotals?:?$/i;
/** What the paper says about itself between its rows. */
const PAPER = /^\W*(?:continued|page \d+)\b/i;

const CHECK = /^#?\d{2,10}[*^]?$/;

/** Checks can stand side by side: number, day, amount, or day, number, amount. A star says that some are missing in between. */
function checksIn({ words, page }: PaperRow, at: number): Entry[] {
  const texts = textsOf(words);
  const amounts = amountsIn(words);
  const found: Entry[] = [];
  for (let word = 0; word < words.length;) {
    const isNumberFirst = CHECK.test(texts[word] ?? '');
    const day = dayAt(texts, isNumberFirst ? word + 1 : word);
    const number = (isNumberFirst ? texts[word] : texts[day?.to ?? -1]) ?? '';
    let behind = (day?.to ?? 0) + (isNumberFirst ? 0 : 1);
    if (/^[*^]$/.test(texts[behind] ?? '')) behind += 1;
    const amount = amounts.find(({ from }) => from === behind);
    if (!day || !amount || !CHECK.test(number)) return [];
    const checkNumber = number.replace(/\D/g, '');
    found.push({ page, rows: [at], day: day.day, description: `Check ${checkNumber}`, checkNumber, amount, way: 'out' });
    word = amount.to;
  }
  return found;
}

/** A payment that the next rows may say more about. */
interface Open {
  entry: Entry;
  /** Where its words begin, and where its last row stands. */
  x: number;
  y: number;
  page: number;
}

/** What is known while the rows are read from the top to the bottom. */
interface Reading {
  columns: readonly Column[];
  /** The row that is read right now. */
  at: number;
  found: Entry[];
  way?: Way;
  /** False within a list that holds no payments. */
  isOn: boolean;
  /** The last title was about checks. */
  isChecks: boolean;
  open?: Open;
  /** Words that stand above the row with their day, because that one is in the middle of them. And where they begin. */
  ahead: string[];
  aheadX?: number;
}

const PAYS: ReadonlyArray<'amount' | 'debit' | 'credit'> = ['debit', 'credit', 'amount'];

/** The amount and the balance of a row, by the columns they stand in. Of two columns the one counts that is not zero. */
function moneyOf(amounts: readonly Amount[], columns: readonly Column[]): Pick<Entry, 'amount' | 'column' | 'balance'> {
  const inColumn = (role: string) => amounts.filter((amount) => roleAt(columns, amount) === role).at(-1);
  const balance = inColumn('balance');
  const pays = PAYS.flatMap((role) => {
    const amount = inColumn(role);
    return amount ? [{ amount, ...(role === 'amount' ? {} : { column: role === 'debit' ? 'out' as const : 'in' as const }) }] : [];
  });
  return { ...(pays.find(({ amount }) => amount.cents !== 0) ?? pays[0]), ...(balance ? { balance } : {}) };
}

/** Leaves out what stands beside the table, like a box with the telephone number of the bank. */
function inTable(words: readonly Piece[], columns: readonly Column[], height: number): Piece[] {
  const end = Math.max(0, ...columns.map(({ role, right }) => (role === 'other' ? 0 : right))) + 4 * height;
  return columns.length ? words.filter(({ x }) => x < end) : [...words];
}

/** Takes up a payment from words and amounts. Nothing when they are a balance, a total or only numbers. */
function take(reading: Reading, row: PaperRow, words: readonly Piece[], about: Pick<Entry, 'day' | 'isUndated'> & { number?: string }): boolean {
  const { columns, way, ahead, aheadX } = reading;
  const amounts = lastAmounts(words);
  const texts = words.slice(0, amounts[0]?.from);
  const { words: said, checkNumber = about.number } = describe(texts, columns);
  const description = [...ahead, ...said].join(' ');
  Object.assign(reading, { ahead: [], aheadX: undefined, open: undefined });
  // with a day it is a payment, whatever its words: a shop can be called Total Wine
  if (BALANCE.test(description) || (about.isUndated && TOTAL.test(description)) || !/\p{L}/u.test(description)) return false;
  const entry: Entry = {
    page: row.page, rows: [reading.at], day: about.day, description, ...moneyOf(amounts, columns),
    ...(way ? { way } : {}), ...(checkNumber ? { checkNumber } : {}), ...(about.isUndated ? { isUndated: true } : {})
  };
  reading.found.push(entry);
  reading.open = { entry, x: texts[0]?.x ?? aheadX ?? words[0]?.x ?? 0, y: row.y, page: row.page };
  return true;
}

/** A row below a payment that says more about it: nearly below its words, and no further away than the next row of a text. */
const goesOn = (open: Open | undefined, row: PaperRow): open is Open =>
  open !== undefined && row.page === open.page && row.y - open.y < 1.8 * row.height && (row.words[0]?.x ?? 0) > open.x - 0.6 * row.height;

/** Puts a row to the payment above it. The amount can come only here, and a second amount is a payment of the same day. */
function addTo(reading: Reading, open: Open, row: PaperRow, words: readonly Piece[]) {
  const { entry } = open;
  entry.rows.push(reading.at);
  const amounts = lastAmounts(words);
  const money = moneyOf(amounts, reading.columns);
  if (money.amount && entry.amount) {
    if (!take(reading, row, words, { day: entry.day, isUndated: true })) reading.open = open;
    return;
  }
  const texts = money.amount ? words.slice(0, amounts[0]?.from) : words;
  entry.description = [entry.description, ...describe(texts, reading.columns).words].join(' ');
  if (money.amount) Object.assign(entry, money);
  open.y = row.y;
}

/** What a row says about the ones below it. True when it is a title. */
function readTitle(reading: Reading, { words: all, text }: PaperRow): boolean {
  if (all.length > LONGEST_TITLE) return false;
  const words = text.toLowerCase().replace(/\b(?:debit|credit) cards?\b/g, ' ');
  const isOff = NO_PAYMENTS.test(words);
  const way = wayOfTitle(words);
  if (!isOff && !way && !ANY_WAY.test(words)) return false;
  Object.assign(reading, { way, isOn: !isOff, isChecks: /\bchecks?\b/.test(words) });
  return true;
}

/** Whether these words belong to the payment of the next row: nearer to it than to the one above, and not at the edge of the table. */
function isAhead({ open, columns }: Reading, row: PaperRow, next: PaperRow | undefined): boolean {
  const start = open?.x ?? columns.find(({ role }) => role === 'words')?.x ?? Infinity;
  if (!next || next.page !== row.page || !datedRow(next, columns) || (row.words[0]?.x ?? 0) < start - row.height) return false;
  const [up, down] = [open?.page === row.page ? row.y - open.y : Infinity, next.y - row.y];
  return down < 1.5 * row.height && down < 0.85 * up && !lastAmounts(row.words).length;
}

function readUndated(reading: Reading, row: PaperRow, next: PaperRow | undefined) {
  if (row.isRepeated || PAPER.test(row.text)) return;
  const words = inTable(row.words, reading.columns, row.height);
  const [amount] = lastAmounts(words);
  const said = textsOf(words.slice(0, amount?.from)).join(' ');
  if (amount && (BALANCE.test(said) || TOTAL.test(said))) {
    reading.open = undefined;
    return;
  }
  if (reading.isOn && isAhead(reading, row, next)) {
    reading.ahead.push(...describe(words, reading.columns).words);
    reading.aheadX = words[0]?.x;
    return;
  }
  const { open } = reading;
  if (goesOn(open, row)) {
    addTo(reading, open, row, words);
    return;
  }
  const last = reading.found.at(-1);
  const isTitle = readTitle(reading, row);
  reading.open = undefined;
  // a fee or the interest of a month often has no day
  const isPayment = reading.isOn && last && moneyOf(lastAmounts(words), reading.columns).amount;
  if (isPayment) take(reading, row, words, { day: last.day, isUndated: true });
  else if (isTitle) reading.ahead = [];
}

/** The columns of every table of the paper, by the row that holds their names. Tables with the same names share what their amounts show. */
function tablesOf(rows: readonly PaperRow[]): Map<number, Column[]> {
  const named = new Map<number, Column[]>();
  const amounts = new Map<string, Amount[]>();
  const keyOf = (columns: readonly Column[]) => columns.map(({ role, x }) => `${role}${Math.round(x / 4)}`).join();
  let columns: Column[] | undefined;
  rows.forEach((row, at) => {
    const found = columnsIn(rows, at);
    if (found) named.set(at, found);
    columns = found ?? columns;
    if (found || !columns || !datedRow(row, columns)) return;
    const list = amounts.get(keyOf(columns)) ?? [];
    list.push(...lastAmounts(inTable(row.words, columns, row.height)));
    amounts.set(keyOf(columns), list);
  });
  const height = rows[0]?.height ?? 0;
  return new Map([...named].map(([at, one]) => [at, placed(one, amounts.get(keyOf(one)) ?? [], rows[at]?.height ?? height)]));
}

/**
 * Everything on the paper that looks like a payment. `byNames` takes the columns from their names. Without it only the
 * places of the numbers count, for a paper without names or with names that lead astray.
 */
export function entriesOf(rows: readonly PaperRow[], byNames: boolean): Entry[] {
  const tables = byNames ? tablesOf(rows) : new Map<number, Column[]>();
  const first = Math.min(rows.length, ...tables.keys());
  const secondX = secondDayOf(rows);
  const reading: Reading = {
    columns: guessedColumns(rows.slice(0, first).filter((row) => datedRow(row, []))), at: 0, found: [], isOn: true, isChecks: false, ahead: []
  };
  rows.forEach((row, at) => {
    reading.at = at;
    const columns = tables.get(at);
    if (columns) {
      const hasWords = columns.some(({ role }) => role === 'words');
      Object.assign(reading, { columns, open: undefined, ahead: [], isOn: holdsPayments(columns) && (reading.isOn || hasWords) });
      return;
    }
    const checks = reading.isChecks && reading.isOn ? checksIn(row, at) : [];
    if (checks.length) {
      reading.found.push(...checks);
      reading.open = undefined;
      return;
    }
    // the second row of a payment can begin with a day as well, but it stands below the words
    const dated = goesOn(reading.open, row) ? undefined : datedRow(row, reading.columns, secondX);
    if (!dated) readUndated(reading, row, rows[at + 1]);
    else if (reading.isOn) take(reading, row, inTable(row.words.slice(dated.from), reading.columns, row.height), dated);
  });
  return reading.found;
}
