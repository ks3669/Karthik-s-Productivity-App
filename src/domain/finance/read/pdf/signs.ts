import type { AccountKind, Cents, FileProblem } from '../../types';
import { below } from '../money';
import { signsOf } from '../sign';
import type { Entry } from './entries';
import type { Named } from './facts';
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

/** Every way to understand the signs that this kind of paper can have, the most likely first. The balances choose between them. */
export function readingsOf(entries: readonly Paid[], kind: AccountKind | undefined, starts: readonly Named[]): Reading[] {
  const isTold = entries.every((entry) => toldWay(entry) ?? entry.way);
  const keep = (cents: Cents) => cents;
  return (kind ? [kind === 'card'] : [false, true]).flatMap((isCard) => {
    const balanced = isCard ? [] : starts.flatMap(({ cents }) => {
      const amounts = byBalance(entries, cents) ?? byBalance([...entries].reverse(), cents)?.reverse();
      return amounts ? [amounts] : [];
    });
    // without a kind only what the paper says itself counts: a plus can be a salary or a purchase
    const written = !kind ? [] : isCard ? [turn, keep] : [keep];
    return [
      ...(isTold ? [byTitle(entries, keep)] : []),
      ...written.flatMap((other) => [
        entries.map((entry) => { const told = toldWay(entry); return told ? go(told, entry.amount.cents) : other(entry.amount.cents); }),
        byTitle(entries, other)
      ]),
      ...balanced
    ].map((amounts) => ({ amounts, isCard }));
  });
}

/** The signs of a paper that has no balances to choose by. In doubt there is no answer, as with every other file. */
export function likelySigns(entries: readonly Paid[], kind: AccountKind | undefined): Array<Cents | undefined> | FileProblem {
  if (entries.every((entry) => toldWay(entry) ?? entry.way) || (kind === 'card' && entries.some(({ way }) => way))) {
    return byTitle(entries, turn);
  }
  const lines = entries.map((entry) => {
    const told = toldWay(entry);
    const { description, amount: { cents }, balance } = entry;
    return { cents: told ? go(told, cents) : cents, settled: told !== undefined, type: '', description, ...(balance ? { balance: balance.cents } : {}) };
  });
  const isMixed = entries.some(({ amount }) => amount.cents < 0);
  return signsOf(lines, kind === 'card' ? 'plus is out' : kind && isMixed ? 'minus is out' : undefined, kind);
}
