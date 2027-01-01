import type { AccountKind, Cents, FileAccount } from '../../types';
import { lastDigitsOf } from '../lines';
import { amountsIn, type Amount } from './amounts';
import { above } from './columns';
import { kindOf, type Kind } from './kind';
import { cellsOf, type PaperRow } from './rows';

/** A balance that the paper names, and the row it stands in. */
export interface Named {
  cents: Cents;
  row: number;
}

const START = /\b(?:beginning|opening|starting|previous|prior|last)\s+(?:statement\s+|account\s+|total\s+|month(?:ly|'?s)\s+)?balance\b|\bbalance\s+(?:brought\s+)?forward\b|\bbalance\s+(?:on\s+|from\s+)?(?:your\s+)?(?:last|previous|prior)\s+statement\b/gi;
const END = /\b(?:ending|closing|new|final|january|february|march|april|may|june|july|august|september|october|november|december)\s+(?:statement\s+|account\s+|total\s+)?balance\b|\bbalance\s+(?:on\s+)?this\s+statement\b|\b(?<!(?:last|previous|prior)\s)statement\s+balance\b/gi;
/** Other things that have a balance: points, money back, an average. */
const OTHER = /\b(?:average|daily|minimum|available|points?|rewards?|cash ?back|bonus|miles|escrow|principal|subject to)\b/i;

/** Where each word of a row begins in its text. */
function startsOf({ words }: PaperRow): number[] {
  let letters = 0;
  return words.map(({ text }) => {
    const start = letters;
    letters += text.length + 1;
    return start;
  });
}

/** The word that this letter of the text is in. It is looked for in halves, because a row can hold many names. */
function wordAt(starts: readonly number[], letter: number): number {
  let [low, high] = [0, starts.length - 1];
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if ((starts[middle] ?? 0) <= letter) low = middle;
    else high = middle - 1;
  }
  return low;
}

/** The amount below a name, as in a box with names above their amounts. */
function below(rows: readonly PaperRow[], at: number, { x, right }: { x: number; right: number }): Amount | undefined {
  const row = rows[at];
  for (let down = at + 1; row && down <= at + 3; down += 1) {
    const next = rows[down];
    if (!next || next.page !== row.page || next.y - row.y > 4 * row.height) return undefined;
    const amount = amountsIn(next.words).find((one) => one.x < right + row.height && one.right > x - row.height);
    if (amount) return amount;
  }
  return undefined;
}

const AMOUNT = /\$?[\d,]*\.\d{2}\b/;
/** The words right before and behind a name, up to the next amount. What stands behind that one is about something else. */
const aroundOf = (text: string, from: number, to: number) =>
  `${text.slice(Math.max(0, from - 20), from).split(AMOUNT).at(-1)} ${text.slice(to, to + 20).split(AMOUNT)[0]}`;

/** All amounts that stand beside or below such a name. The next name ends where it may be looked for. */
function namedBy(rows: readonly PaperRow[], name: RegExp, sign: (amount: Amount) => Cents): Named[] {
  return rows.flatMap((row, at) => {
    const found = [...row.text.matchAll(name)];
    const starts = found.length ? startsOf(row) : [];
    return found.flatMap(({ 0: words, index }) => {
      const end = index + words.length;
      if (OTHER.test(aroundOf(row.text, index, end))) return [];
      const last = wordAt(starts, end - 1);
      const beside = amountsIn(row.words).find(({ from }) => from > last);
      const between = beside && row.text.slice(starts[last + 1], starts[beside.from]).replace(/^total\b/i, '');
      const place = { x: row.words[wordAt(starts, index)]?.x ?? 0, right: row.words[last]?.right ?? 0 };
      // another name in between: this amount belongs to that one
      const amount = beside && !/\b(?:balance|total|credits?|debits?|payments?|deposits?|withdrawals?|purchases?)\b/i.test(between ?? '') ? beside : below(rows, at, place);
      return amount ? [{ cents: sign(amount), row: at }] : [];
    });
  });
}

/** The amounts below a name that goes over two or three rows: 'Beginning' above 'balance'. */
const stackedBy = (rows: readonly PaperRow[], name: RegExp, sign: (amount: Amount) => Cents): Named[] => rows.flatMap((row, at) =>
  cellsOf(row).flatMap((cell) => {
    const words = above(rows, at, cell);
    if (cell.text.search(name) >= 0) return [];
    const amount = words.search(name) >= 0 && !OTHER.test(words) ? below(rows, at, cell) : undefined;
    return amount ? [{ cents: sign(amount), row: at }] : [];
  }));

/** What the paper says it had at the start and has at the end. On a card it is what somebody owes, and CR means that the bank owes it. */
export function balancesOf(rows: readonly PaperRow[], isCard: boolean): { starts: Named[]; ends: Named[] } {
  const sign = ({ cents, said }: Amount) => (isCard && said ? -cents : cents);
  const all = (name: RegExp) => [...namedBy(rows, name, sign), ...stackedBy(rows, name, sign)].sort((a, b) => a.row - b.row);
  return { starts: all(START), ends: all(END) };
}

/** What an account is called, when it is one. */
function calledIn(text: string): AccountKind {
  const [checking, savings] = [/\bchecking\b/gi, /\bsavings\b(?! bank)/gi].map((word) => text.match(word)?.length ?? 0) as [number, number];
  return savings > checking ? 'savings' : checking ? 'checking' : 'other';
}

/** How banks write themselves on their own paper. */
const BANKS: ReadonlyArray<[string, RegExp]> = [
  ['Chase', /\bjpmorgan chase\b|\bchase\.com\b/i], ['Bank of America', /\bbank ?of ?america\b/i], ['Wells Fargo', /\bwells ?fargo\b/i],
  ['Citi', /\bciti(?:bank|cards)?\b/i], ['Capital One', /\bcapital ?one\b/i], ['American Express', /\bamerican ?express\b/i],
  ['Discover', /\bdiscover\.com\b|\bdiscover (?:bank|card|it)\b/i], ['Apple Card', /\bapple card\b/i], ['US Bank', /\bu\.?s\.? ?bank\b/i], ['PNC', /\bpnc\b/i],
  ['TD', /\btd bank\b/i], ['Ally', /\bally bank\b|\bally\.com\b/i], ['Charles Schwab', /\bcharles schwab\b|\bschwab\.com\b/i],
  ['Navy Federal', /\bnavy federal\b/i], ['USAA', /\busaa\b/i]
];

const NUMBER = /\b(?:account|acct|card)\b(?:\s+(?:number|no\.?|num|#))?(?:\s+ending)?(?:\s+in)?\s*[:#]?\s*((?:[\dx*\u2022.-]+\s?){1,6})/gi;

/** What is said about an account that only helps this one out, and about its debit card. */
const HELPER = /\b(?:overdraft|protection|linked|transfers?|debit card)\b/i;

/** The last digits of every account number that these rows name. */
const numbersIn = (rows: readonly PaperRow[]) => new Set(rows.flatMap(({ text }) =>
  [...text.matchAll(NUMBER)].flatMap(({ 0: all, 1: number = '' }) =>
    (/number|no\b|num|#|ending|:/i.test(all) && /\d{4}[\s.-]*$/.test(number) && !/\d[.]\d{2}\s*$/.test(number) ? lastDigitsOf(number) ?? [] : []))));

export interface Facts extends Kind {
  /** Without its kind, because that one decides too much to be guessed. */
  account: FileAccount;
  /** What it is called when it is an account. */
  called: AccountKind;
  /** How many account numbers it names, without those of accounts that only help this one out. */
  numbers: number;
}

/** What the paper says about its account. `rows` are the ones that hold no payments: those name other banks. */
export function factsOf(rows: readonly PaperRow[]): Facts {
  const head = rows.filter(({ page }) => page === 1).map(({ text }) => text).join('\n');
  const banks = BANKS.filter(([, words]) => words.test(head)).map(([bank]) => bank);
  const numbers = numbersIn(rows);
  const [lastDigits] = numbers.size === 1 ? numbers : [];
  return {
    account: { ...(banks.length === 1 ? { bank: banks[0] } : {}), ...(lastDigits ? { lastDigits } : {}) },
    ...kindOf(rows), called: calledIn(rows.map(({ text: words }) => words).join('\n')), numbers: numbersIn(rows.filter(({ text }) => !HELPER.test(text))).size
  };
}
