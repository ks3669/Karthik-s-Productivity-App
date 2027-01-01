import { describe, expect, it } from 'vitest';
import { readPages } from './index';
import { month, next, write, writeTwo, written, type About, type Style } from './pretendBank';

/**
 * "Checked" is a promise. So here are thousands of made-up papers in every form a bank may choose, with words that lead
 * astray and with lines that are missing. Whatever is called checked has to be right to the last line, and a paper that
 * lacks a line must never be called checked.
 */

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

/** The balances fit to a card and to an account alike when all signs are turned, so only the words of the paper can tell. */
describe('papers that do not clearly say if they are a card or an account', () => {
  for (const about of ['mixed', 'faint', 'false'] as About[]) {
    for (const style of STYLES.filter(({ isCard }) => isCard || about !== 'false')) {
      it(`never turns money in and money out round: ${about} ${JSON.stringify(style)}`, () => {
        let right = 0;
        for (let round = 0; round < ROUNDS; round += 1) {
          const payments = month(style.isCard, round % 2 === 0);
          const file = readPages(write(payments, { ...style, about }, 1 + next(300_000)));
          if ('problem' in file || !file.check.fits) continue;
          expect(file.lines.map(({ date, amount, description }) => `${date} ${amount} ${description}`).sort()).toEqual(written(payments));
          right += 1;
        }
        // where the paper does say it, sentences about the other kind must not stand in the way
        const isTold = style.signs !== 'columns' || style.hasNames;
        if (about === 'mixed' && isTold) expect(right).toBeGreaterThanOrEqual(0.9 * ROUNDS);
      });
    }
  }
});

describe('two accounts on one paper', () => {
  it.each([
    [['Checking activity', 'Savings activity']],
    [['Everyday Checking - 000011114417', 'Share Savings - 000022228841']],
    [['Account number 0000 1111 4417', 'Account number 0000 2222 8841']]
  ] as Array<[[string, string]]>)('are never taken in as one: %s', (titles) => {
    for (let round = 0; round < ROUNDS; round += 1) {
      const file = readPages(writeTwo(month(false), month(false), 1 + next(300_000), titles));
      expect('problem' in file ? file.problem : file.check).toMatch(/^This file holds 2 accounts\./);
    }
  });
});
