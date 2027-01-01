import { describe, expect, it } from 'vitest';
import { readPages, type Page, type Piece } from './index';
import { open } from './pretendPage';

/** A small paper: each row is the day, the words and the amount, and above them stand the two balances. */
function paper(end: string, rows: ReadonlyArray<[day: string, words: string, amount: string]>): Page[] {
  const pieces: Piece[] = [];
  let y = 50;
  const put = (x: number, text: string) => pieces.push({ text, x, right: x + text.length * 5, y, height: 9 });
  const row = (...all: Array<[x: number, text: string]>) => {
    for (const [x, text] of all) if (text) put(x, text);
    y += 14;
  };
  row([40, 'Harbor Savings Bank checking account'], [330, 'October 1, 2026 through October 31, 2026']);
  row([40, 'Beginning balance'], [260, '$1,000.00']);
  row([40, 'Ending balance'], [260, end]);
  row([40, 'Date'], [100, 'Description'], [450, 'Amount']);
  for (const [day, words, amount] of rows) row([40, day], [100, words], [480 - amount.length * 5, amount]);
  return [{ width: 612, height: 792, pieces }];
}
const read = (pages: Page[]) => {
  const file = readPages(pages);
  if ('problem' in file) throw new Error(file.problem);
  return { fits: file.check.fits, amounts: file.lines.map(({ amount }) => amount), skipped: file.skipped.map(({ why }) => why) };
};
const PAID: Array<[string, string, string]> = [['10/05', 'Greenleaf Market', '-45.10'], ['10/06', 'Brightwater Payroll', '2,000.00'], ['10/20', 'Maple Court Apts', '-900.00']];

it('names a fee and its refund that have no day, although the balances fit without them', () => {
  const found = read(paper('$2,054.90', [...PAID, ['', 'Overdraft fee', '-25.00'], ['', 'Overdraft fee refund', '25.00']]));
  expect(found.fits).toBe(true);
  // either they are among the lines, or the person is told about them
  expect(found.amounts.length + found.skipped.length).toBe(5);
});

/** A sum is worth as much as its lines, so it fits as well as they do. */
describe('a sum that takes the place of its lines', () => {
  it('is never called checked when the amounts of the lines stand where nobody looks for them', () => {
    const file = open([
      [[40, 'Harbor Bank checking'], [330, 'October 1, 2026 through October 31, 2026']], [[40, 'Deposits'], [-300, '$100.00']],
      [[40, 'Beginning balance'], [-300, '$1,000.00']], [[40, 'Ending balance'], [-300, '$985.00']], 20,
      [[40, 'Number'], [90, 'Date'], [-200, 'Amount']], [[40, '1043'], [90, '10/07'], [-200, '35.00']], 20,
      [[40, 'Withdrawals'], [90, '2 items totaling'], [-200, '$80.00']],
      [[40, '10/05'], [-120, '45.00'], [130, 'Greenleaf Market']], [[40, '10/06'], [-120, '35.00'], [130, 'Harbor Outfitters']], 20,
      [[40, 'Deposits'], [90, '1 items totaling'], [-200, '$100.00']], [[40, '10/15'], [-120, '100.00'], [130, 'Northwind Payroll']]
    ]);
    if ('problem' in file || !file.check.fits) return;
    expect(file.lines.map(({ amount }) => amount).sort((a, b) => a - b)).toEqual([-4500, -3500, -3500, 10_000]);
  });

  it('is never called checked when its lines are checks without a title', () => {
    const file = open([
      [[40, 'Harbor Bank checking'], [330, 'October 1, 2026 through October 31, 2026']], [[40, 'Deposits'], [-300, '$100.00']],
      [[40, 'Beginning balance'], [-300, '$1,000.00']], [[40, 'Ending balance'], [-300, '$899.67']], 20,
      [[40, 'Deposits']], [[40, 'Date'], [90, 'Description'], [-540, 'Amount']], [[40, '10/15'], [90, 'Northwind Payroll'], [-540, '100.00']], 20,
      [[40, 'Withdrawals']], [[40, 'Date'], [90, 'Description'], [-540, 'Amount']], [[40, '10/20'], [90, 'Harbor Outfitters'], [-540, '-2.00']], 20,
      [[40, '10/05'], [90, '1041'], [-260, '-120.00'], [300, '10/12'], [350, '1047'], [-540, '-33.33']],
      [[40, '10/06'], [90, '1042*'], [-260, '-45.00'], [300, 'Total checks'], [-540, '-$198.33']]
    ]);
    expect('check' in file && file.check.fits && file.lines.some(({ amount }) => amount === -19_833)).toBe(false);
  });

  it('is never called checked when its lines begin with the number of a check', () => {
    const file = open([
      [[40, 'Harbor Bank checking'], [330, 'October 1, 2026 through October 31, 2026']], [[40, 'Deposits'], [-300, '$100.00']],
      [[40, 'Beginning balance'], [-300, '$1,000.00']], [[40, 'Ending balance'], [-300, '$935.00']], 20,
      [[40, 'Deposits']], [[40, 'Date'], [120, 'Description'], [-540, 'Amount']], [[40, '10/15'], [120, 'Northwind Payroll'], [-540, '100.00']], 20,
      [[40, 'No.'], [120, 'Description'], [300, 'Date paid'], [-540, 'Amount']],
      [[40, '1041'], [120, '^'], [300, '10/05'], [-540, '$120.00']], [[40, '1042'], [120, '^'], [300, '10/06'], [-540, '45.00']],
      [[40, 'harbor'], [120, 'Total checks paid'], [-540, '$165.00']]
    ]);
    expect('check' in file && file.check.fits && file.lines.length !== 3).toBe(false);
  });
});

it('names two payments with a day outside of the month that are worth nothing together', () => {
  const found = read(paper('$2,054.90', [...PAID, ['12/24', 'Harbor Outfitters', '-60.00'], ['12/26', 'Harbor Outfitters return', '60.00']]));
  expect(found.amounts.length + found.skipped.length).toBe(5);
});

it('does not speak of a row that the balances show to be no payment', () => {
  const found = read(paper('$2,054.90', [...PAID, ['11/27', 'Harbor Savings loan, next payment', '-310.00']]));
  expect(found).toEqual({ fits: true, amounts: [-4510, 200_000, -90_000], skipped: [] });
});
