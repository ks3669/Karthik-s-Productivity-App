import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { EMPTY_FINANCE } from '../types';
import { addStatement, OWN_HEADER, readBackup, readStatement } from './index';
import { MOST_LINES, TOO_LONG } from './lines';

const problem = (text: string, name = 'statement.csv') => {
  const file = readStatement(text, name);
  return 'problem' in file ? file.problem : `read ${file.lines.length}`;
};
/** What the browser makes of bytes that are no text. */
const asText = (...bytes: number[]) => new TextDecoder().decode(new Uint8Array(bytes));
const HEADER = 'Date,Description,Amount';
/** The same from a bank we know, for files that are too short to show what a minus means. */
const KNOWN = 'Date,Description,Amount,Running Bal.';

describe('files that are no statement', () => {
  it.each([
    ['a PDF', '%PDF-1.7\n1 0 obj', 'This is a PDF.'],
    ['a new Excel file', asText(0x50, 0x4b, 3, 4, 20, 0, 6, 0, 8, 0, 0, 0), 'This is an Excel or zip file.'],
    ['an old Excel file', asText(0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1), 'This is an Excel file.'],
    ['a JPEG', asText(0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46), 'This is a picture.'],
    ['a PNG', asText(0x89, 0x50, 0x4e, 0x47, 13, 10, 26, 10), 'This is a picture.'],
    ['a photo of an iPhone', asText(0, 0, 0, 0x24, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63), 'This is a picture.'],
    ['a page to sign in', '<!DOCTYPE html><html><body>Sign in</body></html>', 'This is a web page'],
    ['a QIF file', '!Type:Bank\nD12/31/2026\nT-5.00\n^', 'This is a QIF file.'],
    ['a backup', '{ "version": 1, "rows": [] }', 'This is a backup'],
    ['nothing', '', 'This file is empty.'],
    ['only spaces', ' \n\r\n \t', 'This file is empty.'],
    ['a letter', 'Dear bank,\nplease send me my statement.\nThank you, Sam', 'No dates and amounts were found'],
    ['one word', 'hello', 'No dates and amounts were found'],
    ['a list of trades', 'Date,Action,Symbol,Description,Quantity,Price,Amount\n12/01/2026,Buy,ABC,ABC INC,1,5.00,-5.00', 'This is a list of trades'],
    ['a header and nothing else', HEADER, 'There are no payments in this file.'],
    ['only rows that cannot be read', `${HEADER}\n02/30/2026,SHOP,-5.00`, 'No payment in this file could be read. Row 2: The day "02/30/2026" does not exist.']
  ])('says what is wrong with %s', (_, text, start) => expect(problem(text)).toContain(start));

  it('says what is wrong with bytes that mean nothing', () => {
    let seed = 7;
    const bytes = Array.from({ length: 3_000 }, () => (seed = (seed * 1103515245 + 12345) % 2147483648) >> 16 & 255);
    expect(problem(asText(1, 2, ...bytes))).toContain('This file is no text');
  });

  it('gives every problem in words that say what to do', () => {
    for (const text of ['%PDF-', '', 'hello', '!Type:Bank', '<html>', HEADER]) expect(problem(text)).toMatch(/[Dd]ownload/);
  });
});

describe('statements with something wrong in them', () => {
  it('leaves out single rows and says why', () => {
    const file = readStatement([KNOWN, '12/01/2026,GOOD,-5.00', '02/30/2026,BAD DAY,-5.00', 'soon,NO DAY,-5.00', '12/02/2026,NO AMOUNT,', '12/03/2026,ODD AMOUNT,-5.0x',
      '12/04/2026,NOTHING,0.00', KNOWN, 'Total,,-15.00', '12/05/2026,GOOD TOO,-6.00'].join('\n'), 'a.csv');
    if ('problem' in file) throw new Error(file.problem);
    expect(file.lines.map(({ description }) => description)).toEqual(['GOOD', 'GOOD TOO']);
    expect(file.skipped).toEqual([
      { row: 3, why: 'The day "02/30/2026" does not exist.' }, { row: 4, why: '"soon" is not a date.' }, { row: 5, why: 'This row has no amount.' },
      { row: 6, why: '"-5.0x" is not an amount.' }, { row: 7, why: 'The amount is zero.' }, { row: 8, why: 'These are the names of the columns again.' },
      { row: 9, why: 'This row is a total, not a payment.' }
    ]);
  });

  it('leaves out what never went through', () => {
    expect(problem('Date,Description,Amount,Running Bal.,Status\n12/01/2026,A,-5.00,,Declined\n12/01/2026,B,-5.00,,Completed\n12/01/2026,C,-5.00,,')).toBe('read 2');
  });

  it('keeps a shop that is called Total', () => {
    expect(problem(`${KNOWN}\n12/01/2026,TOTAL WINE 0412,-5.00\n12/01/2026,SHOP,-5.00`)).toBe('read 2');
  });

  it('reads a file that was saved with two bytes for each letter', () => {
    const text = `${KNOWN}\n12/01/2026,SHOP A,-5.00\n12/01/2026,SHOP B,-5.00`;
    const bytes = [0xff, 0xfe, ...[...text].flatMap((letter) => [letter.charCodeAt(0), 0])];
    expect(problem(asText(...bytes))).toBe('read 2');
  });

  it('takes signs that nobody can see out of the words', () => {
    const file = readStatement(`${KNOWN}\n12/01/2026,"TWO\nLINES\u0007 SHOP",-5.00\n12/01/2026,B,-5.00`, 'a.csv');
    expect('problem' in file ? file : file.lines[0]?.description).toBe('TWO LINES SHOP');
  });

  it('does not mix two accounts or another currency into one', () => {
    const account = (id: string) => `<BANKACCTFROM><ACCTID>${id}<ACCTTYPE>CHECKING</BANKACCTFROM><BANKTRANLIST><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261201<TRNAMT>-5.00<FITID>1<NAME>A</STMTTRN></BANKTRANLIST>`;
    expect(problem(`<OFX>${account('0001')}${account('0002')}</OFX>`)).toContain('This file holds 2 accounts.');
    expect(problem(`<OFX>${account('0001')}${account('0001')}</OFX>`)).toBe('read 2');
    const cells = 'Account Number,Transaction Description,Transaction Date,Transaction Type,Transaction Amount,Balance';
    expect(problem(`${cells}\n1111,A,12/01/26,Debit,5.00,1.00\n2222,B,12/01/26,Debit,5.00,1.00`)).toContain('This file holds 2 accounts.');
    expect(problem('Transaction Date,Posted Date,Card No.,Description,Category,Debit,Credit\n2026-12-01,2026-12-01,1111,A,X,5.00,\n2026-12-01,2026-12-01,2222,B,X,5.00,')).toBe('read 2');
    expect(problem(`<OFX><CURDEF>CAD${account('0001')}</OFX>`)).toContain('are in CAD');
    expect(problem('<OFX><INVSTMTRS></INVSTMTRS></OFX>')).toContain('investment account');
    expect(problem('<OFX><BANKTRANLIST></BANKTRANLIST></OFX>')).toContain('There are no payments in this file.');
  });

  it('takes away numbers that a bank gave to different payments', () => {
    const line = (id: string, amount: string) => `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261201<TRNAMT>${amount}<FITID>${id}<NAME>A</STMTTRN>`;
    const file = readStatement(`<OFX>${line('0', '-5.00')}${line('0', '-6.00')}${line('9', '-7.00')}</OFX>`, 'a.qfx');
    expect('problem' in file ? file : file.lines.map(({ bankId }) => bankId)).toEqual([undefined, undefined, '9']);
  });

  it('keeps two shops apart when the bank makes its number of the day and the amount', () => {
    const line = (name: string) => `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261201<TRNAMT>-5.00<FITID>20261201-500<NAME>${name}</STMTTRN>`;
    const file = (...names: string[]) => readStatement(`<OFX>${names.map(line).join('')}</OFX>`, 'a.qfx');
    const [both, twice] = [file('CORNER CUP', 'MAPLE PARKING'), file('CORNER CUP', 'CORNER CUP')];
    if ('problem' in both || 'problem' in twice) throw new Error('It could not be read.');
    const first = addStatement(EMPTY_FINANCE, both, 'a', 'a.qfx', 1);
    expect(first.data.rows.map(({ description }) => description)).toEqual(['CORNER CUP', 'MAPLE PARKING']);
    expect(addStatement(first.data, both, 'a', 'a.qfx', 2).added).toBe(0);
    // The same number, day, amount and words is the same payment, as before.
    expect(addStatement(EMPTY_FINANCE, twice, 'a', 'a.qfx', 1).added).toBe(1);
  });
});

/** The time that this process itself has worked. What the machine does for others meanwhile does not count. */
function workTime(): number {
  const { process } = globalThis as unknown as { process: { cpuUsage(): { user: number; system: number } } };
  const { user, system } = process.cpuUsage();
  return (user + system) / 1000;
}

/**
 * Whether something is done within this many milliseconds of work. There are three tries, because a busy machine also
 * works more slowly. But what takes longer and longer with the length of a file is too slow each time.
 */
function doneWithin(limit: number, run: () => void): boolean {
  return [1, 2, 3].some(() => {
    const start = workTime();
    run();
    return workTime() - start < limit;
  });
}

describe('very long and hostile files', () => {
  const rows = (count: number) => Array.from({ length: count }, (_, at) =>
    `${String(at % 12 + 1).padStart(2, '0')}/${String(at % 28 + 1).padStart(2, '0')}/2026,"SHOP ${at}, AUSTIN TX",-${at % 900 + 1}.${String(at % 100).padStart(2, '0')}`);

  it('reads 50,000 lines in well under two seconds, and refuses one more', () => {
    const most = [HEADER, ...rows(MOST_LINES)].join('\n');
    let answer = '';
    expect(doneWithin(2_000, () => { answer = problem(most); })).toBe(true);
    expect(answer).toBe(`read ${MOST_LINES}`);
    expect(problem(`${most}\n12/01/2026,ONE MORE,-5.00`)).toBe(TOO_LONG);
  });

  it('does the same for a QFX file, also when all of it is one single line', () => {
    const payment = (at: number) => `<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261201<TRNAMT>-5.00<FITID>${at}<NAME>SHOP ${at}</STMTTRN>`;
    const payments = Array.from({ length: MOST_LINES }, (_, at) => payment(at)).join('');
    let answer = '';
    expect(doneWithin(2_000, () => { answer = problem(`<OFX>${payments}</OFX>`); })).toBe(true);
    expect(answer).toBe(`read ${MOST_LINES}`);
    expect(problem(`<OFX>${payments}${payment(1)}</OFX>`)).toBe(TOO_LONG);
  });

  it.each([
    ['marks that are never closed', `${HEADER}\n${'"a,'.repeat(700_000)}`],
    ['marks in pairs', `${HEADER}\n${'"'.repeat(2_000_001)}`],
    ['separators only', `${HEADER}\n${','.repeat(2_000_000)}`],
    ['one endless word', `${HEADER}\n${'x'.repeat(2_000_000)}`],
    ['one endless number', `${HEADER}\n12/01/2026,SHOP,${'1,'.repeat(1_000_000)}`],
    ['spaces in front of nothing', `${HEADER}\n${' '.repeat(2_000_000)}x`],
    ['tags that are never closed', `<OFX>${'<a'.repeat(1_000_000)}`],
    ['tags in tags', `<OFX>${'<a>'.repeat(700_000)}`],
    ['open comments', `<OFX>${'<!--'.repeat(500_000)}`],
    ['open texts', `<OFX>${'<a><![CDATA['.repeat(200_000)}`],
    ['signs that are never finished', `<OFX><STMTTRN><NAME>${'&#'.repeat(1_000_000)}</STMTTRN>`]
  ])('is not slowed down by %s', (_, text) => expect(doneWithin(2_000, () => problem(text))).toBe(true));

  it.each([['payments sent by a bank', 'DES: ID: '.repeat(2_500)], ['dots', `${'.'.repeat(20_000)}x`], ['one long word', 'x'.repeat(20_000)]])(
    'never lets a description made of %s get longer than those of a bank', (_, words) => {
      const files = [
        readStatement(`${OWN_HEADER}\n2026-12-01,${words},,Unclear,-5.00,Everyday,${words}`, 'finance.csv'),
        readStatement(`${KNOWN}\n12/01/2026,${words},-5.00,9.00`, 'a.csv'),
        readStatement(`<OFX><STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261201<TRNAMT>-5.00<NAME>${words}</STMTTRN></OFX>`, 'a.qfx')
      ];
      for (const file of files) {
        if ('problem' in file) throw new Error(file.problem);
        expect(file.lines[0]!.description.length).toBeGreaterThan(990);
        expect(file.lines[0]!.description.length).toBeLessThanOrEqual(1_000);
        const { data } = addStatement({ ...EMPTY_FINANCE, accounts: [{ id: 'a', name: 'Everyday', kind: 'checking' }] }, file, 'a', 'a', 1);
        expect(readBackup(JSON.stringify(data))).toEqual(data);
        const longer = { ...data, rows: data.rows.map((row) => ({ ...row, description: words })) };
        expect(readBackup(JSON.stringify(longer))).toMatchObject({ problem: expect.stringContaining('rows 1, description') });
      }
      // What the person wrote about a payment is theirs, so it can be much longer.
      expect(files[0]).toMatchObject({ lines: [{ memo: words.slice(0, 20_000) }] });
      // Many of them in one file take no longer than any other file.
      const row = `12/01/2026,${words.slice(0, 1_000)},-5.00,9.00`;
      const many = [KNOWN, ...Array.from({ length: 2_000 }, () => row)].join('\n');
      expect(doneWithin(2_000, () => {
        const file = readStatement(many, 'a.csv');
        if (!('problem' in file)) addStatement(addStatement(EMPTY_FINANCE, file, 'a', 'a', 1).data, file, 'a', 'b', 2);
      })).toBe(true);
    }
  );

  it('never throws, whatever is cut out of a real file or put into it', () => {
    let seed = 42;
    const next = (below: number) => Math.floor(((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648) * below);
    const odd = ['"', ',', '\n', '\0', '<', '>', '&', '-', '(', '\u{1F600}', '\uD800', '99999999999999999999', '__proto__'];
    for (const name of ['checking-three-months.csv', 'checking-december.qfx', 'card-new-form.qfx', 'bofa-checking.csv']) {
      const text = readFileSync(`src/domain/finance/read/samples/${name}`, 'utf8').slice(0, 3_000);
      for (let round = 0; round < 250; round += 1) {
        const at = next(text.length);
        const file = readStatement(text.slice(0, at) + (odd[next(odd.length)] ?? '') + text.slice(at + next(40)), name);
        if ('problem' in file) expect(file.problem.length).toBeGreaterThan(20);
        else for (const { date, amount } of file.lines) expect(/^\d{4}-\d\d-\d\d$/.test(date) && Number.isSafeInteger(amount) && amount !== 0).toBe(true);
      }
    }
  });
});
