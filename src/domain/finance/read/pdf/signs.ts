import type { AccountKind, Cents, FileProblem } from '../../types';
import { below } from '../money';
import { signsOf, wordsSay } from '../sign';
import type { Entry } from './entries';
import type { Named } from './facts';
import type { Kind, Sure } from './kind';
import type { Way } from './titles';

/** A payment whose amount was found. */
export type Paid = Entry & { amount: NonNullable<Entry['amount']> };

/** One way to understand the signs of a paper. Below zero is money out. `isCard` tells what its balances mean. */
export interface Reading {
  amounts: Cents[];
  isCard: boolean;
}

const turn = (cents: Cents): Cents => (cents === 0 ? 0 : -cents);
const go = (way: Way, cents: Cents): Cents => (way === 'out' ? below(cents) : Math.abs(cents));
/** What the paper itself says beside the amount: its column, or CR and DR. */
const toldWay = ({ column, amount }: Paid): Way | undefined => column ?? amount.said;

/**
 * The title decides: below 'Withdrawals' money goes out. Whether those have a minus or not is the same for most of them,
 * so one with the other sign is the other way: a purchase that was given back.
 */
function byTitle(entries: readonly Paid[], other: (cents: Cents) => Cents): Cents[] {
  const sums = { in: 0, out: 0 };
  for (const { way, amount } of entries) if (way) sums[way] += Math.sign(amount.cents);
  return entries.map((entry) => {
    const { way, amount: { cents } } = entry;
    const told = toldWay(entry);
    if (told) return go(told, cents);
    if (!way) return other(cents);
    const isUsual = Math.sign(cents) === (sums[way] < 0 ? -1 : 1);
    return go(isUsual ? way : way === 'in' ? 'out' : 'in', cents);
  });
}

/** The balance beside each line decides: where it grows by the amount, money came in. Nothing when one line has none. */
function byBalance(entries: readonly Paid[], start: Cents | undefined): Cents[] | undefined {
  let before = start;
  const amounts: Cents[] = [];
  for (const { amount, balance } of entries) {
    if (before === undefined || !balance || Math.abs(balance.cents - before) !== Math.abs(amount.cents)) return undefined;
    amounts.push(balance.cents - before);
    before = balance.cents;
  }
  return amounts;
}

/**
 * Whether the paper says for each line which way the money went, in words that mean the same on a card and on an account,
 * and says it for both ways. One way alone could be a title that belongs to something else, and so could a title whose
 * lines do not all have the same sign.
 */
function saysBothWays(entries: readonly Paid[]): boolean {
  const ways = new Set(entries.map((entry) => (entry.isVague ? undefined : toldWay(entry) ?? entry.way)));
  const below = new Set(entries.filter((entry) => !toldWay(entry)).map(({ way, amount }) => `${way} ${amount.cents < 0}`));
  return ways.size === 2 && !ways.has(undefined) && !(['in', 'out'] as const).some((way) => below.has(`${way} true`) && below.has(`${way} false`));
}

const saidBy = (entries: readonly Paid[], amounts: readonly Cents[]) => wordsSay(entries.map(({ description }, at) => ({ description, amount: amounts[at] ?? 0 })));

/** The signs of an account as they are printed. Where nothing has a minus, or the words say the opposite, this is no account. */
function isLikely(entries: readonly Paid[], amounts: readonly Cents[], sure: Sure): boolean {
  const words = saidBy(entries, amounts);
  return words === 'minus is out' || (sure === 'account' && words !== 'plus is out' && amounts.some((cents) => cents < 0));
}

/**
 * Every way to understand the signs that this kind of paper can have, the most likely first. The balances choose between
 * them, but they can never choose between a card and an account: with all signs turned they fit as well. So when the
 * paper does not say what it is, only what it says about each line counts, and nothing may speak against the result.
 */
export function readingsOf(entries: readonly Paid[], { sure, isOwed, isKept }: Kind, starts: readonly Named[]): Reading[] {
  const keep = (cents: Cents) => cents;
  if (!sure) {
    const kinds = saysBothWays(entries) ? [...(isOwed ? [] : [false]), ...(isKept ? [] : [true])] : [];
    return kinds.map((isCard) => ({ amounts: byTitle(entries, keep), isCard }));
  }
  const isTold = entries.every((entry) => toldWay(entry) ?? entry.way);
  const printed = (other: (cents: Cents) => Cents) => [
    entries.map((entry) => { const told = toldWay(entry); return told ? go(told, entry.amount.cents) : other(entry.amount.cents); }),
    byTitle(entries, other)
  ];
  const told = isTold ? [byTitle(entries, keep)] : [];
  if (sure === 'card') return [...told, ...printed(turn), ...printed(keep)].map((amounts) => ({ amounts, isCard: true }));
  const balanced = starts.flatMap(({ cents }) => {
    const amounts = byBalance(entries, cents) ?? byBalance([...entries].reverse(), cents)?.reverse();
    return amounts ? [amounts] : [];
  });
  const all = [...told, ...printed(keep), ...balanced];
  return all.filter((amounts, at) => (at < told.length && sure === 'account') || isLikely(entries, amounts, sure)).map((amounts) => ({ amounts, isCard: false }));
}

/** The signs of a paper that has no balances to choose by. In doubt there is no answer, as with every other file. */
export function likelySigns(entries: readonly Paid[], kind: AccountKind | undefined): Array<Cents | undefined> | FileProblem {
  if (entries.every((entry) => toldWay(entry) ?? entry.way) || (kind === 'card' && entries.some(({ way }) => way))) {
    const amounts = byTitle(entries, turn);
    // a title can belong to something else, and then the words of the lines say the opposite
    if (saidBy(entries, amounts) !== 'plus is out') return amounts;
  }
  const lines = entries.map((entry) => {
    const told = toldWay(entry);
    const { description, amount: { cents }, balance } = entry;
    return { cents: told ? go(told, cents) : cents, settled: told !== undefined, type: '', description, ...(balance ? { balance: balance.cents } : {}) };
  });
  const isMixed = entries.some(({ amount }) => amount.cents < 0);
  return signsOf(lines, kind === 'card' ? 'plus is out' : kind && isMixed ? 'minus is out' : undefined, kind);
}
