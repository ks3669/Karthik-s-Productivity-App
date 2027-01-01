import { expect, it } from 'vitest';
import { readPages, type Page, type Piece } from './index';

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

it('names two payments with a day outside of the month that are worth nothing together', () => {
  const found = read(paper('$2,054.90', [...PAID, ['12/24', 'Harbor Outfitters', '-60.00'], ['12/26', 'Harbor Outfitters return', '60.00']]));
  expect(found.amounts.length + found.skipped.length).toBe(5);
});

it('does not speak of a row that the balances show to be no payment', () => {
  const found = read(paper('$2,054.90', [...PAID, ['11/27', 'Harbor Savings loan, next payment', '-310.00']]));
  expect(found).toEqual({ fits: true, amounts: [-4510, 200_000, -90_000], skipped: [] });
});
