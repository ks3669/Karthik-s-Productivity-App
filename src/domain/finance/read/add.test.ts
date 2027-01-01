import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EMPTY_FINANCE } from '../types';
import type { FinanceData, StatementFile, StatementLine, ImportRecord } from '../types';
import { addStatement, readStatement, removeImport, span } from './index';
import { MOST_LINES } from './lines';

const read = (text: string, name: string): StatementFile => {
  const file = readStatement(text, name);
  if ('problem' in file) throw new Error(file.problem);
  return file;
};
const sample = (name: string) => read(readFileSync(`src/domain/finance/read/samples/${name}`, 'utf8'), name);
const fileOf = (...lines: StatementLine[]): StatementFile => ({ format: 'CSV', account: {}, lines, skipped: [] });
const coffee: StatementLine = { date: '2026-12-01', description: 'CORNER CUP', amount: -450 };
const EMPTY: FinanceData = { ...EMPTY_FINANCE, accounts: [{ id: 'a', name: 'Everyday', kind: 'checking' }, { id: 'b', name: 'Card', kind: 'card' }] };

/** Freezes everything, so a change of the data that was given would throw. */
const frozen = <T>(value: T): T => {
  if (typeof value === 'object' && value !== null) Object.values(Object.freeze(value)).forEach(frozen);
  return value;
};
const add = (data: FinanceData, file: StatementFile, account = 'a', now = 1) => addStatement(frozen(data), frozen(file), account, 'file.csv', now);
const sums = (data: FinanceData) => data.rows.map(({ date, amount }) => `${date} ${amount}`);

const months = sample('checking-three-months.csv');
const december = sample('checking-december.qfx');

describe('taking in a file', () => {
  it('adds every line once, with its account and its import', () => {
    const { data, added, already, importId } = add(EMPTY, months);
    expect([added, already, data.rows.length]).toEqual([140, 0, 140]);
    expect(new Set(data.rows.map(({ id }) => id)).size).toBe(140);
    expect(data.rows.every((row) => row.accountId === 'a' && row.importId === importId)).toBe(true);
    expect(data.imports).toEqual([{ id: importId, accountId: 'a', fileName: 'file.csv', at: 1, lines: 140, from: '2026-10-01', to: '2026-12-31' }]);
    expect(data.rows.map(({ date, description, amount }) => ({ date, description, amount })))
      .toEqual(months.lines.map(({ date, description, amount }) => ({ date, description, amount })));
  });

  it('adds nothing when the same file comes again', () => {
    for (const file of [months, december]) {
      const first = add(EMPTY, file);
      const second = add(first.data, file, 'a', 2);
      expect([second.added, second.already]).toEqual([0, file.lines.length]);
      // Only which file had them as well is new.
      expect(second.data.rows).toEqual(first.data.rows.map((row) => ({ ...row, alsoIn: [second.importId] })));
      expect(second.importId).not.toBe(first.importId);
    }
  });

  it('gives the same lines the same ids, whenever they are read', () => {
    const ids = (now: number) => add(EMPTY, months, 'a', now).data.rows.map(({ id }) => id);
    expect(ids(1)).toEqual(ids(2));
    expect(add(EMPTY, months, 'b').data.rows[0]?.id).not.toBe(ids(1)[0]);
  });

  it('adds only what is new when two files overlap, in either order', () => {
    const part = (from: number, to: number) => ({ ...months, lines: months.lines.slice(from, to) });
    for (const [one, two] of [[part(0, 90), part(60, 140)], [part(60, 140), part(0, 90)], [part(50, 60), months]] as const) {
      const both = add(add(EMPTY, one).data, two, 'a', 2);
      expect(both.already).toBe(one.lines.length + two.lines.length - 140);
      expect(sums(both.data).sort()).toEqual(months.lines.map(({ date, amount }) => `${date} ${amount}`).sort());
    }
  });

  it('keeps two real coffees of one day, and adds a third one only when there is one', () => {
    const two = add(EMPTY, fileOf(coffee, coffee));
    expect(two.added).toBe(2);
    expect(add(two.data, fileOf(coffee, coffee)).added).toBe(0);
    expect(add(two.data, fileOf(coffee)).added).toBe(0);
    expect(add(two.data, fileOf(coffee, coffee, coffee)).added).toBe(1);
    expect(add(add(EMPTY, fileOf(coffee)).data, fileOf(coffee, coffee)).added).toBe(1);
  });

  it('does not care about capitals and spaces, but about everything else', () => {
    const { data } = add(EMPTY, fileOf(coffee));
    expect(add(data, fileOf({ ...coffee, description: 'corner   Cup ' })).added).toBe(0);
    for (const other of [{ description: 'CORNER CUPS' }, { amount: -451 }, { amount: 450 }, { date: '2026-12-02' }]) {
      expect(add(data, fileOf({ ...coffee, ...other })).added).toBe(1);
    }
    expect(add(data, fileOf(coffee), 'b').added).toBe(1);
  });

  it('knows a line by the number of the bank, also when the words or the day changed a little', () => {
    const { data } = add(EMPTY, fileOf({ ...coffee, bankId: '7' }));
    expect(add(data, fileOf({ ...coffee, bankId: '7', description: 'CORNER CUP AUSTIN', date: '2026-12-02' })).added).toBe(0);
    expect(add(data, fileOf({ ...coffee, bankId: '8' })).added).toBe(1);
    expect(add(EMPTY, fileOf({ ...coffee, bankId: '7' }, { ...coffee, bankId: '7' })).added).toBe(1);
    expect(add(EMPTY, fileOf({ ...coffee, bankId: '7' }, { ...coffee, bankId: '8' })).added).toBe(2);
  });

  it('does not lose a month when a bank begins to count at 1 in each file', () => {
    const { data } = add(EMPTY, fileOf({ ...coffee, bankId: '1' }, { ...coffee, amount: -500, bankId: '2' }));
    const next = fileOf({ ...coffee, date: '2027-01-04', bankId: '1' }, { ...coffee, date: '2027-01-05', amount: -900, bankId: '2' });
    expect(add(data, next).added).toBe(2);
    // Also when the same number has the same amount only days later: somebody else has that money.
    const [parking, coffeeAgain] = [{ ...coffee, date: '2026-12-05', bankId: '1', description: 'MAPLE PARKING AUSTIN TX' }, { ...coffee, bankId: '1', description: 'CORNER CUP AUSTIN TX' }];
    const first = add(EMPTY, fileOf(coffeeAgain)).data;
    expect(add(first, fileOf(parking)).added).toBe(1);
    // It stays the same payment with something in front, with other words for the kind of payment, or without a name.
    for (const description of ['SQ *CORNER CUP', 'POS PURCHASE CORNER CUP COFFEE', 'CORNERCUP 0042', 'DEBIT CARD PURCHASE', '0042']) {
      expect(add(first, fileOf({ ...parking, description })).added).toBe(0);
    }
  });

  it('sees that a bank gave all lines new numbers', () => {
    const renumbered = { ...december, lines: december.lines.map((line, at) => ({ ...line, bankId: `new ${at}` })) };
    expect(add(add(EMPTY, december).data, renumbered)).toMatchObject({ added: 0, already: december.lines.length });
  });

  it('finds the same December in the CSV and in the QFX file, whichever comes first', () => {
    expect(add(add(EMPTY, months).data, december)).toMatchObject({ added: 0, already: december.lines.length });
    const after = add(add(EMPTY, december).data, months);
    expect(after).toMatchObject({ added: 140 - december.lines.length, already: december.lines.length });
    expect(after.data.rows).toHaveLength(140);
  });

  it('finds a line again whose name the QFX file cut short', () => {
    const long = { ...coffee, description: 'CORNER CUP COFFEE AND ROASTERY AUSTIN TX 12/01' };
    const cut = { ...coffee, description: 'CORNER CUP COFFEE AND ROASTERY', bankId: '7' };
    expect(add(add(EMPTY, fileOf(long)).data, fileOf(cut)).added).toBe(0);
    expect(add(add(EMPTY, fileOf(cut)).data, fileOf(long)).added).toBe(0);
    // two CSV files write whole names, so there it is another shop
    expect(add(add(EMPTY, fileOf(long)).data, fileOf({ ...long, description: 'CORNER CUP COFFEE AND ROASTERY DALLAS' })).added).toBe(1);
  });

  it('keeps what a person added to a line', () => {
    const { data } = add(EMPTY, months);
    const noted = { ...data, rows: data.rows.map((row, at) => (at === 3 ? { ...row, note: 'for Sam', category: 'Pets' as const, categoryBy: 'you' as const } : row)) };
    const again = add(noted, months, 'a', 2);
    expect(again.data.rows).toEqual(noted.rows.map((row) => ({ ...row, alsoIn: [again.importId] })));
  });

  it('sorts by day and keeps the order of the file within a day', () => {
    const { data } = add(EMPTY, fileOf(coffee, { ...coffee, description: 'B' }, { ...coffee, description: 'A' }, { ...coffee, date: '2026-12-03' }));
    const { rows } = add(data, fileOf({ ...coffee, date: '2026-12-02', description: 'C' })).data;
    expect(rows.map(({ description }) => description)).toEqual(['CORNER CUP', 'B', 'A', 'C', 'CORNER CUP']);
  });

  it('takes in a file with nothing in it', () => {
    expect(add(EMPTY, fileOf())).toMatchObject({ added: 0, already: 0, data: { rows: [] } });
    expect(span([])).toEqual({ from: '', to: '' });
  });

  it('takes in 50,000 equal lines twice in well under two seconds each', () => {
    const many = fileOf(...Array.from({ length: MOST_LINES }, () => coffee));
    const start = performance.now();
    const first = addStatement(EMPTY, many, 'a', 'x', 1);
    const second = addStatement(first.data, many, 'a', 'x', 2);
    expect(performance.now() - start).toBeLessThan(4_000);
    expect([first.added, second.added, new Set(first.data.rows.map(({ id }) => id)).size]).toEqual([MOST_LINES, 0, MOST_LINES]);
  });
});

describe('taking a file out again', () => {
  it('removes exactly its lines', () => {
    const one = add(EMPTY, december);
    const both = add(one.data, months, 'a', 2);
    expect(sums(removeImport(frozen(both.data), both.importId))).toEqual(sums(one.data));
    expect(removeImport(both.data, both.importId)).toEqual(one.data);
    expect(removeImport(removeImport(both.data, both.importId), one.importId)).toEqual(EMPTY);
  });

  /** January to March, then March to May. Each day has one line, and March stands in both files. */
  const monthsOf = (...some: string[]) => fileOf(...some.map((month): StatementLine => ({ date: `2026-${month}-10`, description: `SHOP ${month}`, amount: -100 })));
  const days = (data: FinanceData) => data.rows.map(({ date }) => date.slice(5, 7)).join(' ');
  const linesOf = (data: FinanceData) => data.imports.map(({ id, lines }) => [id, lines]);

  it('lets a line that only an older guesser has read be read again under its other file', () => {
    const one = add(EMPTY, monthsOf('01', '02', '03'));
    const two = add(one.data, monthsOf('03', '04', '05'), 'a', 2);
    const as = (first: Partial<ImportRecord>, second: Partial<ImportRecord>) => {
      const imports = two.data.imports.map((taken, at) => ({ ...taken, read: true, ...(at ? second : first) }));
      return removeImport({ ...two.data, imports }, one.importId).imports.map(({ read, readBy }) => [read, readBy]);
    };
    expect(as({}, { readBy: 1 })).toEqual([[true, 0]]);
    expect(as({ readBy: 1 }, { readBy: 2 })).toEqual([[true, 1]]);
    expect(as({ readBy: 2 }, { readBy: 2 })).toEqual([[true, 2]]);
    expect(as({ readBy: 2 }, { readBy: 1 })).toEqual([[true, 1]]);
    expect(as({}, {})).toEqual([[true, undefined]]);
  });

  it('keeps the lines that another file had as well, whichever goes first', () => {
    const one = add(EMPTY, monthsOf('01', '02', '03'));
    const two = add(one.data, monthsOf('03', '04', '05'), 'a', 2);
    expect(linesOf(two.data)).toEqual([[one.importId, 3], [two.importId, 2]]);

    const withoutOne = removeImport(frozen(two.data), one.importId);
    expect(days(withoutOne)).toBe('03 04 05');
    // March belongs to the second file from now on, so the number of its lines is right again.
    expect(linesOf(withoutOne)).toEqual([[two.importId, 3]]);
    expect(withoutOne.rows.every((row) => row.importId === two.importId && !('alsoIn' in row))).toBe(true);
    expect(removeImport(withoutOne, two.importId)).toEqual(EMPTY);

    const withoutTwo = removeImport(frozen(two.data), two.importId);
    expect(withoutTwo).toEqual(one.data);
    expect(removeImport(withoutTwo, one.importId)).toEqual(EMPTY);
  });

  it('keeps a line that three files had until the last of them goes, with all that was said about it', () => {
    const one = add(EMPTY, monthsOf('03'));
    const noted: FinanceData = { ...one.data, rows: one.data.rows.map((row) => ({ ...row, note: 'for Sam', category: 'Pets', categoryBy: 'you' })) };
    const two = add(noted, monthsOf('03'), 'a', 2);
    const three = add(two.data, monthsOf('03'), 'a', 3);
    const left = removeImport(removeImport(three.data, two.importId), one.importId);
    expect(left.rows).toEqual([{ ...noted.rows[0], importId: three.importId }]);
    expect(removeImport(left, three.importId).rows).toEqual([]);
  });

  it('knows the same for lines that a bank gave numbers, and for two files of a different kind', () => {
    for (const [first, second] of [[december, december], [months, december], [december, months]] as const) {
      const one = add(EMPTY, first);
      const two = add(one.data, second, 'a', 2);
      const left = removeImport(two.data, one.importId);
      expect(sums(left).sort()).toEqual(second.lines.map(({ date, amount }) => `${date} ${amount}`).sort());
    }
  });

  it('has the lines read under their new import when the old one was not read yet', () => {
    const one = add(EMPTY, monthsOf('03'));
    const two = add(one.data, monthsOf('03', '04'), 'a', 2);
    const mark = (isRead: (id: string) => boolean): FinanceData => ({ ...two.data, imports: two.data.imports.map((it) => ({ ...it, read: isRead(it.id) })) });
    expect(removeImport(mark((id) => id === two.importId), one.importId).imports).toMatchObject([{ id: two.importId, read: false }]);
    expect(removeImport(mark(() => true), one.importId).imports).toMatchObject([{ id: two.importId, read: true }]);
  });

  it('gives the lines the same ids when the file comes back', () => {
    const one = add(EMPTY, months);
    const back = add(removeImport(one.data, one.importId), months);
    expect(back.data.rows.map(({ id }) => id)).toEqual(one.data.rows.map(({ id }) => id));
  });

  it('never gives one id to two lines after something was removed', () => {
    const one = add(EMPTY, fileOf(coffee));
    const two = add(one.data, fileOf(coffee, coffee), 'a', 2);
    const without = removeImport(two.data, one.importId);
    const again = add(without, fileOf(coffee, coffee, coffee), 'a', 3).data;
    expect(new Set(again.rows.map(({ id }) => id)).size).toBe(3);
  });

  it('does nothing for an import that is not there', () => {
    const { data } = add(EMPTY, december);
    expect(removeImport(data, 'nobody')).toBe(data);
  });
});
