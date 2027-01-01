import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FinanceData } from '../types';
import { addStatement, OWN_HEADER, readBackup, readStatement } from './index';

const story = readStatement(readFileSync('src/domain/finance/read/samples/checking-three-months.csv', 'utf8'), 'a.csv');
if ('problem' in story) throw new Error(story.problem);

const start: FinanceData = {
  version: 1, imports: [], rows: [],
  accounts: [{ id: 'a', name: 'Everyday', kind: 'checking', lastDigits: '9034' }, { id: 'b', name: '', kind: 'other' }],
  rules: [{ key: 'PINE STREET BIKES', company: 'Pine Street Bikes', category: 'Transport', at: 5 }, { key: 'X', at: 0 }],
  series: [{ key: 'NETFLIX.COM', reminderId: 'r1', quiet: false }, { key: 'Y' }]
};
const data = addStatement(start, story, 'a', 'a.csv', 1).data;
const first = data.rows[0];
if (!first) throw new Error('The story has lines');
const full: FinanceData = {
  ...data,
  rows: [{ ...first, company: 'Maple Court', companyBy: 'you', category: 'Housing', categoryBy: 'model', note: 'half is for Sam', noteId: 'n1', fine: ['duplicate', 'unusual', 'price', 'new', 'fee'], memo: 'm', bankId: '1', checkNumber: '7' }, ...data.rows.slice(1)]
};

/** The backup with one place changed, given as a path like 'rows.0.amount'. */
const changed = (path: string, value: unknown) => {
  const copy = JSON.parse(JSON.stringify(full)) as Record<string, unknown>;
  const names = path.split('.');
  const last = names.pop() ?? '';
  const place = names.reduce<Record<string, unknown>>((at, name) => at[name] as Record<string, unknown>, copy);
  if (value === undefined) delete place[last];
  else place[last] = value;
  return JSON.stringify(copy);
};

describe('our own backup', () => {
  it('comes back exactly as it was', () => {
    expect(readBackup(JSON.stringify(full))).toEqual(full);
    expect(readBackup(`\uFEFF${JSON.stringify(full, null, 2)}`)).toEqual(full);
  });

  it('leaves out fields it does not know, also dangerous ones', () => {
    const text = JSON.stringify(full).replace('{"version":1', '{"version":1,"extra":1,"__proto__":{"rows":[]},"constructor":1').replace('"rows":[{', '"rows":[{"__proto__":{"bad":1},"html":"<b>",');
    const back = readBackup(text);
    expect(back).toEqual(full);
    expect(Object.keys('problem' in back ? {} : back.rows[0] ?? {})).not.toContain('html');
    expect(({} as Record<string, unknown>).bad).toBeUndefined();
  });

  it.each([
    ['accounts', {}], ['accounts.0.id', 7], ['accounts.0.id', ''], ['accounts.0.kind', 'crypto'], ['accounts.0.lastDigits', '123456789'], ['accounts.0.lastDigits', 9034],
    ['accounts.1.id', 'a'], ['accounts.0', null], ['imports', undefined], ['imports.0.at', 'today'], ['imports.0.at', -1], ['imports.0.lines', 1.5], ['imports.0.lines', -1],
    ['imports.0.from', '2026-02-30'], ['imports.0.accountId', 'nobody'], ['rows', 'none'], ['rows.0', []], ['rows.0.id', undefined], ['rows.1.id', full.rows[0]?.id], ['rows.0.date', '12/31/2026'],
    ['rows.0.date', '2026-13-01'], ['rows.0.amount', 12.5], ['rows.0.amount', '12'], ['rows.0.amount', null], ['rows.0.amount', 1e300], ['rows.0.description', undefined], ['rows.0.description', { html: 1 }],
    ['rows.0.description', 'x'.repeat(20_001)], ['rows.0.category', 'Yachts'], ['rows.0.categoryBy', 'magic'], ['rows.0.companyBy', 1], ['rows.0.company', []], ['rows.0.note', 5], ['rows.0.fine', ['all']],
    ['rows.0.fine', 'duplicate'], ['rows.0.balance', '5'], ['rows.0.importId', 'nobody'], ['rows.0.accountId', 'nobody'], ['rules.0.key', undefined], ['rules.0.at', null], ['rules.0.category', 'Yachts'],
    ['series.0.quiet', 'no'], ['series.0.reminderId', 4], ['series', null]
  ])('refuses all of it when %s is %j', (path, value) => {
    const back = readBackup(changed(path, value));
    expect('problem' in back && back.problem).toMatch(/^This backup is damaged, so nothing was changed\. The part that is wrong: \w/);
  });

  it.each([['nothing', ''], ['words', 'hello'], ['half a file', JSON.stringify(full).slice(0, 500)], ['a list', '[]'], ['null', 'null'], ['a number', '1'], ['something else', '{"notes":[]}'], ['a wrong version', changed('version', '1')]])(
    'says that %s is not a backup', (_, text) => expect(readBackup(text)).toEqual({ problem: expect.stringContaining('This is not a backup of Finance.') }));

  it('keeps what an import remembers about being read, and never makes it up', () => {
    const importIn = (written: string) => {
      const back = readBackup(written);
      if ('problem' in back) throw new Error(back.problem);
      return back.imports[0];
    };
    expect(importIn(changed('imports.0.read', true))).toEqual({ ...full.imports[0], read: true });
    expect(importIn(changed('imports.0.read', false))).toEqual({ ...full.imports[0], read: false });
    expect(importIn(JSON.stringify(full))).not.toHaveProperty('read');
    for (const value of ['true', 1, null]) expect(readBackup(changed('imports.0.read', value))).toEqual({ problem: expect.stringContaining('imports 1, read') });
  });

  it('keeps which other imports had a line, and refuses one that is not there', () => {
    const twice = addStatement(full, story, 'a', 'b.csv', 2);
    const text = JSON.stringify(twice.data);
    expect(twice.data.rows[0]!.alsoIn).toEqual([twice.importId]);
    expect(readBackup(text)).toEqual(twice.data);
    for (const wrong of ['["nobody"]', '"x"', '[1]', `["${twice.importId}","${twice.importId}"]`, `["${full.imports[0]!.id}"]`]) {
      expect(readBackup(text.replace(`["${twice.importId}"]`, wrong))).toEqual({ problem: expect.stringContaining('rows 1, alsoIn') });
    }
  });

  it('asks for the newest app when the backup is newer', () => {
    expect(readBackup(changed('version', 3))).toEqual({ problem: expect.stringContaining('newer version of the app') });
  });

  it('reads the versions it knows, whatever words are in them, and gives back the same data', () => {
    const plain = { ...full, rows: data.rows };
    for (const version of [1, 2]) {
      expect(readBackup(changed('version', version))).toEqual(full);
      expect(readBackup(JSON.stringify({ ...plain, version }))).toEqual(plain);
    }
    for (const version of [0, 1.5, -1, '2', null]) expect(readBackup(changed('version', version))).toEqual({ problem: expect.stringContaining('This is not a backup of Finance.') });
  });

  it('never throws, however deep the file is', () => {
    expect(readBackup('['.repeat(200_000))).toHaveProperty('problem');
    expect(readBackup(`{"version":1,"accounts":${'['.repeat(5_000)}${']'.repeat(5_000)}}`)).toHaveProperty('problem');
  });
});

describe('our own list as a file', () => {
  it('comes back as the same lines', () => {
    const cell = (text: string) => `"${text.replaceAll('"', '""')}"`;
    const dollars = (cents: number) => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;
    const text = [OWN_HEADER, ...full.rows.map(({ date, description, amount, company = '', category = '', note = '' }) =>
      [date, cell(description), cell(company), category, dollars(amount), 'Everyday', cell(note)].join(','))].join('\n');
    const back = readStatement(text, 'finance.csv');
    if ('problem' in back) throw new Error(back.problem);
    expect(back.lines.map(({ date, description, amount }) => [date, description, amount])).toEqual(full.rows.map(({ date, description, amount }) => [date, description, amount]));
    expect(back.lines[0]?.memo).toBe('half is for Sam');
    expect(addStatement(full, back, 'a', 'finance.csv', 9)).toMatchObject({ added: 0, already: full.rows.length });
  });

  /** Written by hand as the export writes it: the sign Excel needs in front, CR LF, and a ' before what looks like a formula. */
  const written = [
    OWN_HEADER,
    `2026-12-31,'=SUM(A1),'+Plus,Shopping,-12.00,'=Everyday,'@home`,
    `2026-12-30,'-REFUND,,Unclear,1234.56,'=Everyday,"'=1+1, really"`,
    `2026-12-29,''=x,,Unclear,-0.05,'=Everyday,'''-y`,
    `2026-12-28,"""quoted, text""",,Unclear,-5.00,'=Everyday,"first line\r\nsecond ""line"""`,
    `2026-12-27,"SHOP  04 ",,Unclear,-6.00,'=Everyday," 12 "`,
    `2026-12-26,'\tTAB,,Unclear,-7.00,'=Everyday,'\tTAB`,
    `2026-12-25,OPENING BALANCE,,Unclear,8.00,'=Everyday,OPENING BALANCE`,
    `2026-12-24,'tis the shop,,Unclear,-9.00,'=Everyday,2026`,
    `2026-12-23,PENDING TOTAL,,Unclear,-10.00,'=Everyday,"${'long '.repeat(3_000)}"`
  ].join('\r\n');

  it.each([['as we write it', `\uFEFF${written}\r\n`], ['without the last line end', written]])('gives every text and cent back, %s', (_, text) => {
    const back = readStatement(text, 'finance-2026-12-31.csv');
    if ('problem' in back) throw new Error(back.problem);
    expect([back.format, back.account, back.skipped]).toEqual(['Own export, CSV', { name: '=Everyday' }, []]);
    expect([...back.lines].reverse().map(({ description, amount, memo }) => [description, amount, memo])).toEqual([
      ['=SUM(A1)', -1200, '@home'], ['-REFUND', 123456, '=1+1, really'], [`'=x`, -5, `''-y`],
      ['"quoted, text"', -500, 'first line\r\nsecond "line"'], ['SHOP  04 ', -600, ' 12 '], ['\tTAB', -700, '\tTAB'],
      ['OPENING BALANCE', 800, 'OPENING BALANCE'], [`'tis the shop`, -900, '2026'], ['PENDING TOTAL', -1000, 'long '.repeat(3_000)]
    ]);
  });

  it('gives back any mix of the signs that mean something in such a file', () => {
    const signs = [`'`, '=', '+', '-', '@', '\t', '\r', '\n', ' ', '"', ',', ';', '|', 'é', '7'];
    let seed = 7;
    const next = (below: number) => {
      seed = (seed * 48271) % 2147483647;
      return Math.floor((seed / 2147483647) * below);
    };
    const mix = () => Array.from({ length: next(7) }, () => signs[next(signs.length)]).join('');
    const cell = (text: string) => {
      const safe = /^'*[=+\-@\t\r]/.test(text) ? `'${text}` : text;
      return /[",\r\n]|^\s|\s$/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
    };
    const texts = Array.from({ length: 3_000 }, () => [`${mix()}x${mix()}`, `${mix()}x${mix()}`]);
    const text = [OWN_HEADER, ...texts.map(([one = '', two = '']) => `2026-12-31,${cell(one)},,Unclear,-1.00,Everyday,${cell(two)}`)].join('\r\n');
    const back = readStatement(`\uFEFF${text}\r\n`, 'finance.csv');
    if ('problem' in back) throw new Error(back.problem);
    expect(back.lines.map(({ description, memo }) => [description, memo])).toEqual(texts);
  });

  const list = (...accounts: string[]) => [OWN_HEADER, ...accounts.map((name, at) => `2026-12-1${at},SHOP ${at},,,-5.00,${name},`)].join('\r\n');
  const mixed = (count: number) =>
    ({ problem: `This file holds the lines of ${count} accounts, which would all end up in one, so restore a backup (JSON) instead: it brings everything back.` });

  it('is not taken in with the lines of several accounts', () => {
    expect(readStatement(list('Bank account ··4821', 'Credit card ··9931', 'Bank account ··4821'), 'finance.csv')).toEqual(mixed(2));
    expect(readStatement(list('Chase checking', 'Chase card', 'Everyday'), 'finance.csv')).toEqual(mixed(3));
    // an account from before can be called like the column
    expect(readStatement(list('Account', 'Chase card'), 'finance.csv')).toEqual(mixed(2));
  });

  it('is one account when only some lines name it, or when two lists of it were put into one file', () => {
    expect(readStatement(list('Everyday', '', 'Everyday'), 'finance.csv')).toMatchObject({ account: { name: 'Everyday' }, lines: { length: 3 } });
    expect(readStatement(list('', ''), 'finance.csv')).toMatchObject({ account: {}, lines: { length: 2 } });
    expect(readStatement(`${list('Everyday')}\r\n${list('Everyday', 'Everyday')}`, 'finance.csv')).toMatchObject({ account: { name: 'Everyday' }, lines: { length: 3 }, skipped: { length: 1 } });
  });

  it('leaves an apostrophe in the file of a bank alone', () => {
    const back = readStatement(`Date,Description,Amount,Running Bal.\n12/31/2026,'=x,-1.00,5.00\n12/30/2026,'-y,-1.00,6.00`, 'stmt.csv');
    expect(back).toMatchObject({ lines: [{ description: `'-y` }, { description: `'=x` }] });
  });
});
