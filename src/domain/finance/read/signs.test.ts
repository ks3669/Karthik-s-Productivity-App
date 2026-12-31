import { describe, expect, it } from 'vitest';
import { readStatement } from './index';
import { CANNOT_TELL } from './sign';

const amounts = (text: string, name = 'file.csv') => {
  const file = readStatement(text, name);
  return 'problem' in file ? file.problem : Object.fromEntries(file.lines.map(({ description, amount }) => [description, amount]));
};
const table = (header: string, ...rows: string[]) => amounts([header, ...rows].join('\n'));
const day = '12/01/2026';

describe('which way the money went', () => {
  it('takes one column with a minus as it is', () => {
    expect(table('Date,Description,Amount', `${day},SHOP A,-5.00`, `${day},SHOP B,-6.00`, `${day},PAYROLL ACME,900.00`))
      .toEqual({ 'SHOP A': -500, 'SHOP B': -600, 'PAYROLL ACME': 90000 });
  });

  it('turns a card file round where purchases have no minus', () => {
    expect(table('Date,Description,Amount', `${day},SHOP A,5.00`, `${day},SHOP B,6.00`, `${day},AUTOPAY,-11.00`)).toEqual({ 'SHOP A': -500, 'SHOP B': -600, AUTOPAY: 1100 });
    expect(table('Date,Description,Amount', `${day},SHOP A,5.00`, `${day},SHOP B,6.00`, `${day},"PAYMENT, THANK YOU",-11.00`))
      .toEqual({ 'SHOP A': -500, 'SHOP B': -600, 'PAYMENT, THANK YOU': 1100 });
  });

  it('does not take a bill that was paid from an account for the paid bill of a card', () => {
    // mostly money that came in, and a payment that names a company: this is an account, or nobody can tell
    expect(table('Date,Description,Amount', `${day},SAM SAMPLE,50.00`, `${day},JORDAN SAMPLE,60.00`, `${day},LEE SAMPLE,60.00`, `${day},ONLINE PAYMENT CITY POWER,-80.00`)).toBe(CANNOT_TELL);
    expect(table('Date,Description,Amount', `${day},ZELLE FROM SAM,50.00`, `${day},ZELLE FROM LEE,60.00`, `${day},ZELLE FROM JO,60.00`, `${day},ONLINE PAYMENT CITY POWER,-80.00`))
      .toMatchObject({ 'ZELLE FROM SAM': 5000, 'ONLINE PAYMENT CITY POWER': -8000 });
  });

  it('reads two columns, whatever sign stands in them', () => {
    const lines = { SHOP: -500, PAY: 90000 };
    expect(table('Date,Description,Debit,Credit', `${day},SHOP,5.00,`, `${day},PAY,,900.00`)).toEqual(lines);
    expect(table('Date,Description,Withdrawals,Deposits', `${day},SHOP,-5.00,`, `${day},PAY,,900.00`)).toEqual(lines);
    expect(table('Date,Description,Money out,Money in', `${day},SHOP,5.00,0.00`, `${day},PAY,-,900.00`)).toEqual(lines);
    expect(table('Date,Description,Debit,Credit', `${day},SHOP,5.00,`, `${day},PAY,,-900.00`)).toEqual(lines);
  });

  it('says so when two columns contradict themselves', () => {
    const file = readStatement(`Date,Description,Debit,Credit\n${day},A,5.00,\n${day},B,6.00,\n${day},C,-7.00,\n${day},D,8.00,9.00\n${day},E,,\n${day},F,,50.00\n${day},G,,60.00\n${day},DEPOSIT TAKEN BACK,,-50.00`, 'a.csv');
    expect('problem' in file ? [] : file.lines.map(({ description }) => description)).toEqual(['A', 'B', 'F', 'G']);
    expect('problem' in file ? [] : file.skipped.map(({ row }) => row)).toEqual([4, 5, 6, 9]);
  });

  it('asks the type when the amounts have no sign', () => {
    expect(table('Date,Type,Description,Amount', `${day},Debit,SHOP,5.00`, `${day},Credit,PAY,900.00`)).toEqual({ SHOP: -500, PAY: 90000 });
    expect(table('Date,Type,Description,Amount', `${day},Sale,SHOP,5.00`, `${day},Return,BACK,4.00`, `${day},Payment,BILL,9.00`)).toEqual({ SHOP: -500, BACK: 400, BILL: 900 });
    expect(table('Date,Type,Description,Amount', `${day},Withdrawal,SHOP,5.00`, `${day},Payment,BILL,9.00`)).toBe(CANNOT_TELL);
  });

  it('believes CR and DR', () => {
    expect(table('Date,Description,Amount', `${day},SHOP,5.00 DR`, `${day},PAY,900.00 CR`)).toEqual({ SHOP: -500, PAY: 90000 });
  });

  it('asks the balance when nothing else says it, and leaves out the one line it cannot know', () => {
    const rows = ['12/01/2026,START SHOP,5.00,100.00', '12/02/2026,ACME PAYROLL,50.00,150.00', '12/03/2026,SHOP,20.00,130.00', '12/04/2026,SHOP B,30.00,100.00', '12/05/2026,SHOP C,1.00,99.00', '12/06/2026,X,1.00,98.00'];
    const expected = { 'ACME PAYROLL': 5000, SHOP: -2000, 'SHOP B': -3000, 'SHOP C': -100, X: -100 };
    expect(table('Date,Description,Amount,Balance', ...rows)).toEqual(expected);
    expect(table('Date,Description,Amount,Balance', ...[...rows].reverse())).toEqual(expected);
  });

  it('does not let the balance decide alone, because on a card it is what somebody owes', () => {
    const rows = ['12/01/2026,SHOP,5.00,100.00', '12/02/2026,SHOP B,50.00,150.00', '12/03/2026,SHOP C,20.00,130.00', '12/04/2026,SHOP D,30.00,160.00'];
    expect(table('Date,Description,Amount,Balance', ...rows)).toBe(CANNOT_TELL);
    expect(table('Date,Description,Amount,Balance', ...rows, '12/05/2026,PAYMENT THANK YOU,160.00,0.00')).toEqual({ 'SHOP B': -5000, 'SHOP C': 2000, 'SHOP D': -3000, 'PAYMENT THANK YOU': 16000 });
  });

  it('never guesses when a file has only numbers without a sign', () => {
    expect(table('Date,Description,Amount', `${day},SHOP,5.00`, `${day},ACME,900.00`)).toBe(CANNOT_TELL);
  });

  it('asks for more than two lines before the numbers alone say something', () => {
    expect(table('Date,Description,Amount', `${day},SHOP,-5.00`, `${day},SHOP B,-6.00`)).toBe(CANNOT_TELL);
    expect(table('Date,Description,Amount', `${day},SHOP,-5.00`, `${day},SHOP B,-6.00`, `${day},SHOP C,-7.00`)).toEqual({ SHOP: -500, 'SHOP B': -600, 'SHOP C': -700 });
  });

  it('says that it cannot tell when the words contradict each other', () => {
    expect(table('Date,Description,Amount', `${day},SERVICE FEE,5.00`, `${day},PAYROLL,900.00`, `${day},ATM,-20.00`, `${day},REFUND,-20.00`)).toBe(CANNOT_TELL);
  });

  it('follows a Discover or American Express file that does it the usual way', () => {
    expect(table('Trans. Date,Post Date,Description,Amount,Category', `${day},${day},SHOP A,-5.00,X`, `${day},${day},SHOP B,-6.00,X`, `${day},${day},INTERNET PAYMENT - THANK YOU,11.00,X`))
      .toEqual({ 'SHOP A': -500, 'SHOP B': -600, 'INTERNET PAYMENT - THANK YOU': 1100 });
  });

  it('keeps a Chase card with refunds only as money in', () => {
    expect(table('Transaction Date,Post Date,Description,Category,Type,Amount,Memo', `${day},${day},SHOP,X,Return,5.00,`)).toEqual({ SHOP: 500 });
  });

  const ofx = (...payments: Array<[string, string, string]>) =>
    amounts(`<OFX><BANKTRANLIST>${payments.map(([type, amount, name], at) => `<STMTTRN><TRNTYPE>${type}<DTPOSTED>20261201<TRNAMT>${amount}<FITID>${at}<NAME>${name}</STMTTRN>`).join('')}</BANKTRANLIST></OFX>`, 'a.qfx');

  it('takes the signs of a QFX file, unless its own words say they are missing', () => {
    expect(ofx(['DEBIT', '-5.00', 'SHOP'], ['OTHER', '-6.00', 'B'], ['CREDIT', '9.00', 'PAY'])).toEqual({ SHOP: -500, B: -600, PAY: 900 });
    expect(ofx(['DEBIT', '5.00', 'SHOP'], ['DEBIT', '6.00', 'B'], ['CREDIT', '9.00', 'PAY'])).toEqual({ SHOP: -500, B: -600, PAY: 900 });
    expect(ofx(['DEBIT', '5.00', 'SHOP'], ['DEBIT', '6.00', 'B'], ['CREDIT', '-9.00', 'PAY'])).toEqual({ SHOP: -500, B: -600, PAY: 900 });
    // a refund that the bank calls a debit
    expect(ofx(['DEBIT', '-5.00', 'SHOP'], ['DEBIT', '-6.00', 'B'], ['DEBIT', '4.00', 'BACK'])).toEqual({ SHOP: -500, B: -600, BACK: 400 });
  });

  it('leaves out a payment of a QFX file whose sign and words contradict each other', () => {
    expect(ofx(['DEBIT', '5.00', 'SHOP'])).toContain('The file does not show if this is money in or money out.');
    expect(ofx(['DEBIT', '5.00', 'SHOP'], ['DEBIT', '6.00', 'B'], ['DEBIT', '7.00', 'C'], ['DEBIT', '-4.00', 'ODD'], ['OTHER', '4.00', 'WHAT'])).toEqual({ SHOP: -500, B: -600, C: -700 });
  });
});

describe('columns of banks nobody knows', () => {
  it('finds them by what stands in them when there is no header', () => {
    expect(amounts(`${day},SHOP A,5.00,,95.00\n${day},SHOP B,6.00,,89.00\n${day},ACME,,900.00,989.00`)).toEqual({ 'SHOP A': -500, 'SHOP B': -600, ACME: 90000 });
    expect(amounts(`${day}\tCARD 0000\tSHOP AND SONS\t-5.00\n${day}\tCARD 0000\tOTHER SHOP\t-6.00\n${day}\tCARD 0000\tSHOP C\t-7.00`)).toEqual({ 'SHOP AND SONS': -500, 'OTHER SHOP': -600, 'SHOP C': -700 });
  });

  it('finds them under names it does not know', () => {
    const file = readStatement(`My bank\nWhen,What,How much\n${day},SHOP A,-5.00\n${day},SHOP B,-6.00\n${day},SHOP C,-7.00`, 'a.csv');
    expect(file).toMatchObject({ lines: [{ description: 'SHOP A', amount: -500 }, { description: 'SHOP B', amount: -600 }, { description: 'SHOP C', amount: -700 }], skipped: [] });
  });

  it('does not take the way of paying for an amount', () => {
    expect(table('Date,Description,Amount,Payment', `${day},SHOP,-5.00,Visa`, `${day},B,-6.00,Cash`, `${day},C,-7.00,Visa`)).toEqual({ SHOP: -500, B: -600, C: -700 });
  });

  it('does not take a foreign amount or a category for the line', () => {
    expect(table('Date,Category,Merchant,Original Amount,Amount (USD)', `${day},Food,SHOP,-99.00,-5.00`, `${day},Food,B,-99.00,-6.00`, `${day},Food,C,-99.00,-7.00`)).toEqual({ SHOP: -500, B: -600, C: -700 });
  });

  it('reads the day first only when the file proves it', () => {
    const file = readStatement('Date;Description;Amount\n05/12/2026;SHOP;-5,00\n06/12/2026;C;-5,00\n31/12/2026;B;-6,00', 'a.csv');
    expect('problem' in file ? file : file.lines.map(({ date }) => date)).toEqual(['2026-12-05', '2026-12-06', '2026-12-31']);
  });
});
