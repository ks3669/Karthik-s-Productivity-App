import { describe, expect, it } from 'vitest';
import { readStatement } from './index';

/**
 * A wrong sign is the worst mistake this folder can make. So here are thousands of made-up small files of banks that nobody
 * knows, in every form a sign can have. Each one has to come back with the right signs, or with words that say it is unclear.
 */

type Payment = [words: string, cents: number];

const SHOPS = ['GREENLEAF MARKET 04 AUSTIN TX', 'SQ *CORNER CUP COFFEE', 'NETFLIX.COM', 'SHELL OIL 57442', 'AMAZON MKTPL*2K4RT81Z3', 'TST* BLUE LANTERN NOODLES',
  'UBER *TRIP', 'HARBOR OUTFITTERS', 'WALGREENS #7719', 'PINE STREET BIKES', 'CREDIT KARMA', 'CHECKERS 0412', 'DEPOSIT PHOTOS INC', 'PAYLESS SHOES', 'RETURN TO EDEN SALON', 'CASH CAB'];
const FROM_ACCOUNT = ['CITY POWER ONLINE PAYMENT', 'CHASE CREDIT CRD AUTOPAY', 'MAPLE COURT APTS RENT', 'VERIZON WIRELESS PAYMENTS', 'CHECK 1043', 'ATM WITHDRAWAL 0044',
  'MONTHLY SERVICE FEE', 'ONLINE TRANSFER TO SAV', 'ZELLE TO JORDAN', 'STATE FARM INSURANCE', 'IRS USATAXPYMT', 'AMEX EPAYMENT ACH PMT', 'LAKESIDE MORTGAGE PAYMENT'];
const TO_ACCOUNT = ['BRIGHTWATER LOGISTICS PAYROLL', 'MOBILE CHECK DEPOSIT', 'ZELLE FROM SAM', 'INTEREST PAID', 'VENMO CASHOUT', 'TRANSFER FROM CHK', 'ATM FEE REFUND', 'SAMPLE STATE TAX REF', 'JORDAN SAMPLE'];
const TO_CARD = ['AUTOPAY PAYMENT - THANK YOU', 'ONLINE PAYMENT', 'PAYMENT THANK YOU', 'MOBILE PAYMENT', 'SAMPLE BANK MOBILE PYMT', 'INTERNET PAYMENT RECEIVED'];

let seed = 20_261_231;
// the last digits of these numbers repeat soon, so the first ones are taken
const next = (below: number) => Math.floor(((seed = (seed * 1_103_515_245 + 12_345) % 2_147_483_648) / 2_147_483_648) * below);
const pick = <T>(list: readonly T[]) => list[next(list.length)] as T;
const many = (most: number, words: readonly string[], way: 1 | -1, high = 9_000): Payment[] =>
  Array.from({ length: next(most + 1) }, () => [pick(words), way * (101 + next(high))]);
const shuffled = (list: Payment[]) => list.map((it) => ({ it, at: next(1_000_000) })).sort((a, b) => a.at - b.at).map(({ it }) => it);

const account = () => shuffled([...many(12, SHOPS, -1), ...many(6, FROM_ACCOUNT, -1, 90_000), ...many(6, TO_ACCOUNT, 1, 90_000)]);
const card = () => shuffled([...many(20, SHOPS, -1), ...many(2, TO_CARD, 1, 90_000), ...many(2, SHOPS, 1)]);

const dollars = (cents: number) => `${cents < 0 ? '-' : ''}${Math.floor(Math.abs(cents) / 100)}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;

/** Writes payments the way one bank might. `debt` counts the balance as what is owed, like a card does. */
type Form = (payments: Payment[], debt: boolean) => string[];
const day = (at: number) => `2026-${String(1 + Math.floor(at / 28)).padStart(2, '0')}-${String(1 + (at % 28)).padStart(2, '0')}`;
const withBalance = (write: (payment: Payment, at: number, balance: string) => string, header: string): Form => (payments, debt) => {
  let left = 500_000;
  return [header, ...payments.map((payment, at) => write(payment, at, dollars(left += debt ? -payment[1] : payment[1])))];
};
const FORMS: Record<string, Form> = {
  'a minus for money out': withBalance(([words, cents], at) => `${day(at)},${words},${dollars(cents)}`, 'Date,Description,Amount'),
  'a minus for money out, and a balance': withBalance(([words, cents], at, balance) => `${day(at)},${words},${dollars(cents)},${balance}`, 'Date,Description,Amount,Balance'),
  'a minus for money in': withBalance(([words, cents], at) => `${day(at)},${words},${dollars(-cents)}`, 'Date,Description,Amount'),
  'a minus for money in, and a balance': withBalance(([words, cents], at, balance) => `${day(at)},${words},${dollars(-cents)},${balance}`, 'Date,Description,Amount,Balance'),
  'no sign': withBalance(([words, cents], at) => `${day(at)},${words},${dollars(Math.abs(cents))}`, 'Date,Description,Amount'),
  'no sign, and a balance': withBalance(([words, cents], at, balance) => `${day(at)},${words},${dollars(Math.abs(cents))},${balance}`, 'Date,Description,Amount,Balance'),
  'no sign, and a type': withBalance(([words, cents], at) => `${day(at)},${words},${dollars(Math.abs(cents))},${cents < 0 ? 'Debit' : 'Credit'}`, 'Date,Description,Amount,Type'),
  'two columns': withBalance(([words, cents], at) => `${day(at)},${words},${cents < 0 ? dollars(-cents) : ''},${cents < 0 ? '' : dollars(cents)}`, 'Date,Description,Debit,Credit'),
  'no header': withBalance(([words, cents], at) => `${day(at)},${words},${dollars(cents)}`, 'My account')
};

/** Reads made-up files of one form and counts what came back. */
function count(form: Form, make: () => Payment[], debt: boolean, newestFirst = false) {
  const found = { right: 0, unclear: 0, wrong: [] as string[] };
  for (let round = 0; round < 400; round += 1) {
    const payments = make();
    if (payments.length < 3) continue;
    const [header = '', ...rows] = form(payments, debt);
    const text = [header, ...(newestFirst ? rows.reverse() : rows)].join('\n');
    const file = readStatement(text, 'export.csv');
    if ('problem' in file) {
      found.unclear += 1;
      continue;
    }
    const amounts = new Map(payments.map(([, cents], at) => [day(at), cents]));
    if (file.lines.every(({ date, amount }) => amount === amounts.get(date))) found.right += 1;
    else found.wrong.push(text);
  }
  return found;
}

describe('files of unknown banks', () => {
  for (const [name, form] of Object.entries(FORMS)) {
    // an account whose bank writes a minus for money that comes in does not exist
    const kinds = name.startsWith('a minus for money in') ? (['card'] as const) : (['account', 'card'] as const);
    for (const kind of kinds) for (const newestFirst of [false, true]) {
      it(`never turns the sign of ${kind === 'card' ? 'a card' : 'an account'} with ${name}${newestFirst ? ', newest first' : ''}`, () => {
        const { right, unclear, wrong } = count(form, kind === 'card' ? card : account, kind === 'card', newestFirst);
        expect(wrong.slice(0, 1)).toEqual([]);
        if (name === 'two columns' || name === 'no sign, and a type') expect(unclear).toBe(0);
        else if (name !== 'no sign') expect(right).toBeGreaterThan(0);
      });
    }
  }
});
