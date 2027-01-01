import type { Cents } from '../../../domain/finance/types';

/**
 * The spellings the models and the list of companies read. They were trained on exactly these, so a change here
 * makes them guess worse. `guess.examples.json` has the lab's own spelling of a few hundred lines to compare with.
 */

// What counts as a gap in the lab: a few more signs than \s has, and one less.
const GAPS = /[\t-\r\x1c-\x20\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/;

const oneGap = (text: string): string => text.split(GAPS).filter(Boolean).join(' ');

/**
 * 'Card Purchase 12/14 Sq *Blue Bottle 44718' that took money becomes '- CARD PURCHASE 00/00 SQ *BLUE BOTTLE 000'.
 * Every digit is a 0, so no number of a card, a shop or a person is ever read. Of the amount only the direction counts.
 */
export function modelText(description: string, amount: Cents): string {
  const text = description.toUpperCase().replace(/\p{Nd}/gu, '0').replace(/0{4,}/g, '000');
  return (amount > 0 ? '+ ' : '- ') + oneGap(text);
}

/**
 * So many letters of a line are looked at. No bank writes that many, but a prepared file can, and looking for every
 * company in a line without an end takes minutes.
 */
export const LONGEST_LINE = 300;

/** What the chooser of companies reads: the same without the direction of the money. */
export const lineText = (model: string): string => model.slice(2);

/** The one spelling companies are compared in: "Lotus Nails & Spa" becomes 'LOTUS NAILS AND SPA'. */
export function key(name: string): string {
  // Taking letters apart is slow, and nearly every line and name is plain.
  const plain = /^[\x00-\x7f]*$/.test(name) ? name : name.normalize('NFKD').replace(/[^\x00-\x7f]/g, '');
  return plain.toUpperCase().replace(/['`.]/g, '').replace(/[^A-Z0-9&]+/g, ' ').replace(/&/g, ' AND ')
    .replace(/ +/g, ' ').trim();
}

const LETTERS = ' ABCDEFGHIJKLMNOPQRSTUVWXYZ0*#&\'-./:+,$@_;"()%!=?';
const NUMBER = new Map([...LETTERS].map((letter, at) => [letter, at + 2]));

/** Letters as numbers, at most `most` of them. 0 is an empty place, 1 any other sign. */
export function letterNumbers(text: string, most: number): Uint8Array {
  const numbers: number[] = [];
  for (const letter of text) {
    if (numbers.length === most) break;
    numbers.push(NUMBER.get(letter) ?? 1);
  }
  return Uint8Array.from(numbers);
}
