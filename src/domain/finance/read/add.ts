import type { Day, FinanceData, ImportRecord, StatementFile, StatementLine, Transaction } from '../types';
import { kindFirst, namesIn } from './shop';
import { span } from './span';

/** What taking in a file did: the new data, and how many lines were new or already there. */
export interface Added {
  data: FinanceData;
  added: number;
  already: number;
  importId: string;
}

/**
 * A short name for a text that is always the same for the same text. Two halves with different numbers make it long
 * enough that fifty thousand lines do not share one. It keeps nothing secret and is not meant to.
 */
function shortName(text: string): string {
  let [one, two] = [0xdeadbeef, 0x41c6ce57];
  for (let at = 0; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    one = Math.imul(one ^ code, 2654435761);
    two = Math.imul(two ^ code, 1597334677);
  }
  one = Math.imul(one ^ (one >>> 16), 2246822507) ^ Math.imul(two ^ (two >>> 13), 3266489909);
  two = Math.imul(two ^ (two >>> 16), 2246822507) ^ Math.imul(one ^ (one >>> 13), 3266489909);
  return (4294967296 * (2097151 & two) + (one >>> 0)).toString(36);
}

/** The words of a line without capitals and spaces: a bank does not always write the same number of spaces. */
const wordsOf = (text: string) => text.toLowerCase().replace(/\s+/g, '');

const keyOf = ({ date, amount }: StatementLine, words: string) => `${date}|${amount}|${words}`;

/** Lines with the same one of these are the same payment, or two equal ones. */
const equalKey = (line: StatementLine) => keyOf(line, wordsOf(line.description));

/** The same with the second text behind the first: a QFX file cuts a long name and goes on in the memo. */
const wholeKey = (line: StatementLine) => keyOf(line, wordsOf(line.description + (line.memo ?? '')));

/** The same with the kind of payment first: another file of the bank may have both in one text. */
const kindKey = (line: StatementLine) => {
  const words = kindFirst(line);
  return words ? keyOf(line, wordsOf(words)) : wholeKey(line);
};

/** The same with the beginning of the words only: some QFX files cut a long name and leave the rest out. */
const startKey = (line: StatementLine) => keyOf(line, wordsOf(kindFirst(line) ?? line.description).slice(0, 20));

/** A bank may book a line some days later than it first said. Further apart, the same number is another line. */
const MOVED_DAYS = 10;

const daysBetween = (a: Day, b: Day) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;

/**
 * Whether two lines name somebody else. A bank can write a name longer, shorter or with something in front, so the first
 * word of one only has to be anywhere in the other. A line that names nobody can be any other.
 */
function namesOther(one: StatementLine, other: StatementLine): boolean {
  const [these, those] = [one, other].map(({ description, memo = '' }) => namesIn(`${description} ${memo}`).map((word) => word.slice(0, 4))) as [string[], string[]];
  const [first, second] = [these[0], those[0]];
  return first !== undefined && second !== undefined && !those.includes(first) && !these.includes(second);
}

/** Lines of the account that a file may bring again. Each one is found only once, so two equal coffees stay two. */
function waitingLines(
  rows: readonly Transaction[], known: ReadonlySet<StatementLine>, keys: ReadonlyArray<(line: StatementLine) => string>, again: Set<StatementLine>
) {
  const lists = new Map<string, Transaction[]>();
  const found = new Set(known);
  for (const row of [...rows].reverse()) {
    for (const key of new Set(keys.map((make) => make(row)))) {
      const list = lists.get(key);
      if (list) list.push(row);
      else lists.set(key, [row]);
    }
  }
  return {
    find(line: StatementLine): boolean {
      for (const make of keys) {
        const list = lists.get(make(line));
        for (let row = list?.pop(); row; row = list?.pop()) {
          if (found.has(row)) continue;
          found.add(row);
          again.add(row);
          return true;
        }
      }
      return false;
    }
  };
}

/**
 * Finds the lines of a file that the account does not have yet, and the saved ones that the file has as well.
 *
 * First by the number of the bank, which only counts together with the amount, nearly the same day and a name that can be
 * the same: some banks start again at 1 in each file, and then a whole month would seem to be there already. Then by day,
 * amount and words, where one of the two lines has no number.
 */
function newLines(lines: readonly StatementLine[], rows: readonly Transaction[]): { fresh: StatementLine[]; known: ReadonlySet<StatementLine> } {
  const numbered = new Map<string, StatementLine>();
  const numberKey = ({ bankId = '', amount }: StatementLine) => `${amount}|${bankId}`;
  for (const row of rows) if (row.bankId) numbered.set(numberKey(row), row);
  const known = new Set<StatementLine>();
  let rest: StatementLine[] = [];
  for (const line of lines) {
    const same = line.bankId ? numbered.get(numberKey(line)) : undefined;
    if (same && daysBetween(same.date, line.date) <= MOVED_DAYS && !namesOther(same, line)) {
      known.add(same);
      continue;
    }
    if (line.bankId) numbered.set(numberKey(line), line);
    rest.push(line);
  }
  const [withNumber, without] = [rows.filter(({ bankId }) => bankId), rows.filter(({ bankId }) => !bankId)];
  // the bank gave every line a new number since the last file: none is the same, but the lines are
  const equal = new Set(withNumber.map(equalKey));
  const renumbered = known.size === 0 && rest.filter((line) => line.bankId && equal.has(equalKey(line))).length >= 3;

  const again = new Set(known);
  const plain = waitingLines(without, known, [equalKey, wholeKey, kindKey], again);
  const plainCut = waitingLines(without, known, [equalKey, wholeKey, kindKey, startKey], again);
  const other = waitingLines(withNumber, known, [equalKey, wholeKey, kindKey, startKey], again);
  const same = waitingLines(withNumber, known, [equalKey], again);
  rest = rest.filter((line) => {
    if (!line.bankId) return !(plain.find(line) || other.find(line));
    return !(plainCut.find(line) || (renumbered && same.find(line)));
  });
  return { fresh: rest, known: again };
}

/** The first of these names that is not taken yet. `from` is where to begin to count. */
function freeName(text: string, from: number, taken: ReadonlySet<string>): { name: string; next: number } {
  for (let count = from; ; count += 1) {
    const name = shortName(`${text}|${count}`);
    if (!taken.has(name)) return { name, next: count + 1 };
  }
}

/**
 * Puts the lines of a file into the saved data, under one account. A line that is already there is not added again,
 * so the same file, or two files that overlap, can be taken in twice without harm. `now` is the time in milliseconds.
 * The data that was given stays as it is.
 */
export function addStatement(data: FinanceData, file: StatementFile, accountId: string, fileName: string, now: number): Added {
  const importId = freeName(`${accountId}|${fileName}|${now}`, 0, new Set(data.imports.map(({ id }) => id))).name;
  const { fresh, known } = newLines(file.lines, data.rows.filter((row) => row.accountId === accountId));
  const taken = new Set(data.rows.map(({ id }) => id));
  const counts = new Map<string, number>();
  const rows = fresh.map((line): Transaction => {
    const text = `${accountId}|${equalKey(line)}`;
    const { name, next } = freeName(text, counts.get(text) ?? 0, taken);
    counts.set(text, next);
    taken.add(name);
    return { ...line, id: name, accountId, importId };
  });
  const saved = data.rows.map((row) => (known.has(row) ? { ...row, alsoIn: [...(row.alsoIn ?? []), importId] } : row));
  const record = { id: importId, accountId, fileName, at: now, lines: rows.length, ...span(file.lines) };
  return {
    data: {
      ...data,
      imports: [...data.imports, record],
      // sorting keeps lines of one day in the order they came
      rows: [...saved, ...rows].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0))
    },
    added: rows.length,
    already: file.lines.length - rows.length,
    importId
  };
}

/** A line without one of its imports, or nothing when no other file had it. */
function withoutImport(row: Transaction, importId: string): Transaction | undefined {
  const { alsoIn = [], ...line } = row;
  if (row.importId !== importId && !alsoIn.includes(importId)) return row;
  const [first, ...others] = [row.importId, ...alsoIn].filter((id) => id !== importId);
  return first === undefined ? undefined : { ...line, importId: first, ...(others.length ? { alsoIn: others } : {}) };
}

/** Takes one import out again, with its lines. A line that another file had as well stays, and counts for that one from now on. */
export function removeImport(data: FinanceData, importId: string): FinanceData {
  const removed = data.imports.find(({ id }) => id === importId);
  if (!removed) return data;
  const rows = data.rows.flatMap((row) => withoutImport(row, importId) ?? []);
  const lines = new Map<string, number>();
  for (const row of rows) lines.set(row.importId, (lines.get(row.importId) ?? 0) + 1);
  const imports = data.imports.filter(({ id }) => id !== importId).map((one): ImportRecord => {
    const now = lines.get(one.id) ?? 0;
    if (now === one.lines) return one;
    // what the models have not read yet is read under its new import
    return { ...one, lines: now, ...(removed.read ? {} : { read: false }) };
  });
  return { ...data, imports, rows };
}
