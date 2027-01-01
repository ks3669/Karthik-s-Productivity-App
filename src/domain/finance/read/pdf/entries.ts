import { amountsIn, firstAmounts, lastAmounts, type Amount } from './amounts';
import { checksIn } from './checks';
import { columnsIn, endOf, frontColumns, guessedColumns, holdsPayments, isMoneyFirst, placed, roleAt, singleColumns, type Column } from './columns';
import { dayAt, startsPeriod, type Written } from './period';
import { gapBefore, isWide, type PaperRow, type Piece } from './rows';
import { BALANCE, PAPER, SUM, titleIn, TOTAL, type Title, type Way } from './titles';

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
  /** The way is a guess, or it is another one on a card than on an account. */
  isVague?: boolean;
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
    if (at === 0 || isWide(gapBefore(words, at), word.height)) role = (texts.find((one) => word.x < one.right && word.right > one.x) ?? texts.find(({ x }) => x <= word.x + 3))?.role ?? 'words';
    if (role === 'check' && /^#?\d+\*?$/.test(word.text)) checkNumber = word.text.replace(/\D/g, '');
    else if (role !== 'extra') kept.push(word.text);
  });
  return { words: kept, ...(checkNumber ? { checkNumber } : {}) };
}

/** A payment that the next rows may say more about. */
interface Open {
  entry: Entry;
  /** Where its words begin, and where its last row stands. */
  x: number;
  y: number;
  page: number;
}

/** What is known while the rows are read from the top to the bottom. The last title is a part of it. */
interface Reading extends Title {
  columns: readonly Column[];
  /** The row that is read right now. */
  at: number;
  found: Entry[];
  open?: Open;
  /** The last payment, also when it is not open any more. */
  latest?: Open;
  /** Words that stand above the row with their day, because that one is in the middle of them. And where they begin. */
  ahead: string[];
  aheadX?: number;
}

const PAYS: ReadonlyArray<'amount' | 'debit' | 'credit'> = ['debit', 'credit', 'amount'];

/** The amount and the balance of a row, by the columns they stand in. Of two columns the one counts that is not zero. */
function moneyOf(amounts: readonly Amount[], columns: readonly Column[]): Pick<Entry, 'amount' | 'column' | 'balance' | 'isVague'> {
  const inColumn = (role: string) => amounts.filter((amount) => roleAt(columns, amount) === role).at(-1);
  const balance = inColumn('balance');
  const pays = PAYS.flatMap((role) => {
    const amount = inColumn(role);
    return amount ? [{ amount, ...(role === 'amount' ? {} : { column: role === 'debit' ? 'out' as const : 'in' as const }) }] : [];
  });
  const pay = pays.find(({ amount }) => amount.cents !== 0) ?? pays[0];
  const isVague = pay?.column !== undefined && columns.some((column) => column.isVague);
  return { ...pay, ...(isVague ? { isVague } : {}), ...(balance ? { balance } : {}) };
}

/** Leaves out what stands beside the table, like a box with the telephone number of the bank. */
function inTable(words: readonly Piece[], columns: readonly Column[], height: number): readonly Piece[] {
  if (!isMoneyFirst(columns)) {
    const end = endOf(columns, height);
    return words.every(({ x }) => x < end) ? words : words.filter(({ x }) => x < end);
  }
  // here the words come last, and a long one can go on far behind their name
  const beside = words.findIndex((word, at) => at > 0 && word.x > (columns.find(({ role }) => role === 'words')?.x ?? 0) && gapBefore(words, at) > 3 * height);
  return beside < 0 ? words : words.slice(0, beside);
}

/** The amounts of a row without its day, and its words. */
function partsOf(words: readonly Piece[], columns: readonly Column[]): { amounts: readonly Amount[]; texts: readonly Piece[] } {
  if (isMoneyFirst(columns)) {
    const amounts = firstAmounts(words);
    return { amounts, texts: words.slice(amounts.at(-1)?.to ?? 0) };
  }
  const amounts = lastAmounts(words);
  // a number that stands in no column is a part of the words
  return { amounts, texts: words.slice(0, (amounts.find((one) => roleAt(columns, one)) ?? amounts[0])?.from) };
}

/** Takes up a payment from words and amounts. Nothing when they are a balance, a total or only numbers. */
function take(reading: Reading, row: PaperRow, words: readonly Piece[], about: Pick<Entry, 'day' | 'isUndated'> & { number?: string }): boolean {
  const { columns, way, ahead, aheadX } = reading;
  const { amounts, texts } = partsOf(words, columns);
  const { words: said, checkNumber = about.number } = describe(texts, columns);
  const description = [...ahead, ...said].join(' ');
  Object.assign(reading, { ahead: [], aheadX: undefined, open: undefined });
  // with a day it is a payment, whatever its words: a shop can be called Total Wine
  if (BALANCE.test(description) || (about.isUndated && (TOTAL.test(description) || SUM.test(description)))) return false;
  if (!/\p{L}/u.test(description)) {
    // only numbers: days with their balances, or checks below a title that was not understood
    const all = textsOf(words);
    const hasDay = !about.isUndated || all.some((_, at) => dayAt(all, at));
    if (hasDay && amounts.length) reading.found.push({ page: row.page, rows: [reading.at], day: about.day, description: all.join(' ') });
    return false;
  }
  const entry: Entry = {
    page: row.page, rows: [reading.at], day: about.day, description,
    ...(way ? { way, ...(reading.isVague ? { isVague: true } : {}) } : {}), ...(checkNumber ? { checkNumber } : {}), ...(about.isUndated ? { isUndated: true } : {}), ...moneyOf(amounts, columns)
  };
  reading.found.push(entry);
  reading.open = { entry, x: texts[0]?.x ?? aheadX ?? words[0]?.x ?? 0, y: row.y, page: row.page };
  reading.latest = reading.open;
  return true;
}

/** A row below a payment that says more about it: nearly below its words, and no further away than the next row of a text. */
const goesOn = (open: Open | undefined, row: PaperRow): open is Open =>
  open !== undefined && row.page === open.page && row.y - open.y < 1.8 * row.height && (row.words[0]?.x ?? 0) > open.x - 0.6 * row.height;

/** The payment that was cut by the end of the page before its amount came, when this row can be the rest of it. */
function cutBefore({ latest }: Reading, row: PaperRow, words: readonly Piece[]): Open | undefined {
  const isRest = latest && !latest.entry.amount && row.page === latest.page + 1
    && Math.abs((words[0]?.x ?? Infinity) - latest.x) < 0.6 * row.height && !titleIn(textsOf(words));
  return isRest ? { ...latest, page: row.page, y: row.y } : undefined;
}

/** Puts a row to the payment above it. The amount can come only here, and a second amount is a payment of the same day. */
function addTo(reading: Reading, open: Open, row: PaperRow, words: readonly Piece[]) {
  const { entry } = open;
  entry.rows.push(reading.at);
  const { amounts, texts } = partsOf(words, reading.columns);
  const money = moneyOf(amounts, reading.columns);
  if (money.amount && entry.amount) {
    if (!take(reading, row, words, { day: entry.day, isUndated: true })) reading.open = open;
    return;
  }
  entry.description = [entry.description, ...describe(money.amount ? texts : words, reading.columns).words].join(' ');
  if (money.amount) Object.assign(entry, money);
  open.y = row.y;
}

/**
 * Whether a row is a title, and what it says about the ones below it. A row with a rate or with two amounts is none, and
 * neither is a row with an amount within a list that holds no payments: those begin with words like 'Purchases' too.
 */
function readTitle(reading: Reading, words: readonly Piece[]): boolean {
  const amounts = lastAmounts(words).length;
  const title = hasRate(words) || amounts > 1 || (amounts && !reading.isOn) ? undefined : titleIn(textsOf(words)) ?? titleIn(beforeNote(words));
  // 'Average daily balance' with its amount is a line of a summary, and no list begins there
  if (!title || (amounts && !title.isOn)) return false;
  Object.assign(reading, { way: undefined, isVague: undefined }, title);
  return true;
}

/** The title in front of a long note: 'Checks paid', and behind a gap 'A star says that some are missing'. */
function beforeNote(words: readonly Piece[]): string[] {
  const end = words.findIndex((word, at) => at > 0 && isWide(gapBefore(words, at), word.height));
  return end > 0 && end < 5 && /^\p{Lu}/u.test(words[0]?.text ?? '') ? textsOf(words.slice(0, end)) : [];
}

const hasRate = (words: readonly Piece[]) => words.some(({ text }) => text.includes('%'));

/** Whether these words belong to the payment of the next row: nearer to it than to the one above, and not at the edge of the table. */
function isAhead({ open, columns }: Reading, row: PaperRow, next: PaperRow | undefined): boolean {
  const start = open?.x ?? columns.find(({ role }) => role === 'words')?.x ?? Infinity;
  if (!next || next.page !== row.page || !datedRow(next, columns) || (row.words[0]?.x ?? 0) < start - row.height) return false;
  const [up, down] = [open?.page === row.page ? row.y - open.y : Infinity, next.y - row.y];
  return down < 1.5 * row.height && down < 0.85 * up && !lastAmounts(row.words).length;
}

/** A balance or a total, with its amount. That can stand in a column of its own, behind the table. */
const isSum = ({ words }: PaperRow, said: string) => (BALANCE.test(said) || TOTAL.test(said)) && amountsIn(words).length > 0;

/** Reads a row without a day: a sum, a title, more about the payment above or below it, or a payment of its own. */
function readUndated(reading: Reading, row: PaperRow, next: PaperRow | undefined) {
  if (row.isRepeated || PAPER.test(row.text)) return;
  const words = inTable(row.words, reading.columns, row.height);
  if (!words.length) return;
  const { amounts, texts } = partsOf(words, reading.columns);
  const said = textsOf(texts).join(' ');
  const open = goesOn(reading.open, row) ? reading.open : cutBefore(reading, row, words);
  // the amount that a payment still waits for is no total, whatever the words: a shop can be called Total Wine
  const isAwaited = open !== undefined && !open.entry.amount && amounts.length > 0;
  if (!isAwaited && isSum(row, said)) {
    reading.open = undefined;
    return;
  }
  if (reading.isOn && isAhead(reading, row, next)) {
    reading.ahead.push(...describe(words, reading.columns).words);
    reading.aheadX = words[0]?.x;
    return;
  }
  if (open) {
    reading.open = open;
    addTo(reading, open, row, words);
    return;
  }
  const last = reading.found.at(-1);
  const isTitle = readTitle(reading, words);
  reading.open = undefined;
  // a fee or the interest of a month often has no day
  const isPayment = reading.isOn && last && !hasRate(words) && moneyOf(amounts, reading.columns).amount;
  if (isPayment) take(reading, row, words, { day: last.day, isUndated: true });
  else if (isTitle) reading.ahead = [];
}

/** The columns of every table of the paper, by the row that holds their names. Tables with the same names share what their amounts show. */
function tablesOf(rows: readonly PaperRow[]): Map<number, Column[]> {
  const named = new Map<number, Column[]>();
  const amounts = new Map<string, Amount[]>();
  const keyOf = (columns: readonly Column[]) => columns.map(({ role, x }) => `${role}${Math.round(x / 4)}`).join();
  let columns: Column[] | undefined;
  let above: PaperRow | undefined;
  rows.forEach((row, at) => {
    const found = columnsIn(rows, at);
    if (found) named.set(at, found);
    columns = found ?? columns;
    const dated = found || !columns ? undefined : datedRow(row, columns);
    // the amount can stand in the last row of a payment, and its day in the first one
    const isMore = columns && !isMoneyFirst(columns) && above?.page === row.page && row.y - above.y < 1.8 * row.height && !TOTAL.test(row.text.replace(/[\s$\d.,-]+$/, ''));
    above = !found && (dated ?? isMore) ? row : undefined;
    if (!above || !columns) return;
    const list = amounts.get(keyOf(columns)) ?? [];
    list.push(...partsOf(inTable(row.words.slice(dated?.from ?? 0), columns, row.height), columns).amounts);
    amounts.set(keyOf(columns), list);
  });
  const height = rows[0]?.height ?? 0;
  return new Map([...named].map(([at, one]) => [at, placed(one, amounts.get(keyOf(one)) ?? [], rows[at]?.height ?? height)]));
}

/** How the columns of a paper are found: by their names, by the places of the numbers, or as one amount in each row. */
export type How = 'names' | 'places' | 'single';

/** Reads a row that begins with a day, or one that says more about the payment above it. */
function readRow(reading: Reading, row: PaperRow, next: PaperRow | undefined, secondX: number | undefined) {
  const { columns, open, isOn } = reading;
  const checks = reading.isChecks && isOn ? checksIn(row.words) : [];
  if (checks.length) {
    // the bank paid all of them, with a minus in front or without one
    reading.found.push(...checks.map(({ number, day, amount }): Entry => (
      { page: row.page, rows: [reading.at], day, description: `Check ${number}`, checkNumber: number, amount, column: 'out' })));
    reading.open = undefined;
    return;
  }
  // the second row of a payment can begin with a day as well, but it stands below the words
  const isMore = goesOn(open, row) ? !open.entry.isUndated : cutBefore(reading, row, row.words) !== undefined;
  const dated = isMore ? undefined : datedRow(row, columns, secondX);
  if (!dated) {
    readUndated(reading, row, next);
    return;
  }
  const words = inTable(row.words.slice(dated.from), columns, row.height);
  const isPaper = !partsOf(words, columns).amounts.length && (row.isRepeated || startsPeriod(textsOf(row.words)));
  if (isOn && !isPaper) take(reading, row, words, dated);
}

/**
 * Everything on the paper that looks like a payment. Names can lead astray, and some papers have none, so the caller
 * tries every way to find the columns and lets the balances choose.
 */
export function entriesOf(rows: readonly PaperRow[], how: How): Entry[] {
  const tables = how === 'names' ? tablesOf(rows) : new Map<number, Column[]>();
  const first = tables.size ? Math.min(...tables.keys()) : 0;
  const dated = rows.filter((row) => datedRow(row, []));
  const columns = tables.size ? [] : how === 'places' ? guessedColumns(dated)
    : frontColumns(dated.map((row) => row.words.slice(datedRow(row, [])?.from))) ?? singleColumns(dated);
  const secondX = secondDayOf(rows);
  const reading: Reading = { columns, at: 0, found: [], isOn: true, isChecks: false, ahead: [] };
  rows.forEach((row, at) => {
    reading.at = at;
    const names = tables.get(at);
    if (names) {
      const has = (role: Column['role']) => names.some((one) => one.role === role);
      Object.assign(reading, {
        columns: names, open: undefined, ahead: [], isOn: holdsPayments(names) && (reading.isOn || has('words') || has('check')),
        isChecks: reading.isChecks || (has('check') && !has('words'))
      });
    } else if (how !== 'names' && columnsIn(rows, at)) {
      // the names of columns are no title, whatever they say
      reading.open = undefined;
    // what stands above the first table is its title, and sums that are no payments
    } else if (at < first && !(reading.isChecks && checksIn(row.words).length)) readTitle(reading, row.words);
    else readRow(reading, row, rows[at + 1], secondX);
  });
  return reading.found;
}
