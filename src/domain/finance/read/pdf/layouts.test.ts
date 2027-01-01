import { expect, it } from 'vitest';
import { readPages, type Page } from './index';

/** Made-up papers in forms that banks use and that are easy to read wrong. All letters are 4 wide and 8 tall. */

/** Words and where they begin. A place below zero is where they end, as with numbers. */
type Cell = [x: number, text: string];

function page(rows: ReadonlyArray<Cell[] | number>): Page {
  const pieces: Page['pieces'] = [];
  let y = 50;
  for (const row of rows) {
    if (typeof row === 'number') {
      y += row;
      continue;
    }
    for (const [at, text] of row) {
      const x = at < 0 ? -at - text.length * 4 : at;
      pieces.push({ text, x, right: x + text.length * 4, y, height: 8 });
    }
    y += 11;
  }
  return { width: 612, height: 792, pieces };
}

function read(...pages: Array<ReadonlyArray<Cell[] | number>>) {
  const file = readPages(pages.map(page));
  if ('problem' in file) throw new Error(file.problem);
  return { fits: file.check.fits, lines: file.lines.map(({ date, description, amount }) => `${date} ${description} ${(amount / 100).toFixed(2)}`) };
}

const ACCOUNT: Cell[][] = [[[40, 'Harbor Savings Bank'], [330, 'June 1, 2026 through June 30, 2026']], [[40, 'Your checking account, deposits and withdrawals']]];
const CARD: Cell[][] = [[[40, 'Harbor Savings Bank'], [330, 'June 1, 2026 through June 30, 2026']], [[40, 'Credit limit $9,000.00. Minimum payment due $40.00']]];
const balances = (start: string, end: string): Cell[][] => [[[40, 'Beginning balance'], [-300, start]], [[40, 'Ending balance'], [-300, end]]];

it('reads checks that stand side by side, with a number of the bank in between and the total behind the last one', () => {
  expect(read([
    ...ACCOUNT, ...balances('$1,000.00', '$1,326.67'), 20,
    [[40, 'Deposits']], [[40, 'Date'], [90, 'Description'], [-570, 'Amount']],
    [[40, 'Jun 5'], [90, 'Northwind Payroll'], [-570, '1,200.00']], 20,
    [[40, 'Checks paid']],
    [[40, 'Check'], [100, 'Date'], [170, 'Ref number'], [-290, 'Amount'], [320, 'Check'], [380, 'Date'], [450, 'Ref number'], [-570, 'Amount']],
    [[40, '1043'], [100, 'Jun 10'], [170, '8912204417'], [-290, '48.00'], [320, '1047*'], [380, 'Jun 24'], [450, '8610043378'], [-570, '15.75']],
    [[40, '1044'], [100, 'Jun 12'], [170, '8357714420'], [-290, '650.00'], [320, 'Total checks'], [-570, '$873.33']],
    [[40, '1045'], [100, 'Jun 13'], [170, '8357714421'], [-290, '159.58']]
  ])).toEqual({
    fits: true,
    lines: ['2026-06-05 Northwind Payroll 1200.00', '2026-06-10 Check 1043 -48.00', '2026-06-12 Check 1044 -650.00', '2026-06-13 Check 1045 -159.58', '2026-06-24 Check 1047 -15.75']
  });
});

it('reads checks with marks behind their numbers and the day behind the words or the amount', () => {
  const lines = ['2026-06-10 Check 1043 -48.00', '2026-06-24 Check 1046 -15.75'];
  const paper = (...rows: Cell[][]) => read([...ACCOUNT, ...balances('$1,000.00', '$936.25'), 20, [[40, 'Checks paid']], ...rows]);
  expect(paper(
    [[40, 'Check no.'], [120, 'Description'], [400, 'Date paid'], [-570, 'Amount']],
    [[40, '1043'], [62, '^'], [-430, '06/10'], [-570, '$48.00']],
    [[40, '1046'], [62, '*'], [70, '^'], [-430, '06/24'], [-570, '15.75']]
  )).toEqual({ fits: true, lines });
  expect(paper(
    [[40, 'Number'], [-150, 'Amount'], [170, 'Paid'], [250, 'Number']],
    [[40, '1043'], [-150, '48.00'], [170, '06/10'], [250, '070412290']],
    [[40, '1046'], [62, '*'], [-150, '15.75'], [170, '06/24'], [250, '071954556']]
  )).toEqual({ fits: true, lines });
});

it('reads amounts in front of the words, beside a box with a sum, and names of balances over two rows', () => {
  expect(read([
    ...ACCOUNT, 10, [[40, 'Beginning'], [140, 'Deposits and'], [240, 'Ending']], [[40, 'balance'], [140, 'other additions'], [240, 'balance']],
    [[-80, '1,000.00'], [-190, '1,530.90'], [-280, '2,458.13']], 20,
    [[40, 'Deposits and other additions']], [[40, 'Date'], [-136, 'Amount'], [152, 'Description']],
    [[40, '06/05'], [-136, '1,530.45'], [152, 'Direct deposit Northwind Payroll'], [456, 'There were 2 deposits']],
    [[40, '06/12'], [-136, '.45'], [152, '4417 Interest payment'], [456, 'totaling $1,530.90.']], 20,
    [[40, 'Withdrawals']], [[40, 'Date'], [-136, 'Amount'], [152, 'Description']],
    [[40, '06/08'], [-136, '72.77'], [152, '4417 Purchase Yardley Garden 9.75 each'], [456, 'There was 1 withdrawal']],
    [[152, 'Dunmarrow IL'], [456, 'totaling $72.77.']]
  ])).toEqual({
    fits: true,
    lines: ['2026-06-05 Direct deposit Northwind Payroll 1530.45', '2026-06-08 4417 Purchase Yardley Garden 9.75 each Dunmarrow IL -72.77', '2026-06-12 4417 Interest payment 0.45']
  });
});

const LAST_ROW: Cell[] = [[40, 'Date'], [90, 'Description'], [-430, 'Amount subtracted'], [-500, 'Amount added'], [-570, 'Balance']];

it('reads amounts that stand in the last row of a payment, whatever its words are', () => {
  expect(read([
    ...ACCOUNT, ...balances('$1,000.00', '$789.11'), 20, LAST_ROW,
    [[40, '06/03'], [90, 'Debit card purchase 06/01 02:31p']], [[90, 'TOTAL HOME REPAIR WESTMERE TX'], [-430, '180.39'], [-570, '819.61']],
    [[40, '06/09'], [90, 'Deposit correction, counted 200.50, not 200.00'], [-500, '0.50'], [-570, '820.11']],
    [[40, '06/10'], [90, 'Debit card purchase 06/09 04:45p']], [[90, 'PAGE 1 BOOKS MILLBRANDT'], [-430, '31.00'], [-570, '789.11']]
  ])).toEqual({
    fits: true,
    lines: ['2026-06-03 Debit card purchase 06/01 02:31p TOTAL HOME REPAIR WESTMERE TX -180.39', '2026-06-09 Deposit correction, counted 200.50, not 200.00 0.50',
      '2026-06-10 Debit card purchase 06/09 04:45p PAGE 1 BOOKS MILLBRANDT -31.00']
  });
});

it('reads titles that are printed twice to look bold, and words that come in pieces', () => {
  const bold = (x: number, ...pieces: string[]): Cell[] => pieces.flatMap((text, at): Cell[] => {
    const from = x + pieces.slice(0, at).join('').length * 4;
    return [[from, text], [from + 0.4, text]];
  });
  expect(read([
    ...ACCOUNT, ...balances('$1,000.00', '$2,180.00'), 20, bold(40, 'Depo', 'sits'), [[40, 'Date'], [90, 'Description'], [-570, 'Amount']],
    [[40, '06/0'], [56, '5'], [90, 'North'], [110, 'wind Payroll'], [550, '00.00'], [538, '1,2']], 20,
    bold(40, 'With', 'draw', 'als'), [[40, '06/08'], [90, 'CORNER FUEL'], [-570, '20.00']]
  ])).toEqual({ fits: true, lines: ['2026-06-05 Northwind Payroll 1200.00', '2026-06-08 CORNER FUEL -20.00'] });
});

it('gives a payment its own day when the end of a page cuts it in two', () => {
  const head: Cell[][] = [[[40, 'Harbor Savings Bank'], [500, 'Page 2 of 2']]];
  expect(read(
    [...ACCOUNT, ...balances('$1,000.00', '$950.00'), 560, LAST_ROW,
      [[40, '06/03'], [90, 'Debit card purchase 06/01 02:31p']], [[90, 'PINE STREET BIKES'], [-430, '20.00'], [-570, '980.00']],
      [[40, '06/04'], [90, 'Debit card purchase 06/02 08:37p']]],
    [...head, 20, LAST_ROW, [[90, 'CORNER FUEL 0042'], [-430, '30.00'], [-570, '950.00']]]
  )).toEqual({
    fits: true,
    lines: ['2026-06-03 Debit card purchase 06/01 02:31p PINE STREET BIKES -20.00', '2026-06-04 Debit card purchase 06/02 08:37p CORNER FUEL 0042 -30.00']
  });
});

it('takes a fee and interest without a day from a card, and no amount from the rewards beside or the rates below', () => {
  expect(read([
    ...CARD, [[40, 'Previous balance'], [-300, '$500.00']], [[40, 'New Balance Total'], [-300, '$285.56']], 20,
    [[40, 'Payments and credits'], [408, 'REWARDS']], [[40, 'Date'], [100, 'Description'], [-384, 'Amount'], [408, 'Previous balance'], [-568, '$22.14']],
    [[40, '06/04'], [100, 'ONLINE PAYMENT, THANK YOU'], [-384, '-$300.00'], [408, 'Earned on payments'], [-568, '+$7.50']], 12,
    [[40, 'Purchases']], [[40, '06/06'], [100, 'RUBY LANTERN CINEMA'], [-384, '$45.56'], [408, 'Redeem $25.00 or more.']], 12,
    [[40, 'Fees and interest']], [[100, 'Late fee'], [-384, '$29.00']], [[100, 'Total fees for this period'], [-384, '$29.00']], 12,
    [[100, 'Interest charge on purchases'], [-384, '$11.00']], [[100, 'Total interest for this period'], [-384, '$11.00']], 20,
    [[40, 'Interest charge calculation']], [[40, 'Type of balance'], [200, 'Annual rate'], [-384, 'Balance'], [-500, 'Interest charge']],
    [[40, 'Purchases'], [200, '21.24%'], [-384, '$610.00'], [-500, '$11.00']]
  ])).toEqual({
    fits: true,
    lines: ['2026-06-04 ONLINE PAYMENT, THANK YOU 300.00', '2026-06-06 RUBY LANTERN CINEMA -45.56', '2026-06-30 Late fee -29.00', '2026-06-30 Interest charge on purchases -11.00']
  });
});

const TEAS = ['12.10', '8.40', '30.00', '6.50'];

it('reads a card with a star behind the day, a sign behind the amount and money of another country beside it', () => {
  expect(read([
    ...CARD, [[40, 'Previous balance'], [-300, '$500.00']], [[40, 'New balance'], [-300, '$492.52']], 20,
    [[40, 'Payments'], [-562, 'Amount']], [[40, '06/03/26*'], [100, 'ONLINE PAYMENT - THANK YOU'], [-562, '-$200.00']], 20,
    [[40, 'Detail'], [470, '\u2666 - denotes more time to pay']], [[40, 'Card ending 2-23005'], [-480, 'Foreign spend'], [-562, 'Amount']],
    ...TEAS.flatMap((amount): Cell[][] => [
      [[40, '06/21/26'], [100, 'GREEN KETTLE TEA'], [286, 'PORT ELLERY'], [426, 'WA'], [-562, `$${amount}`], [566, '\u2666']], [[100, 'RESTAURANT']]
    ]),
    [[40, '06/24/26'], [100, '1/2 PRICE TIRES'], [286, 'SORREL CITY'], [426, 'AZ'], [-562, '$110.02'], [566, '\u2666']], [[100, '+18005550145']],
    [[40, '06/25/26'], [100, 'CAFE ILHAVO'], [286, 'LISBOA'], [-480, '23.10'], [-562, '$25.50'], [566, '\u2666']], [[100, 'RESTAURANT'], [-480, 'European Union Euro']]
  ])).toMatchObject({
    fits: true,
    lines: [expect.stringMatching(/^2026-06-03 ONLINE PAYMENT - THANK YOU 200\.00$/), ...TEAS.map((amount) => expect.stringContaining(` -${amount}`)), expect.stringMatching(/^2026-06-24 1\/2 PRICE TIRES .*-110\.02$/),
      expect.stringMatching(/^2026-06-25 CAFE ILHAVO LISBOA .*-25\.50$/)]
  });
});
