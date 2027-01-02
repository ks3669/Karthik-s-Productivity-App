import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { FileAccount, StatementFile, StatementLine } from '../types';
import { readStatement } from './index';

const sample = (name: string) => readFileSync(`src/domain/finance/read/samples/${name}`, 'utf8');

function read(text: string, fileName: string): StatementFile {
  const file = readStatement(text, fileName);
  if ('problem' in file) throw new Error(file.problem);
  return file;
}

/** A line in one short text: day, cents, words, and what else it has. */
const short = ({ date, amount, description, memo, checkNumber, balance, bankId }: StatementLine) =>
  [date, amount, description, memo && `memo: ${memo}`, checkNumber && `check: ${checkNumber}`, balance !== undefined && `left: ${balance}`, bankId && `id: ${bankId}`]
    .filter((part) => part !== undefined && part !== false && part !== '').join(' | ');

const PENDING = 'This payment is still pending. It comes again once the bank has booked it.';

interface Expected {
  format: string;
  account: FileAccount;
  lines: string[];
  skipped?: StatementFile['skipped'];
}

/** Samples with too many lines to write them all down here. Further below they have tests of their own. */
const STORIES = ['checking-three-months.csv', 'checking-new-flags.csv', 'checking-december.qfx', 'chase4821_sam-bank.csv', 'chase9931_sam-card.csv'];

const SAMPLES: Record<string, Expected> = {
  'chase-card.csv': {
    format: 'Chase card, CSV', account: { bank: 'Chase', kind: 'card' },
    lines: ['2026-12-10 | -2900 | LATE FEE', '2026-12-13 | -104205 | BLUE LANTERN, AUSTIN', '2026-12-15 | 5900 | HARBOR OUTFITTERS 0112',
      '2026-12-18 | 41236 | Payment Thank You-Mobile', '2026-12-21 | -8412 | GREENLEAF MARKET 04']
  },
  'bofa-checking.csv': {
    format: 'Bank of America checking, CSV', account: { bank: 'Bank of America', kind: 'checking' },
    lines: ['2026-12-02 | -150000 | MAPLE COURT APTS DES:RENT ID:XXXXX4321 INDN:SAM SAMPLE CO ID:XXXXX98765 WEB | left: -30000',
      '2026-12-11 | 214836 | BRIGHTWATER LOG DES:PAYROLL ID:XXXXX2345 INDN:SAM SAMPLE CO ID:XXXXX11223 PPD | left: 184836',
      '2026-12-14 | -3499 | IRONWOOD FITNESS CLUB 12/12 PURCHASE AUSTIN TX | left: 181337'],
    skipped: [{ row: 8, why: 'This row is a balance, not a payment.' }]
  },
  'bofa-card.csv': {
    format: 'Bank of America card, CSV', account: { bank: 'Bank of America', kind: 'card' },
    lines: ['2026-12-15 | 5900 | HARBOR OUTFITTERS 0112   AUSTIN       TX', '2026-12-18 | 41236 | PAYMENT - THANK YOU',
      '2026-12-21 | -8412 | GREENLEAF MARKET 04      AUSTIN       TX']
  },
  'wells-fargo.csv': {
    format: 'Wells Fargo, CSV', account: { bank: 'Wells Fargo' },
    lines: ['2026-12-11 | 214836 | BRIGHTWATER LOGISTICS PAYROLL SAM SAMPLE', '2026-12-18 | -22500 | CHECK # 1043 | check: 1043',
      '2026-12-21 | -8412 | GREENLEAF MARKET 04 AUSTIN TX CARD 0000']
  },
  'wells-fargo-named.csv': {
    format: 'Wells Fargo, CSV', account: { bank: 'Wells Fargo' },
    lines: ['2026-12-18 | -22500 | CHECK | check: 1043', '2026-12-21 | -8412 | GREENLEAF MARKET 04 AUSTIN TX'],
    skipped: [{ row: 2, why: PENDING }]
  },
  'citi-card.csv': {
    format: 'Citi card, CSV', account: { bank: 'Citi', kind: 'card' },
    lines: ['2026-12-15 | 5900 | HARBOR OUTFITTERS    AUSTIN       TX', '2026-12-18 | 41236 | ONLINE PAYMENT, THANK YOU',
      '2026-12-21 | -8412 | GREENLEAF MARKET 04  AUSTIN       TX'],
    skipped: [{ row: 2, why: PENDING }, { row: 6, why: 'The amount is zero.' }]
  },
  'capital-one-card.csv': {
    format: 'Capital One card, CSV', account: { bank: 'Capital One', kind: 'card', lastDigits: '7730' },
    lines: ['2026-12-15 | 5900 | HARBOR OUTFITTERS', '2026-12-18 | 41236 | CAPITAL ONE MOBILE PYMT', '2026-12-21 | -8412 | GREENLEAF MARKET 04']
  },
  'capital-one-checking.csv': {
    format: 'Capital One checking, CSV', account: { bank: 'Capital One', kind: 'checking', lastDigits: '9034' },
    lines: ['2026-12-11 | 214836 | Deposit from BRIGHTWATER PAYROLL | left: 194445',
      '2026-12-21 | -13108 | Withdrawal from CITY POWER BILLPAY | left: 181337', '2026-12-31 | 42 | Monthly Interest Paid | left: 181379']
  },
  'amex.csv': {
    format: 'American Express card, CSV', account: { bank: 'American Express', kind: 'card', lastDigits: '1001' },
    lines: ['2026-12-15 | 5900 | HARBOR OUTFITTERS AUSTIN TX', '2026-12-18 | 41236 | AUTOPAY PAYMENT - THANK YOU',
      '2026-12-21 | -8412 | GREENLEAF MARKET 04 AUSTIN TX']
  },
  // only purchases, so not one minus in the whole file
  'amex-details.csv': {
    format: 'American Express card, CSV', account: { bank: 'American Express', kind: 'card', lastDigits: '1001' },
    lines: ['2026-12-20 | -4203 | TST* BLUE LANTERN NOODLES AUSTIN TX', '2026-12-21 | -8412 | GREENLEAF MARKET 04 AUSTIN TX']
  },
  'discover.csv': {
    format: 'Discover card, CSV', account: { bank: 'Discover', kind: 'card' },
    lines: ['2026-12-15 | 5900 | HARBOR OUTFITTERS AUSTIN TX', '2026-12-18 | 41236 | INTERNET PAYMENT - THANK YOU',
      '2026-12-21 | -8412 | GREENLEAF MARKET 04 AUSTIN TX']
  },
  'us-bank.csv': {
    format: 'US Bank, CSV', account: { bank: 'US Bank' },
    lines: ['2026-12-11 | 214836 | BRIGHTWATER LOGISTICS | memo: ELECTRONIC DEPOSIT', '2026-12-18 | -22500 | CHECK', '2026-12-21 | -8412 | GREENLEAF MARKET 04 AUSTIN TX']
  },
  'us-bank-old.csv': {
    format: 'US Bank, CSV', account: { bank: 'US Bank' },
    lines: ['2026-08-01 | 41236 | PAYMENT THANK YOU | memo: WEB AUTOMTC; ; ; ; ;', '2026-08-21 | -8412 | GREENLEAF MARKET 04'],
    skipped: [{ row: 3, why: 'The amount is zero.' }]
  },
  'pnc.csv': {
    format: 'PNC checking, CSV', account: { bank: 'PNC', kind: 'checking' },
    lines: ['2026-12-11 | 214836 | DIRECT DEPOSIT - PAYROLL BRIGHTWATER | left: 181337', '2026-12-21 | -8412 | DEBIT CARD PURCHASE GREENLEAF MARKET 04 | left: 172925']
  },
  'td.csv': {
    format: 'TD checking, CSV', account: { bank: 'TD', kind: 'checking', lastDigits: '9034' },
    lines: ['2026-12-11 | 214836 | ACH DEPOSIT, BRIGHTWATER PAYROLL | left: 203837', '2026-12-18 | -22500 | CHECK 1043 | check: 1043 | left: 181337',
      '2026-12-21 | -8412 | VISA DDA PUR AP 000000 GREENLEAF MARKET AUSTIN * TX | left: 172925']
  },
  'ally.csv': {
    format: 'Ally checking, CSV', account: { bank: 'Ally', kind: 'checking' },
    lines: ['2026-12-05 | -30000 | Requested transfer to SAMPLE BANK account XXXXXX4821', '2026-12-11 | 214836 | BRIGHTWATER LOGISTICS PAYROLL',
      '2026-12-21 | -8412 | GREENLEAF MARKET, 1 SAMPLE ST, AUSTIN, TX, USA']
  },
  'schwab.csv': {
    format: 'Charles Schwab checking, CSV', account: { bank: 'Charles Schwab', kind: 'checking' },
    lines: ['2026-12-11 | 214836 | BRIGHTWATER LOGISTICS PAYROLL | left: 203837', '2026-12-18 | -22500 | Check Paid #1043 | check: 1043 | left: 181337',
      '2026-12-21 | -8412 | GREENLEAF MARKET 04 AUSTIN | left: 172925'],
    skipped: [{ row: 2, why: PENDING }]
  },
  'navy-federal.csv': {
    format: 'Navy Federal, CSV', account: { bank: 'Navy Federal', lastDigits: '7730' },
    lines: ['2026-12-11 | 214836 | BRIGHTWATER LOGISTICS PAYROLL', '2026-12-18 | -22500 | Check | check: 1043', '2026-12-21 | -8412 | GREENLEAF MARKET 04 AUSTIN TX']
  },
  'usaa.csv': {
    format: 'USAA, CSV', account: { bank: 'USAA' },
    lines: ['2026-12-11 | 214836 | BRIGHTWATER LOGISTICS PAYROLL ***********2345 | memo: Brightwater Logistics',
      '2026-12-21 | -8412 | GREENLEAF MARKET 04      AUSTIN       TX | memo: Greenleaf Market'],
    skipped: [{ row: 2, why: PENDING }]
  },
  'own-export.csv': {
    format: 'Own export, CSV', account: { name: 'Everyday checking' },
    lines: ['2026-12-09 | -400 | =2+2 SHOP', '2026-12-11 | 214836 | BRIGHTWATER LOGISTICS PAYROLL', '2026-12-21 | -8412 | GREENLEAF MARKET, AUSTIN TX | memo: for the party']
  },
  'credit-union.csv': {
    format: 'CSV', account: {},
    lines: ['2026-12-10 | -4062 | Point Of Sale Withdrawal Pine | memo: STREET BIKES 12 OAK AVE AUSTIN TXUS | left: -4062',
      '2026-12-11 | 214836 | BRIGHTWATER LOGISTICS - PAYROLL | memo: External Deposit | left: 210774',
      '2026-12-12 | 5900 | HARBOR OUTFITTERS 0112 AUSTIN TXUS | memo: Point Of Sale Deposit | left: 216674', '2026-12-15 | -22500 | Check | check: 1043 | left: 194174',
      '2026-12-16 | -10000 | Withdrawal Transfer | memo: TO SHARE 0001 | left: 184174', '2026-12-18 | -1549 | NETFLIX.COM - PAYMENT | memo: External Withdrawal | left: 182625',
      '2026-12-19 | -1850 | CORNER CUP COFFEE AUSTIN TXUS | memo: Point Of Sale Withdrawal | left: 180775',
      '2026-12-19 | -1850 | BLUE LANTERN NOODLES AUSTIN TXUS | memo: Point Of Sale Withdrawal | left: 178925',
      '2026-12-21 | -6000 | ATM Withdrawal | memo: 400 MAPLE ST AUSTIN TXUS | left: 172925', '2026-12-28 | -8412 | GREENLEAF MARKET 04 AUSTIN TXUS | memo: Point Of Sale Withdrawal | left: 164513']
  },
  'credit-union.qfx': {
    format: 'Pine Hill CU checking, QFX', account: { bank: 'Pine Hill CU', kind: 'checking', lastDigits: '9034' },
    lines: ['2026-12-10 | -4062 | Point Of Sale Withdrawal Pine | memo: STREET BIKES 12 OAK AVE AUSTIN TXUS | id: 20261210*411',
      '2026-12-11 | 214836 | BRIGHTWATER LOGISTICS - PAYROLL | memo: External Deposit | id: 20261211*412',
      '2026-12-12 | 5900 | HARBOR OUTFITTERS 0112 AUSTIN TXUS | memo: Point Of Sale Deposit | id: 20261212*413', '2026-12-15 | -22500 | Check | check: 1043 | id: 20261215*414',
      '2026-12-16 | -10000 | Withdrawal Transfer | memo: TO SHARE 0001 | id: 20261216*415', '2026-12-18 | -1549 | NETFLIX.COM - PAYMENT | memo: External Withdrawal | id: 20261218*416',
      '2026-12-19 | -1850 | CORNER CUP COFFEE AUSTIN TXUS | memo: Point Of Sale Withdrawal | id: 20261219*417',
      '2026-12-19 | -1850 | BLUE LANTERN NOODLES AUSTIN TXUS | memo: Point Of Sale Withdrawal | id: 20261219*418',
      '2026-12-21 | -6000 | ATM Withdrawal | memo: 400 MAPLE ST AUSTIN TXUS | id: 20261221*419', '2026-12-28 | -8412 | GREENLEAF MARKET 04 AUSTIN TXUS | memo: Point Of Sale Withdrawal | id: 20261228*420']
  },
  'unknown-bank.csv': {
    format: 'CSV', account: {},
    lines: ['2026-12-11 | 214836 | PAYROLL BRIGHTWATER | left: 282537', '2026-12-28 | -108412 | GREENLEAF MARKET, AUSTIN | left: 174125',
      '2026-12-31 | -1200 | MONTHLY SERVICE FEE | left: 172925'],
    skipped: [{ row: 8, why: 'This row is a total, not a payment.' }]
  },
  'unknown-card.csv': {
    format: 'CSV', account: {},
    lines: ['2026-12-12 | -1549 | NETFLIX.COM', '2026-12-18 | 41236 | AUTOPAY PAYMENT', '2026-12-19 | -4203 | TST* BLUE LANTERN NOODLES', '2026-12-21 | -8412 | GREENLEAF MARKET 04 AUSTIN TX']
  },
  'savings-old-form.ofx': {
    format: 'USAA savings, OFX', account: { bank: 'USAA', kind: 'savings', lastDigits: '4821' },
    lines: ['2026-12-15 | 30000 | TRANSFER FROM CHK | id: A2', '2026-12-31 | 107 | INTEREST PAID | id: A3']
  },
  'card-new-form.qfx': {
    format: 'American Express card, QFX', account: { bank: 'American Express', kind: 'card', lastDigits: '1001' },
    lines: ['2026-12-18 | 41236 | AUTOPAY PAYMENT <THANK YOU> | id: 320260000000000002', "2026-12-21 | -8412 | SMITH & DAUGHTERS '04' | memo: AUSTIN TX | id: 320260000000000001"]
  }
};

describe('the downloads of the banks', () => {
  for (const [name, { format, account, lines, skipped = [] }] of Object.entries(SAMPLES)) {
    it(`reads ${name}`, () => {
      const file = read(sample(name), name);
      expect(file.lines.map(short)).toEqual(lines);
      expect(file.skipped).toEqual(skipped);
      expect({ format: file.format, account: file.account }).toEqual({ format, account });
    });

    it(`reads ${name} the same with a mark in front and the line ends of Windows`, () => {
      const file = read(`\uFEFF${sample(name).replaceAll('\n', '\r\n')}`, name);
      expect(file.lines.map(short)).toEqual(lines);
    });
  }

  it('has every sample here, or in the story', () => {
    expect(readdirSync('src/domain/finance/read/samples').sort()).toEqual([...Object.keys(SAMPLES), ...STORIES].sort());
  });
});

describe('other files that people download', () => {
  const lines = (text: string) => read(text, 'export.csv').lines.map(short);

  it('reads an Apple Card', () => {
    const file = read(`Transaction Date,Clearing Date,Description,Merchant,Category,Type,Amount (USD),Purchased By
12/20/2026,12/21/2026,GREENLEAF MARKET 04 AUSTIN TX,Greenleaf Market,Grocery,Purchase,84.12,Sam
12/18/2026,12/18/2026,ACH DEPOSIT INTERNET TRANSFER,Ach Deposit,Payment,Payment,-412.36,Sam`, 'Apple Card Transactions.csv');
    expect(file.format).toBe('Apple Card, CSV');
    expect(file.lines.map(short)).toEqual(['2026-12-18 | 41236 | ACH DEPOSIT INTERNET TRANSFER', '2026-12-21 | -8412 | GREENLEAF MARKET 04 AUSTIN TX']);
  });

  it('reads the file of many credit unions, with a title and the shop in the memo', () => {
    expect(lines(`Account Number : 0000-9034
Account Name : Checking
Date Range : 12/01/2026-12/31/2026
Transaction Number,Date,Description,Memo,Amount Debit,Amount Credit,Balance,Check Number,Fees
"20261221000000[-6:CST]*-84.12*0",12/21/2026,"Point Of Sale Withdrawal","GREENLEAF MARKET 04",-84.12,,1729.25,,
"20261211000000[-6:CST]*2148.36*0",12/11/2026,"External Deposit","BRIGHTWATER PAYROLL",,2148.36,1813.37,,`)).toEqual([
      '2026-12-11 | 214836 | BRIGHTWATER PAYROLL | memo: External Deposit | left: 181337', '2026-12-21 | -8412 | GREENLEAF MARKET 04 | memo: Point Of Sale Withdrawal | left: 172925'
    ]);
  });

  it('reads brackets, dollars and a merchant in a column of its own', () => {
    expect(lines(`Posted Date,Transaction Date,Transaction Type,Check/Serial #,Full description,Merchant name,Category name,Amount,Daily Posted Balance
12/21/2026,12/20/2026,Debit,,DEBIT CARD PURCHASE GREENLEAF MARKET,Greenleaf Market,Food,($84.12),"$1,729.25"
12/11/2026,12/11/2026,Credit,,PAYROLL BRIGHTWATER,,Income,"$2,148.36","$1,813.37"`)).toEqual([
      '2026-12-11 | 214836 | PAYROLL BRIGHTWATER | left: 181337', '2026-12-21 | -8412 | DEBIT CARD PURCHASE GREENLEAF MARKET | left: 172925'
    ]);
  });

  it('reads a card without names of columns', () => {
    expect(lines('posted,,12/21/2026,,GREENLEAF MARKET,Groceries,-84.12\nposted,,12/18/2026,,PAYMENT THANK YOU,Payment,412.36\nposted,,12/12/2026,,NETFLIX.COM,Entertainment,-15.49')).toEqual([
      '2026-12-12 | -1549 | NETFLIX.COM', '2026-12-18 | 41236 | PAYMENT THANK YOU', '2026-12-21 | -8412 | GREENLEAF MARKET'
    ]);
  });
});

describe('the story', () => {
  const months = read(sample('checking-three-months.csv'), 'Chase9034_Activity_20261231.CSV');
  const december = read(sample('checking-december.qfx'), 'checking-december.qfx');

  it('reads every line of the three months', () => {
    expect(months.format).toBe('Chase checking, CSV');
    expect(months.account).toEqual({ bank: 'Chase', kind: 'checking', lastDigits: '9034' });
    expect(months.lines).toHaveLength(140);
    expect(months.skipped).toEqual([]);
    expect([months.lines[0]?.date, months.lines.at(-1)?.date]).toEqual(['2026-10-01', '2026-12-31']);
  });

  it('puts the lines in the order they happened, so each balance follows from the one before', () => {
    months.lines.forEach(({ balance = 0, amount }, at) => {
      if (at) expect(balance).toBe((months.lines[at - 1]?.balance ?? 0) + amount);
    });
  });

  it('has the same December in both files', () => {
    expect(december.format).toBe('Chase checking, QFX');
    expect(december.account).toEqual({ bank: 'Chase', kind: 'checking', lastDigits: '9034' });
    const sums = (lines: StatementLine[]) => lines.map(({ date, amount }) => `${date} ${amount}`);
    expect(sums(december.lines)).toEqual(sums(months.lines.filter(({ date }) => date > '2026-12')));
    expect(december.lines.every(({ bankId }) => bankId)).toBe(true);
  });
});

describe('one person with a bank account and a credit card', () => {
  const [bank, card] = (['chase4821_sam-bank.csv', 'chase9931_sam-card.csv'] as const).map((name) => read(sample(name), name)) as [StatementFile, StatementFile];
  const sum = ({ lines }: StatementFile, month: string, isWanted: (line: StatementLine) => boolean) =>
    lines.filter((line) => line.date.startsWith(month) && isWanted(line)).reduce((all, { amount }) => all + amount, 0);
  const days = (one: string, other: string) => Math.abs(Date.parse(one) - Date.parse(other)) / 86_400_000;
  const isToCard = ({ description }: StatementLine) => /payment to chase card|citi card/i.test(description);
  const isPaid = ({ description }: StatementLine) => /payment thank you|automatic payment/i.test(description);

  it('knows both accounts from their files', () => {
    expect([bank.account, card.account]).toEqual([{ bank: 'Chase', kind: 'checking', lastDigits: '4821' }, { bank: 'Chase', kind: 'card', lastDigits: '9931' }]);
    expect([bank.lines.length, card.lines.length, bank.skipped, card.skipped]).toEqual([31, 28, [], []]);
    expect([bank, card].map(({ lines }) => [lines[0]?.date, lines.at(-1)?.date])).toEqual([['2026-10-01', '2026-12-31'], ['2026-10-04', '2026-12-29']]);
  });

  it('has each payment of the card in both files, a day apart or less, and one to a card without a file', () => {
    const received = card.lines.filter(isPaid);
    const other = (line: StatementLine) => received.filter(({ date, amount }) => amount === -line.amount && days(date, line.date) <= 1).length;
    expect(bank.lines.filter(isToCard).map((line) => [line.date, line.amount, other(line)])).toEqual([
      ['2026-10-19', -48620, 1], ['2026-11-18', -73155, 1], ['2026-11-24', -21500, 0], ['2026-12-18', -103491, 1]
    ]);
    expect(received).toHaveLength(3);
  });

  // these sums were added up when the files were made, without any code of the app, so they are something to compare with
  it('adds up to what the two papers would say', () => {
    const into = ({ amount }: StatementLine) => amount > 0;
    const isMoved = (line: StatementLine) => isToCard(line) || /transfer to sav/i.test(line.description);
    const spent = (line: StatementLine) => line.amount < 0 && !isMoved(line);
    expect(['2026-10', '2026-11', '2026-12'].map((month) => [sum(bank, month, into), sum(bank, month, spent), sum(bank, month, isMoved)]))
      .toEqual([[644508, -183420, -48620], [429672, -172646, -94655], [433872, -183676, -133491]]);
    const back = (line: StatementLine) => into(line) && !isPaid(line);
    expect(['2026-10', '2026-11', '2026-12'].map((month) => [sum(card, month, spent), sum(card, month, back), sum(card, month, isPaid)]))
      .toEqual([[-73155, 0, 48620], [-103491, 0, 73155], [-74803, 5900, 103491]]);
  });
});
