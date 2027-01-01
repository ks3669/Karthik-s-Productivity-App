import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { guessKind } from './guessKind';
import { readStatement } from './index';

const SAMPLES = 'src/domain/finance/read/samples';
const files = readdirSync(SAMPLES).flatMap((name) => {
  const file = readStatement(readFileSync(`${SAMPLES}/${name}`, 'utf8'), name);
  return 'problem' in file ? [] : [{ name, ...file }];
});
/** Lines as a file has them, each one as '-12.34 WORDS'. */
const lines = (...all: string[]) => all.map((one) => {
  const [, amount = '', description = ''] = /^(\S+) (.*)$/.exec(one) ?? [];
  return { amount: Math.round(Number(amount) * 100), description };
});
const SHOPS = ['-84.12 GREENLEAF MARKET 04 AUSTIN TX', '-42.03 TST* BLUE LANTERN NOODLES', '-15.49 NETFLIX.COM', '-18.00 REGAL METROPOLITAN AUSTIN TX'];

it('finds the kind that a file says itself, from its lines alone', () => {
  const said = files.filter(({ account, lines: all }) => account.kind && all.length > 2);
  expect(said.length).toBeGreaterThan(12);
  expect(said.map(({ name, lines: all }) => [name, guessKind(all)])).toEqual(said.map(({ name, account }) => [name, account.kind]));
});

it('guesses for files that say no kind', () => {
  const open = files.filter(({ account }) => !account.kind).map(({ name, lines: all }) => [name, guessKind(all)]);
  expect(Object.fromEntries(open)).toEqual({
    'credit-union.csv': 'checking', 'navy-federal.csv': 'checking', 'own-export.csv': 'checking', 'unknown-bank.csv': 'checking', 'unknown-card.csv': 'card',
    'us-bank-old.csv': 'card', 'us-bank.csv': 'checking', 'usaa.csv': 'checking', 'wells-fargo-named.csv': 'checking', 'wells-fargo.csv': 'checking'
  });
});

it('tells a card by the bill that arrives on it, and an account by the bill that it pays', () => {
  expect(guessKind(lines(...SHOPS, '412.36 PAYMENT - THANK YOU'))).toBe('card');
  expect(guessKind(lines(...SHOPS, '412.36 CAPITAL ONE MOBILE PYMT'))).toBe('card');
  expect(guessKind(lines(...SHOPS, '-412.36 CITI CARD ONLINE PAYMENT'))).toBe('checking');
  expect(guessKind(lines(...SHOPS, '-412.36 Payment to Chase card ending in 7730 12/18'))).toBe('checking');
  // one odd line does not turn a month
  expect(guessKind(lines(...SHOPS, '412.36 PAYMENT - THANK YOU', '-29.00 ANNUAL FEE', '-10.00 ATM WITHDRAWAL'))).toBe('card');
});

it('knows an account by what no card ever pays', () => {
  for (const one of ['AMERICAN EXPRESS ACH PMT 261215 A1234', 'DISCOVER DES:E-PAYMENT ID:5480 INDN:SAMPLE SAM', 'CAPITAL ONE ONLINE PMT 261215', 'CARDMEMBER SERV WEB PYMT', 'WF Credit Card AUTO PAY',
    'CHASE MORTGAGE PAYMENT', 'US BANK LOAN PAYMENT', 'DISCOVER BANK ONLINE SAVINGS TRANSFER', 'JPMORGAN CHASE EXT TRNSFR']) {
    expect(guessKind(lines(...SHOPS, `-250.00 ${one}`)), one).toBe('checking');
  }
  // shops of the same names, and what a card takes for a balance that moved
  for (const one of ['DISCOVER MAGAZINE', 'CAPITAL ONE CAFE 4410 CHICAGO IL', 'TARGET 00012345 AUSTIN TX', 'GREETING CARD SHOP AUSTIN TX', 'BALANCE TRANSFER']) {
    expect(guessKind(lines(...SHOPS, `-25.00 ${one}`)), one).toBe('card');
  }
});

it('takes purchases alone for a card, but not when they were paid from an account', () => {
  expect(guessKind(lines(...SHOPS))).toBe('card');
  // a shop sends money back to a card as well
  expect(guessKind(lines(...SHOPS, '-9.00 STARLITE LANES', '59.00 HARBOR OUTFITTERS 0112'))).toBe('card');
  expect(guessKind(lines(...SHOPS, '-20.00 DEBIT CARD PURCHASE STARLITE LANES'))).toBe('checking');
});

it('says bank account when it cannot know, so that nothing that was earned is lost', () => {
  expect(guessKind([])).toBe('checking');
  expect(guessKind(lines('-84.12 GREENLEAF MARKET 04'))).toBe('checking');
  expect(guessKind(lines(...SHOPS, '900.00 BRIGHTWATER', '900.00 BRIGHTWATER'))).toBe('checking');
  expect(guessKind(lines('412.36 PAYMENT - THANK YOU', '-10.00 ATM WITHDRAWAL'))).toBe('checking');
});

it('knows savings only where every line is one of savings', () => {
  const saved = lines('300.00 Online Transfer from CHK ...4821', '0.42 INTEREST PAYMENT');
  expect(guessKind(saved)).toBe('savings');
  expect(guessKind([...saved, ...lines('-84.12 GREENLEAF MARKET 04')])).toBe('checking');
  expect(guessKind(lines('2148.36 DIRECT DEPOSIT - PAYROLL BRIGHTWATER', '0.42 INTEREST PAYMENT'))).toBe('checking');
});

it('reads no more of a line than it needs, so a long one holds nothing up', () => {
  const long = Array.from({ length: 200 }, () => ({ amount: -100, description: 'TRANSFER PAYMENT CARD '.repeat(50_000) }));
  const from = performance.now();
  guessKind(long);
  expect(performance.now() - from).toBeLessThan(1_000);
});
