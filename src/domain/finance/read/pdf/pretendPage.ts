import { readPages, type Page } from './index';

/** For the tests: made-up papers as words with their places. All letters are 4 wide and 8 tall. */

/** Words and where they begin. A place below zero is where they end, as with numbers. */
export type Cell = [x: number, text: string];

/** One page, row by row. A number is an empty space of so many points. */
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

/** All that the reader says about a paper. */
export const open = (...pages: Array<ReadonlyArray<Cell[] | number>>) => readPages(pages.map(page));

/** Whether the balances fit, and each line as one text. */
export function read(...pages: Array<ReadonlyArray<Cell[] | number>>) {
  const file = open(...pages);
  if ('problem' in file) throw new Error(file.problem);
  return { fits: file.check.fits, lines: file.lines.map(({ date, description, amount }) => `${date} ${description} ${(amount / 100).toFixed(2)}`) };
}
