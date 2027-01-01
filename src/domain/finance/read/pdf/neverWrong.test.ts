import { describe, expect, it } from 'vitest';
import { readPages, type Page, type Piece } from './index';

/**
 * "Checked" is a promise. So here are thousands of made-up papers in every form a bank may choose, with words that lead
 * astray and with lines that are missing. Whatever is called checked has to be right to the last line, and a paper that
 * lacks a line must never be called checked.
 */

interface Payment {
  day: number;
  words: string[];
  cents: number;
}

const SHOPS = ['GREENLEAF MARKET 04 AUSTIN TX', 'SQ *CORNER CUP COFFEE', 'SHELL OIL 57442', 'NEW BALANCE 0412 ROUND ROCK', 'DEPOSIT PHOTOS INC 9.99 MONTHLY', 'PAYLESS SHOES', 'TOTAL WINE 0093',
  'FEE FI FO TOYS', 'CASH CAB 10/02', 'MAY 5 TAQUERIA', 'TST* BLUE LANTERN 12.50 TIP', 'CREDIT KARMA', 'RETURN TO EDEN SALON', 'STORE 24 - 7', 'INTEREST BOOKS 1.25% OFF', 'PURCHASE 10/07 HARBOR OUTFITTERS'];
const MORE = ['CARD 4417', 'ROUND ROCK TX 78664', '10/09 14:22 REF 0099123', 'EUR 45.10 X 1.0835', 'DEPOSIT REFUND DESK', 'PAGE TWO BOOKS', 'BALANCE YOGA'];
const TO_ACCOUNT = ['BRIGHTWATER LOGISTICS PAYROLL', 'MOBILE CHECK DEPOSIT', 'ZELLE FROM SAM', 'INTEREST PAID', 'TRANSFER FROM CHK', 'ATM FEE REFUND'];
const TO_CARD = ['AUTOPAY PAYMENT - THANK YOU', 'ONLINE PAYMENT THANK YOU', 'PAYMENT RECEIVED'];

let seed = 20_270_101;
/** A number from 0 on, the same ones in every run. */
function next(below: number): number {
  seed = (seed + 0x6d2b79f5) | 0;
  let mixed = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
  return Math.floor((((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296) * below);
}
const pick = <T>(list: readonly T[]) => list[next(list.length)] as T;

/** A month of payments from October 3 on, the oldest first. */
function month(isCard: boolean): Payment[] {
  return Array.from({ length: 2 + next(40) }, () => {
    const isIn = next(6) === 0;
    return {
      day: next(30),
      words: [pick(isIn ? (isCard ? TO_CARD : TO_ACCOUNT) : SHOPS), ...(next(3) ? [] : [pick(MORE)])],
      cents: (isIn ? 1 : -1) * (1 + next(next(4) ? 9_000 : 250_000))
    };
  }).sort((a, b) => a.day - b.day);
}

const dollars = (cents: number) => `${Math.floor(Math.abs(cents) / 100).toLocaleString('en-US')}.${String(Math.abs(cents) % 100).padStart(2, '0')}`;
const dayOf = (day: number) => new Date(Date.UTC(2026, 9, 3 + day)).toISOString().slice(0, 10);
const short = (day: number) => dayOf(day).slice(5).replace('-', '/');

/** A paper that is written from the top to the bottom, in letters that are all half as wide as they are tall. */
class Sheet {
  pages: Page[] = [];
  y = 0;
  constructor(readonly size: number, readonly head: (sheet: Sheet) => void) {
    this.turn();
  }
  turn() {
    this.pages.push({ width: 612, height: 792, pieces: [] });
    this.y = 50;
    if (this.pages.length > 1) this.head(this);
  }
  put(x: number, text: string, isEnd = false): this {
    const wide = text.length * this.size * 0.5;
    const piece: Piece = { text, x: isEnd ? x - wide : x, right: isEnd ? x : x + wide, y: this.y, height: this.size };
    this.pages.at(-1)?.pieces.push(piece);
    return this;
  }
  down(rows = 1): this {
    this.y += rows * this.size * 1.25;
    return this;
  }
}

interface Style {
  isCard: boolean;
  /** How the amounts tell the way. */
  signs: 'minus' | 'behind' | 'columns' | 'titles';
  hasBalance: boolean;
  hasNames: boolean;
  /** The amount stands in the last row of a payment, and the end of a page can cut a payment in two. */
  isLast?: boolean;
}

/** Writes some payments as paper. `lost` is a line that the paper does not have, although its balances count it. */
function write(payments: readonly Payment[], { isCard, signs, hasBalance, hasNames, isLast }: Style, start: number, lost = -1): Page[] {
  const way = isCard ? -1 : 1;
  const names = (sheet: Sheet) => {
    if (!hasNames) return;
    sheet.put(40, 'Date').put(90, 'Description');
    if (signs === 'columns') sheet.put(400, isCard ? 'Charges' : 'Withdrawals', true).put(480, isCard ? 'Credits' : 'Deposits', true);
    else sheet.put(480, 'Amount', true);
    if (hasBalance) sheet.put(570, 'Balance', true);
    sheet.down(1.5);
  };
  const sheet = new Sheet(8 + next(3), (one) => {
    one.put(40, 'Harbor Savings Bank').put(400, `Page ${one.pages.length} of 7`).down(3);
    names(one);
  });
  const signed = (cents: number) => `${cents < 0 ? '-' : ''}$${dollars(cents)}`;
  const end = start + way * payments.reduce((sum, { cents }) => sum + cents, 0);
  sheet.put(40, 'Harbor Savings Bank').put(330, 'Statement period October 3, 2026 - November 2, 2026').down(3);
  sheet.put(40, isCard ? 'Credit limit $9,000.00. Minimum payment due $40.00. Payment due date 11/27/2026' : 'Your checking account. Deposits and withdrawals').down(2);
  sheet.put(40, isCard ? 'Previous balance' : 'Beginning balance').put(300, signed(start), true).down();
  sheet.put(40, isCard ? 'New balance' : 'Ending balance').put(300, signed(end), true).down(3);
  let left = start;

  const amount = (cents: number) => {
    const printed = way * cents;
    if (signs === 'columns') sheet.put(cents < 0 ? 400 : 480, dollars(cents), true);
    else if (signs === 'titles') sheet.put(480, dollars(cents), true);
    else if (signs === 'behind') sheet.put(480, dollars(cents), true).put(480, printed < 0 ? '-' : ' ');
    else sheet.put(480, `${printed < 0 ? '-' : ''}${dollars(cents)}`, true);
  };
  const table = (title: string, rows: readonly Payment[]) => {
    sheet.put(40, title).down(2);
    names(sheet);
    for (const payment of rows) {
      const { day, words, cents } = payment;
      left += way * cents;
      if (payments.indexOf(payment) === lost) continue;
      if (sheet.y > 690) sheet.turn();
      sheet.put(40, short(day)).put(90, words[0] ?? '');
      const money = () => {
        amount(cents);
        if (hasBalance) sheet.put(570, `${left < 0 ? '-' : ''}${dollars(left)}`, true);
      };
      if (!isLast) money();
      for (const more of words.slice(1)) {
        sheet.down();
        if (isLast && sheet.y > 690) sheet.turn();
        sheet.put(90, more);
      }
      if (isLast) money();
      sheet.down(1.3);
    }
    sheet.down(1.5);
  };
  if (signs === 'titles') {
    table(isCard ? 'Payments and credits' : 'Deposits and other credits', payments.filter(({ cents }) => cents > 0));
    table(isCard ? 'Purchases' : 'Withdrawals and other debits', payments.filter(({ cents }) => cents < 0));
  } else table('Transactions', payments);
  return sheet.pages;
}

const written = (payments: readonly Payment[]) => payments.map(({ day, words, cents }) => `${dayOf(day)} ${cents} ${words.join(' ')}`).sort();

const STYLES: Style[] = [false, true].flatMap((isCard) => (['minus', 'behind', 'columns', 'titles'] as const).flatMap((signs) =>
  (signs === 'titles' ? [false] : [false, true]).flatMap((hasBalance) => [false, true].map((hasNames) => ({ isCard, signs, hasBalance, hasNames })))));
const HARDER: Style[] = [false, true].flatMap((isCard) => (['minus', 'columns', 'titles'] as const).map((signs) =>
  ({ isCard, signs, hasBalance: signs !== 'titles', hasNames: true, isLast: true })));
const ROUNDS = 60;

describe('papers of unknown banks', () => {
  for (const style of [...STYLES, ...HARDER]) {
    it(`never calls wrong lines checked: ${JSON.stringify(style)}`, () => {
      let [right, unchecked] = [0, 0];
      for (let round = 0; round < ROUNDS; round += 1) {
        const payments = month(style.isCard);
        const start = 1 + next(300_000);
        const file = readPages(write(payments, style, start));
        if ('problem' in file || !file.check.fits) unchecked += 1;
        else {
          expect(file.lines.map(({ date, amount, description }) => `${date} ${amount} ${description}`).sort()).toEqual(written(payments));
          right += 1;
        }
        const damaged = readPages(write(payments, style, start, next(payments.length)));
        expect('problem' in damaged || !damaged.check.fits).toBe(true);
      }
      // two columns without names say nothing when all payments stand in one of them, and words can lead astray
      const hasDoubt = style.signs === 'columns' && !style.hasNames;
      expect(right + unchecked).toBe(ROUNDS);
      expect(unchecked).toBeLessThanOrEqual(ROUNDS / (hasDoubt ? 4 : 20));
    });
  }
});
