import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EMPTY_FINANCE } from '../types';
import type { FinanceData, StatementFile, StatementLine } from '../types';
import { addStatement, OWN_HEADER, readStatement } from './index';
import { shopFirst } from './shop';

const read = (text: string, name = 'export.csv'): StatementFile => {
  const file = readStatement(text, name);
  if ('problem' in file) throw new Error(file.problem);
  return file;
};
const written = (name: string) => readFileSync(`src/domain/finance/read/samples/${name}`, 'utf8');
const sample = (name: string) => read(written(name), name);
const words = (text: string) => read(text).lines.map(({ description, memo }) => [description, memo]);

const EMPTY: FinanceData = { ...EMPTY_FINANCE, accounts: [{ id: 'a', name: 'Everyday', kind: 'checking' }] };
const add = (data: FinanceData, file: StatementFile) => addStatement(data, file, 'a', 'file', data.imports.length);
const fileOf = (...lines: StatementLine[]): StatementFile => ({ format: 'CSV', account: {}, lines, skipped: [] });
const line = { date: '2026-12-21', amount: -8412 };

describe('the shop in the memo', () => {
  it.each([
    'Point Of Sale Withdrawal', 'POS PURCH', 'POS PURCHASE 06/11', 'POS Withdrawal - 0042', 'Debit Card Withdrawal:', 'DEBIT PURCHASE -VISA', 'VISA PURCHASE (NON-PIN)',
    'Withdrawal Debit Card XXXX1234', 'ACH DEBIT', 'External Withdrawal', 'ELECTRONIC WITHDRAWAL', 'WEB AUTHORIZED PMT', 'Withdrawal Bill Payment #1002', '**UNASSIGNED**'
  ])('comes into the description when that is only %s', (kind) => {
    expect(shopFirst({ description: kind, memo: 'H&M 0112 AUSTIN TX' })).toEqual({ description: 'H&M 0112 AUSTIN TX', memo: kind });
  });

  it.each([
    ['a shop', 'GREENLEAF MARKET', 'Point Of Sale Withdrawal'], ['the beginning of a shop', 'Point Of Sale Withdrawal Pine', 'STREET BIKES AUSTIN TXUS'],
    ['a kind and a shop', 'ACH DEBIT TIDEWELL MUTUAL', 'INSURANCE'], ['cash', 'ATM Withdrawal', '400 MAPLE ST AUSTIN TX'], ['a check', 'CHECK', 'MAPLE COURT'],
    ['a fee', 'MONTHLY SERVICE FEE', 'EVERYDAY CHECKING PLUS'], ['moved money', 'Withdrawal Transfer', 'To Holiday Savings'], ['one word that can be anything', 'DEPOSIT', 'MAPLE STREET BRANCH'],
    ['a shop that is called like a kind', 'POS MARKET', 'AUSTIN TX']
  ])('stays there when the description says %s', (_, description, memo) => expect(shopFirst({ description, memo })).toEqual({ description, memo }));

  it.each(['CARD 1234', 'TRANSFER TO SAVINGS 0001', '12/19 #400', 'XXXX1234 REF 99', 'ACH Debit', 'PPD ID: 000123'])('stays there when it names no shop: %s', (memo) => {
    expect(shopFirst({ description: 'POS PURCHASE', memo })).toEqual({ description: 'POS PURCHASE', memo });
  });

  it('is there without a memo too', () => expect(shopFirst({ description: 'POS PURCHASE' })).toEqual({ description: 'POS PURCHASE' }));

  it('never comes from what a person wrote', () => {
    for (const name of ['Note', 'Notes', 'Comments']) {
      expect(words(`Date,Description,${name},Amount\n12/21/2026,Debit card purchase,birthday of Sam,-84.12\n12/20/2026,Debit card purchase,,-5.00`)[1]).toEqual(['Debit card purchase', 'birthday of Sam']);
    }
    expect(words(`${OWN_HEADER}\n2026-12-21,Debit card purchase,,Unclear,-84.12,Everyday,birthday of Sam`)).toEqual([['Debit card purchase', 'birthday of Sam']]);
  });

  it('moves only after the signs are found, because the kind of payment shows them', () => {
    const file = read('Date,Description,Memo,Amount\n12/21/2026,Point Of Sale Withdrawal,GREENLEAF MARKET,84.12\n12/20/2026,Point Of Sale Withdrawal,CORNER CUP,4.50\n12/11/2026,External Deposit,BRIGHTWATER LOGISTICS,-2148.36');
    expect(file.lines.map(({ description, amount }) => [description, amount])).toEqual([['BRIGHTWATER LOGISTICS', 214836], ['CORNER CUP', -450], ['GREENLEAF MARKET', -8412]]);
  });
});

describe('a bank that writes the shop into the memo', () => {
  const [csv, qfx] = [sample('credit-union.csv'), sample('credit-union.qfx')];

  it.each([['CSV first', csv, qfx], ['QFX first', qfx, csv]])('has the same lines in both files, %s', (_, one, other) => {
    const first = add(EMPTY, one);
    expect(first).toMatchObject({ added: 10, already: 0 });
    expect(add(first.data, other)).toMatchObject({ added: 0, already: 10 });
    expect(add(first.data, one)).toMatchObject({ added: 0, already: 10 });
  });

  it('gives a line the same words and the same id from both files', () => {
    const about = (file: StatementFile) => add(EMPTY, file).data.rows.map(({ id, description, memo }) => [id, description, memo]);
    expect(about(csv)).toEqual(about(qfx));
  });

  it('knows a line again when another file has kind and shop in one text, whole or cut', () => {
    const split = { ...line, ...shopFirst({ description: 'POS PURCHASE', memo: 'GREENLEAF MARKET 04 AUSTIN TX' }) };
    const whole = { ...line, description: 'POS PURCHASE GREENLEAF MARKET 04 AUSTIN TX' };
    const cut = { ...line, description: 'POS PURCHASE GREENLEAF MARKET 04' };
    for (const [one, other] of [[split, whole], [split, cut]] as const) {
      expect(add(add(EMPTY, fileOf(one)).data, fileOf({ ...other, bankId: '7' })).added).toBe(0);
      expect(add(add(EMPTY, fileOf({ ...other, bankId: '7' })).data, fileOf(one)).added).toBe(0);
      expect(add(add(EMPTY, fileOf({ ...one, bankId: '7' })).data, fileOf(other)).added).toBe(0);
    }
    expect(add(add(EMPTY, fileOf(split)).data, fileOf({ ...line, description: 'POS PURCHASE CORNER CUP', bankId: '7' })).added).toBe(1);
  });

  it('knows a line again that was saved with the two the other way round', () => {
    const saved = { ...line, description: 'Point Of Sale Withdrawal', memo: 'GREENLEAF MARKET 04' };
    const now = { ...line, ...shopFirst(saved) };
    expect(now.description).toBe('GREENLEAF MARKET 04');
    expect(add(add(EMPTY, fileOf(saved)).data, fileOf(now)).added).toBe(0);
    expect(add(add(EMPTY, fileOf({ ...saved, bankId: '7' })).data, fileOf({ ...now, bankId: '7' })).added).toBe(0);
  });

  it('keeps two shops of one day apart that took the same amount', () => {
    const [one, two] = csv.lines.filter(({ amount }) => amount === -1850);
    if (!one || !two) throw new Error('The sample has two of them');
    expect(add(add(EMPTY, fileOf(one)).data, fileOf(two)).added).toBe(1);
  });
});

describe('a bank that writes the shop into the description', () => {
  it('keeps every name of the December file as the bank wrote it, and the rest of a cut name in the memo', () => {
    const names = [...written('checking-december.qfx').matchAll(/<NAME>(.+)/g)].map(([, name]) => name?.trim().replaceAll('&amp;', '&'));
    const memos = [...written('checking-december.qfx').matchAll(/<MEMO>(.+)/g)].map(([, memo]) => memo?.trim());
    const { lines } = sample('checking-december.qfx');
    expect(lines).toHaveLength(47);
    expect(lines.map(({ description }) => description).sort()).toEqual(names.sort());
    expect(lines.flatMap(({ memo }) => memo ?? []).sort()).toEqual(memos.sort());
  });

  it('still finds the 47 lines of December in the three months, in either order', () => {
    const [months, december] = [sample('checking-three-months.csv'), sample('checking-december.qfx')];
    expect(add(add(EMPTY, months).data, december)).toMatchObject({ added: 0, already: 47 });
    expect(add(add(EMPTY, december).data, months)).toMatchObject({ added: 93, already: 47 });
  });

  it('reads the QFX file of US Bank like its CSV, without the advertising', () => {
    const payment = (name: string, memo: string, id: number) => `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261221<TRNAMT>-84.12<FITID>${id}<NAME>${name}<MEMO>Download from usbank.com. ${memo}</STMTTRN>`;
    const qfx = read(`OFXHEADER:100\n<OFX><BANKTRANLIST>${payment('WEB AUTHORIZED PMT GREENLEAF', 'GREENLEAF', 1)}${payment('ELECTRONIC WITHDRAWAL', 'GREENLEAF', 2)}</BANKTRANLIST></OFX>`, 'a.qfx');
    const row = (name: string, memo: string) => `"2026-12-21","DEBIT","${name}","Download from usbank.com. ${memo}","-84.12"`;
    const csv = read(`"Date","Transaction","Name","Memo","Amount"\n${row('WEB AUTHORIZED PMT GREENLEAF', 'GREENLEAF')}\n${row('ELECTRONIC WITHDRAWAL', 'GREENLEAF')}`);
    const expected = [['WEB AUTHORIZED PMT GREENLEAF', 'GREENLEAF'], ['GREENLEAF', 'ELECTRONIC WITHDRAWAL']];
    for (const { lines } of [qfx, csv]) expect(lines.map(({ description, memo }) => [description, memo])).toEqual(expected);
  });
});
