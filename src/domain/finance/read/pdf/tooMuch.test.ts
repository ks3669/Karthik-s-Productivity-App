import { describe, expect, it } from 'vitest';
import { readPages, type Page } from './index';

/** A PDF can be made to hold anything, and it is read in the page. Whatever is in it, the page must not stand still. */

const REFUSED = { problem: 'This PDF holds more text than a statement does. Download the statement as CSV or QFX from your bank\'s site instead.' };
/** Much more than it takes, because other tests run beside this one. */
const LONGEST = 2_000;

const HEAD = ['Harbor Bank checking', 'October 1, 2026 through October 31, 2026', 'Beginning balance $500.00', 'Ending balance $400.00', 'Date Description Amount'];
/** Each text is a row of its own. A page has room for as many as it needs. */
const page = (rows: readonly string[]): Page => ({
  width: 612, height: 20 * rows.length + 100, pieces: rows.map((text, at) => ({ text, x: 40, right: 560, y: 50 + at * 20, height: 9 }))
});
const timed = (pages: Page[]) => {
  const from = performance.now();
  const file = readPages(pages);
  return { file, took: performance.now() - from };
};

describe('a PDF that was made to hold up the page', () => {
  it('is refused when one row holds 20,000 words', () => {
    const pieces = Array.from({ length: 20_000 }, (_, at) => ({ text: `w${at}`, x: 40 + at / 40, right: 40 + at / 40 + 0.02, y: 60, height: 9 }));
    const { file, took } = timed([{ width: 612, height: 792, pieces }]);
    expect(file).toEqual(REFUSED);
    expect(took).toBeLessThan(LONGEST);
  });

  it('is refused when all of it is more than 200 full pages', () => {
    const { file, took } = timed(Array.from({ length: 30 }, () => page(Array.from({ length: 700 }, () => 'Greenleaf Market and more words of no use at all'))));
    expect(file).toEqual(REFUSED);
    expect(took).toBeLessThan(LONGEST);
  });

  it.each<[string, string]>([
    ['digits', '1'.repeat(2_900)],
    ['digits with lines between', '1-'.repeat(1_450)],
    ['an account number that never ends', `Account number ${'1'.repeat(2_800)}x`],
    ['dollar signs', '$ '.repeat(1_450)],
    ['commas', '1,'.repeat(1_450)],
    ['dots', '. '.repeat(1_450)],
    ['the name of an account', 'checking '.repeat(320)],
    ['names with capital letters', `${'Aa '.repeat(950)}z`],
    ['names of balances', 'beginning balance '.repeat(160)],
    ['days', '10/05 '.repeat(480)],
    ['amounts', '1.00 '.repeat(580)]
  ])('does not take long with rows that are full of %s', (_, text) => {
    const { took } = timed([page([...HEAD, ...Array.from({ length: 20 }, () => text), '10/05 Greenleaf Market -100.00'])]);
    expect(took).toBeLessThan(LONGEST);
  });
});

it('reads 200 pages of payments', () => {
  const line = (at: number) => `10/${String((at % 28) + 1).padStart(2, '0')} Greenleaf Market ${at} ${at % 2 ? '' : '-'}1.00`;
  const pages = Array.from({ length: 200 }, (_, at) => page([...(at ? [] : [...HEAD.slice(0, 3), 'Ending balance $500.00', 'Deposits $4,000.00', HEAD[4] ?? '']), ...Array.from({ length: 40 }, (_row, row) => line(at * 40 + row))]));
  const { file } = timed(pages);
  expect(file).toMatchObject({ check: { fits: true } });
  expect('lines' in file && file.lines.length).toBe(8_000);
});
