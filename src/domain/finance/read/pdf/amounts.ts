import type { Cents } from '../../types';
import { readMoney } from '../money';
import { gapBefore, type Piece } from './rows';

/** An amount in a row of words. It can be made of several of them: '-', '$' and '45.10'. */
export interface Amount {
  cents: Cents;
  said?: 'in' | 'out';
  x: number;
  right: number;
  /** Its first word, and the one behind its last. */
  from: number;
  to: number;
}

/** Money on paper always has its cents. A number without them is a check, a reference or a page. */
const NUMBER = /^[-+\u2013\u2014]?\(?[-+\u2013]?\$?[-+\u2013]?(?:\d{1,3}(?:,\d{3})+|\d+)?\.\d{2}\)?[-+\u2013]?(?:CR|DR)?$/i;
const BEFORE = /^(?:[-+\u2013\u2014(]?\$?|\$[-+\u2013]|\(\$?)$/;
const BEHIND = /^(?:[-\u2013)]|\)?(?:CR|DR)\.?)$/i;

/** Where the signs in front of a number begin. A dash that stands nearer to the word before it belongs to that one. */
function beginOf(words: readonly Piece[], at: number): number {
  let from = at;
  while (from > 0 && BEFORE.test(words[from - 1]?.text ?? '')) {
    const isMoneySign = words[from - 1]?.text === '$';
    const gap = gapBefore(words, from);
    if (!isMoneySign && (gap > 1.3 * (words[at]?.height ?? 0) || gapBefore(words, from - 1) < gap)) break;
    from -= 1;
  }
  return from;
}

/** The amount that begins or stands at this word, or nothing. */
function amountAt(words: readonly Piece[], at: number): Amount | undefined {
  const word = words[at];
  if (!word || !NUMBER.test(word.text) || words[at + 1]?.text === '%') return undefined;
  const from = beginOf(words, at);
  const behind = words[at + 1];
  const to = behind && BEHIND.test(behind.text) && gapBefore(words, at + 1) < 0.8 * word.height ? at + 2 : at + 1;
  const text = words.slice(from, to).map((one) => one.text).join('').replace(/\u2014/g, '-');
  const money = readMoney(text);
  // the place of an amount is the one of its number: a sign can stand far to the left
  return money && { ...money, x: word.x, right: words[to - 1]?.right ?? word.right, from, to };
}

/** What was found in the words of a row. Many ask for it, some of them once for every word, so each row is read only once. */
function once<T>(read: (words: readonly Piece[]) => readonly T[]): (words: readonly Piece[]) => readonly T[] {
  const known = new WeakMap<readonly Piece[], readonly T[]>();
  return (words) => {
    const found = known.get(words) ?? read(words);
    known.set(words, found);
    return found;
  };
}

export const amountsIn = once((words): Amount[] => {
  const found: Amount[] = [];
  words.forEach((_, at) => {
    const amount = at >= (found.at(-1)?.to ?? 0) ? amountAt(words, at) : undefined;
    if (amount) found.push(amount);
  });
  return found;
});

/** A sign of the paper behind an amount, like a star that leads to a note. */
const MARK = /^[^\p{L}\p{N}]+$/u;

/** The amounts at the end of a row, with nothing else between them and no words behind. */
export const lastAmounts = once((words): readonly Amount[] => {
  const all = amountsIn(words);
  let end = words.length;
  while (end > (all.at(-1)?.to ?? end) && MARK.test(words[end - 1]?.text ?? '')) end -= 1;
  let first = all.length;
  while (first > 0 && all[first - 1]?.to === end) {
    first -= 1;
    end = all[first]?.from ?? 0;
  }
  return all.slice(first);
});

/** The amounts at the beginning of a row, for a paper where they stand in front of the words. */
export function firstAmounts(words: readonly Piece[]): readonly Amount[] {
  const found: Amount[] = [];
  for (const amount of amountsIn(words)) {
    if (amount.from !== (found.at(-1)?.to ?? 0)) break;
    found.push(amount);
  }
  return found;
}
