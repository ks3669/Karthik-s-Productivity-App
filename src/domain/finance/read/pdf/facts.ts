import type { AccountKind, Cents, FileAccount } from '../../types';
import { lastDigitsOf } from '../lines';
import { amountsIn, type Amount } from './amounts';
import { above } from './columns';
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

/** Where some letters of a row stand on the paper. */
function placeOf({ words }: PaperRow, from: number, to: number) {
  let letters = 0;
  const inside = words.filter(({ text }) => {
    const start = letters;
    letters += text.length + 1;
    return start < to && start + text.length > from;
  });
  return { x: inside[0]?.x ?? 0, right: inside.at(-1)?.right ?? 0, last: words.indexOf(inside.at(-1) ?? words[0]!) };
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
  return rows.flatMap((row, at) => [...row.text.matchAll(name)].flatMap(({ 0: words, index }) => {
    if (OTHER.test(aroundOf(row.text, index, index + words.length))) return [];
    const place = placeOf(row, index, index + words.length);
    const beside = amountsIn(row.words).find(({ from }) => from > place.last);
    const between = beside && row.words.slice(place.last + 1, beside.from).map(({ text }) => text).join(' ').replace(/^total\b/i, '');
    // another name in between: this amount belongs to that one
    const amount = beside && !/\b(?:balance|total|credits?|debits?|payments?|deposits?|withdrawals?|purchases?)\b/i.test(between ?? '') ? beside : below(rows, at, place);
    return amount ? [{ cents: sign(amount), row: at }] : [];
  }));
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

/** Words that only the paper of a card has, and those of an account. */
const CARD = [/\bminimum payment\b/i, /\bcredit (?:limit|line)\b/i, /\bpayment due\b/i, /\bcash advances?\b/i, /\bbalance transfers?\b/i, /\bannual percentage rate\b/i,
  /\bpayments? (?:and|&) (?:other )?credits\b/i, /\bcredit card (?:statement|account)\b/i, /\bavailable credit\b/i, /\bpurchases\b/i];
const ACCOUNT = [/\bdeposits?\b/i, /\bwithdrawals?\b/i, /\bchecking\b/i, /\bsavings\b/i, /\boverdraft\b/i, /\b(?:ending|closing) (?:daily )?balance\b/i,
  /\b(?:beginning|opening) balance\b/i, /\bchecks (?:paid|cleared)\b/i, /\bdirect deposits?\b/i, /\badditions\b|\bsubtractions\b/i, /\bmember fdic\b/i];

/** What kind of account the paper is about. Nothing when it has about as much of one as of the other. */
function kindOf(text: string): AccountKind | undefined {
  const [card, account] = [CARD, ACCOUNT].map((words) => words.filter((word) => word.test(text)).length) as [number, number];
  if (Math.abs(card - account) < (card && account ? 2 : 1)) return undefined;
  if (card > account) return 'card';
  const [checking, savings] = [/\bchecking\b/gi, /\bsavings\b/gi].map((word) => text.match(word)?.length ?? 0) as [number, number];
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

/** The last digits of every account number that the paper names. */
const numbersIn = (rows: readonly PaperRow[]) => new Set(rows.flatMap(({ text }) =>
  [...text.matchAll(NUMBER)].flatMap(({ 0: all, 1: number = '' }) =>
    (/number|no\b|num|#|ending|:/i.test(all) && /\d{4}[\s.-]*$/.test(number) && !/\d[.]\d{2}\s*$/.test(number) ? lastDigitsOf(number) ?? [] : []))));

export interface Facts {
  account: FileAccount;
  /** How many account numbers it names. */
  numbers: number;
}

/** What the paper says about its account. `rows` are the ones that hold no payments: those name other banks. */
export function factsOf(rows: readonly PaperRow[]): Facts {
  const kind = kindOf(rows.map(({ text }) => text).join('\n'));
  const head = rows.filter(({ page }) => page === 1).map(({ text }) => text).join('\n');
  const banks = BANKS.filter(([, words]) => words.test(head)).map(([bank]) => bank);
  const numbers = numbersIn(rows);
  const [lastDigits] = numbers.size === 1 ? numbers : [];
  return {
    account: { ...(banks.length === 1 ? { bank: banks[0] } : {}), ...(kind ? { kind } : {}), ...(lastDigits ? { lastDigits } : {}) },
    numbers: numbers.size
  };
}
