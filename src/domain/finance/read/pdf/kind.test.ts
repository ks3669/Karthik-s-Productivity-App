import { describe, expect, it } from 'vitest';
import { open, read, type Cell } from './pretendPage';

/**
 * Whether a paper is a card or an account decides which way the money went, and the balances cannot say it: with all
 * signs turned they fit as well. So nothing is called checked when the paper does not say it clearly itself.
 */

type Rows = Array<Cell[] | number>;

const TIME: Cell[] = [[40, 'Harbor Bank'], [330, 'Statement period October 3, 2026 - November 2, 2026']];
const EVERY_BANK: Rows = [[[40, 'Pay online from your checking or savings account.']], [[40, 'Member FDIC'], [330, 'Deposits are insured']]];
const NAMES: Cell[] = [[40, 'Date'], [90, 'Description'], [-480, 'Amount']];
const CARD_BOX: Rows = [[[40, 'Payment due date'], [-290, '11/27/2026']], [[40, 'Minimum payment due'], [-290, '$35.00']], [[40, 'Credit limit'], [-290, '$5,000.00']]];

const row = (day: string, words: string, amount: string): Cell[] => [[40, day], [90, words], [-480, amount]];
const PURCHASES = [
  row('10/05', 'Greenleaf Market', '45.10'), row('10/08', 'Corner Cup Coffee', '5.00'), row('10/12', 'Harbor Outfitters', '60.00'),
  row('10/20', 'Lumen Video', '20.00'), row('10/28', 'Pine Street Bikes', '30.00')
];
const balances = (start: string, end: string, names = ['Previous balance', 'New balance']): Rows =>
  [[[40, names[0] ?? ''], [-290, start]], [[40, names[1] ?? ''], [-290, end]], 20];

const outcome = (...rows: Rows) => {
  const file = open([TIME, ...rows]);
  return 'problem' in file ? file.problem : file.check.fits ? file.lines.map(({ amount }) => amount) : file.check.why;
};
const SPENT = [-4510, -500, -6000, -2000, -3000];
const NOT_SAID = /^no kind$|^This file does not show which amounts are money out/;

describe('a card that also has the sentences of every bank', () => {
  it('is a card, with a payment and without a title above its lines', () => {
    expect(outcome(...CARD_BOX, ...EVERY_BANK, ...balances('$500.00', '$560.10'), NAMES, ...PURCHASES, row('10/30', 'Payment thank you', '-100.00'))).toEqual([...SPENT, 10_000]);
  });

  it('is a card without a payment as well, when only a fee was given back', () => {
    expect(outcome(...CARD_BOX, ...EVERY_BANK, ...balances('$500.00', '$635.10'), [[40, 'Transactions']], NAMES, ...PURCHASES, row('10/30', 'Late fee reversal', '-25.00'))).toEqual([...SPENT, 2_500]);
  });
});

describe('a paper that does not say what it is', () => {
  const FAINT: Rows = [[[40, 'Payment due date'], [-290, '11/27/2026']], ...EVERY_BANK];
  it.each<[string, Rows]>([
    ['one word of a card, and only purchases', [...FAINT, ...balances('$500.00', '$660.10'), NAMES, ...PURCHASES]],
    ['one word of a card, and a refund', [...FAINT, ...balances('$500.00', '$635.10'), NAMES, ...PURCHASES, row('10/30', 'Harbor Outfitters', '-25.00')]],
    ['no word at all', [...EVERY_BANK, ...balances('$500.00', '$635.10'), NAMES, ...PURCHASES, row('10/30', 'Harbor Outfitters', '-25.00')]],
    ['the names an account has for its balances, and no other word', [...EVERY_BANK, ...balances('$500.00', '$635.10', ['Beginning balance', 'Ending balance']), NAMES, ...PURCHASES, row('10/30', 'Harbor Outfitters', '-25.00')]],
    ['a title that means one thing on a card and another one on an account', [...EVERY_BANK, ...balances('$500.00', '$400.00'), [[40, 'Payments']], NAMES, row('10/05', 'Greenleaf Market', '60.00'), row('10/08', 'City Power', '40.00')]],
    ['a balance beside each line', [...EVERY_BANK, ...balances('$500.00', '$550.10'), [...NAMES, [-570, 'Balance']],
      [...row('10/05', 'Greenleaf Market', '45.10'), [-570, '545.10']], [...row('10/08', 'Corner Cup Coffee', '5.00'), [-570, '550.10']]]]
  ])('is never called checked: %s', (_, rows) => {
    expect(outcome(...rows)).toMatch(NOT_SAID);
  });
});

describe('a paper with words of both kinds', () => {
  const OVERDRAFT: Rows = [[[40, 'Credit limit'], [-290, '$500.00']], [[40, 'Available credit'], [-290, '$500.00']]];
  const SPENDING = PURCHASES.map(([day, words, [x, amount]]): Cell[] => [day!, words!, [x!, `-${amount}`]]);

  it('is no card because an account has a credit line for its overdraft', () => {
    expect(outcome([[40, 'Share Draft Checking']], ...OVERDRAFT, ...balances('$500.00', '$364.90'), NAMES, ...SPENDING, row('10/30', 'Harbor Outfitters', '25.00'))).toMatch(NOT_SAID);
  });

  it('is no account because its words for a card stand in one long row', () => {
    expect(outcome([[40, 'New balance, minimum payment due and payment due date: see the coupon on the last page']], [[40, 'Harbor Savings']],
      ...balances('$500.00', '$635.10', ['Beginning balance', 'Ending balance']), NAMES, ...PURCHASES, row('10/30', 'Harbor Outfitters', '-25.00'))).toMatch(NOT_SAID);
  });

  it('does not trust the title of another list, when a day to pay speaks for a card', () => {
    // the title above the purchases was not understood, so they stand below 'Credits'
    expect(outcome([[40, 'Payment due date'], [-290, '11/27/2026']], ...balances('$500.00', '$494.10', ['Beginning balance', 'Ending balance']),
      [[40, 'Foreign charges']], NAMES, row('10/03', 'Payment, thank you', '-50.00'), 20, [[40, 'Credits']], NAMES, row('10/04', 'Harbor Outfitters', '-6.00'), 20,
      row('10/05', 'Greenleaf Market', '45.10'), row('10/08', 'Corner Cup Coffee', '5.00'))).toMatch(NOT_SAID);
  });

  it('does not trust a title whose lines have both signs, when nothing else says what the paper is', () => {
    expect(outcome(...EVERY_BANK, ...balances('$500.00', '$494.10'),
      [[40, 'Foreign charges']], NAMES, row('10/03', 'Harbor City', '-50.00'), 20, [[40, 'Credits']], NAMES, row('10/04', 'Harbor Outfitters', '-6.00'), 20,
      row('10/05', 'Greenleaf Market', '45.10'), row('10/08', 'Corner Cup Coffee', '5.00'))).toMatch(NOT_SAID);
  });

  it('does not trust additions, which are purchases where somebody owes the balance', () => {
    expect(outcome([[40, 'Payment due date'], [-290, '11/27/2026']], ...balances('$500.00', '$465.10'), [[40, 'Additions']], NAMES, row('10/05', 'Greenleaf Market', '45.10'), row('10/08', 'Corner Cup', '20.00'), 20,
      [[40, 'Subtractions']], NAMES, row('10/20', 'Northwind', '100.00'))).toMatch(NOT_SAID);
  });
});

describe('an account', () => {
  const ACCOUNT = (start: string, end: string) => balances(start, end, ['Beginning balance', 'Ending balance']);

  it('is known by the sums of its summary, whatever it says about loans', () => {
    expect(outcome([[40, 'If you have a line of credit with us, its minimum payment is due on the last day of each month.']], ...EVERY_BANK,
      [[40, 'Deposits and additions'], [-290, '$25.00']], ...ACCOUNT('$500.00', '$364.90'), NAMES,
      ...PURCHASES.map(([day, words, [x, amount]]): Cell[] => [day!, words!, [x!, `-${amount}`]]), row('10/30', 'Harbor Outfitters', '25.00'))).toEqual([...SPENT, 2_500]);
  });

  it('can have nothing but money that comes in, when the lines say so', () => {
    expect(outcome([[40, 'Harbor Savings Account']], [[40, 'Deposits'], [-290, '$100.00']], ...ACCOUNT('$500.00', '$600.45'), NAMES,
      row('10/15', 'Transfer from checking', '100.00'), row('10/31', 'Interest paid', '0.45'))).toEqual([10_000, 45]);
  });

  it('needs no word about its kind where each part says which way the money went', () => {
    expect(outcome([[40, 'Payment due dates of your loans: see page 3']], ...balances('$500.00', '$514.90'),
      [[40, 'Deposits and other credits']], NAMES, row('10/15', 'Northwind', '100.00'), 20,
      [[40, 'Withdrawals and other debits']], NAMES, row('10/05', 'Greenleaf Market', '45.10'), row('10/12', 'Harbor Outfitters', '40.00'))).toEqual([-4510, -4000, 10_000]);
  });
});

describe('two accounts on one paper', () => {
  const TWO: Rows = [[[40, 'Account number 0000 1111 4417'], [330, 'Account number 0000 2222 8841']], ...balances('$1,500.00', '$1,514.90', ['Total beginning balance', 'Total ending balance'])];
  const LINES = [row('10/05', 'Greenleaf Market', '-45.10'), row('10/15', 'Payroll', '100.00')];

  it('are refused when each part has its own title', () => {
    expect(outcome(...TWO, [[40, 'Checking activity']], NAMES, ...LINES, 20, [[40, 'Savings activity']], NAMES, row('10/20', 'Withdrawal', '-40.00')))
      .toBe('This file holds 2 accounts. Download each account as a file of its own, so that they stay apart.');
  });

  it('are refused when all lines stand in one list below a list of the accounts', () => {
    expect(outcome([[40, 'Everyday Checking 000011114417'], [-290, '$1,000.00']], [[40, 'Share Savings 000022228841'], [-290, '$500.00']],
      ...balances('$1,500.00', '$1,514.90', ['Total beginning balance', 'Total ending balance']), [[40, 'Transactions']], NAMES, ...LINES, row('10/20', 'Withdrawal', '-40.00')))
      .toMatch(/^This file holds 2 accounts\./);
  });

  it('are one when the other one had no lines, or is only named', () => {
    const part: Rows = [[[40, 'Everyday Checking - 000011114417']], ...balances('$500.00', '$554.90', ['Beginning balance', 'Ending balance']), NAMES, ...LINES];
    const other: Rows = [20, [[40, 'Share Savings - 000022228841']], ...balances('$25.00', '$25.00', ['Beginning balance', 'Ending balance']), [[40, 'No transactions this period']]];
    expect(outcome([[40, 'Deposits'], [-290, '$100.00']], ...part, ...other)).toEqual([-4510, 10_000]);
    for (const words of ['Overdraft protection comes from your savings account ending in 8841.', 'Linked savings account number: 000022228841', 'Your debit card number ending in 7702']) {
      expect(outcome([[40, 'Account number: 000011114417']], [[40, 'Deposits'], [-290, '$100.00']], [[40, words]], ...part)).toEqual([-4510, 10_000]);
    }
  });
});

describe('two statements in one PDF', () => {
  const ITS = (start: string, end: string) => balances(start, end, ['Beginning balance', 'Ending balance']);
  const part = (time: string, start: string, end: string, lines: Rows): Rows => [[[40, 'Harbor Bank checking'], [330, time]], [[40, 'Deposits'], [-290, '$100.00']], ...ITS(start, end), NAMES, ...lines];
  const FALL = part('October 3, 2026 - November 2, 2026', '$500.00', '$554.90', [row('10/05', 'Greenleaf Market', '-45.10'), row('10/15', 'Payroll', '100.00')]);
  const checked = (...pages: Rows[]) => {
    const file = open(...pages);
    return 'check' in file && file.check.fits ? file.lines.length : 'not checked';
  };

  it('are not checked when only the lines of the first one were understood', () => {
    expect(checked(FALL)).toBe(2);
    const other = part('March 3, 2026 - April 2, 2026', '$80.00', '$60.00', [row('3/05', 'Corner Cup', '-20.00')]);
    expect([checked(FALL, other), checked(other, FALL)]).toEqual(['not checked', 'not checked']);
  });

  it('are not checked when the second month goes on where the first one ended, but its lines are missing', () => {
    const next = part('November 3, 2026 - December 2, 2026', '$554.90', '$534.90', [row('11/05', 'Corner Cup', '-20.00')]);
    // either all three lines, or no word about a check
    expect([3, 'not checked']).toContain(checked(FALL, next));
  });

  it('are not checked when one balance counts for two accounts, and only their numbers say so', () => {
    expect(outcome([[40, 'Total beginning balance'], [-290, '$1,500.00']], [[40, 'Total ending balance'], [-290, '$1,514.90']], [[40, 'Deposits'], [-290, '$100.00']], 20,
      [[40, 'Account number: 000011114417']], NAMES, row('10/05', 'Greenleaf Market', '-45.10'), row('10/15', 'Payroll', '100.00'), 20,
      [[40, 'Transactions']], [[330, 'Account number: 000022228841 (see the last page)']], NAMES, row('10/20', 'Withdrawal', '-40.00'))).toMatch(/^unclear$|^This file holds 2 accounts\./);
  });
});

it('is not held up by a number without an end', () => {
  const from = performance.now();
  expect(outcome([[40, `Account ${'1'.repeat(80)}x`]], [[40, `Share ${'1-'.repeat(40)}x account`]], ...EVERY_BANK, ...balances('$500.00', '$545.10'), NAMES, row('10/05', 'Greenleaf Market', '45.10'))).toMatch(NOT_SAID);
  expect(performance.now() - from).toBeLessThan(1_000);
});

it('still reads the lines of a paper that does not say what it is, and says so', () => {
  const file = read([TIME, ...EVERY_BANK, ...balances('$500.00', '$414.90'), NAMES, row('10/05', 'Card purchase Greenleaf Market', '-45.10'), row('10/12', 'ATM withdrawal', '-40.00')]);
  expect(file).toEqual({ fits: false, lines: ['2026-10-05 Card purchase Greenleaf Market -45.10', '2026-10-12 ATM withdrawal -40.00'] });
});
