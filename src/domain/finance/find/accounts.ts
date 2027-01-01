import type { Account, Cents, FinanceData, Stretch, Transaction } from '../types';
import { sumOf } from './sums';

/** What the page looks at: one account, by its id, or all of them when it is missing. */
export type OneAccount = Account['id'] | undefined;

type Data = Pick<FinanceData, 'rows' | 'accounts'>;

/** The lines as they count for this look. It knows all accounts, so a payment and its other half find each other. */
export function linesFor({ rows }: Data, only?: OneAccount): Transaction[] {
  return only === undefined ? rows : rows.filter(({ accountId }) => accountId === only);
}

/** 'card' when every line looked at is from a credit card: then there is spending, but no income to compare it with. */
export function lookOf({ rows, accounts }: Data, only?: OneAccount): 'all' | 'card' {
  const cards = new Set(accounts.filter(({ kind }) => kind === 'card').map(({ id }) => id));
  const here = only === undefined ? rows.map(({ accountId }) => accountId) : [only];
  return here.length > 0 && here.every(account => cards.has(account)) ? 'card' : 'all';
}

/** One account in a stretch of time. All amounts are zero or above. */
export interface AccountSum {
  account: Account;
  /** What came in. A card has none, so it is 0 there. */
  in: Cents;
  /** What went out. What shops paid back is already taken off. */
  out: Cents;
  /** What shops paid back to a card. */
  back: Cents;
  /** What was paid to a card. */
  paid: Cents;
  /** What went to own credit cards whose lines are here. It counts on neither side. */
  toCards: Cents;
  /** What went to other own accounts. It counts on neither side. */
  toOwn: Cents;
}

/** Every account that has a line in the stretch, in the order of the accounts. */
export function byAccount(data: Data, { from, to }: Pick<Stretch, 'from' | 'to'>): AccountSum[] {
  return data.accounts.flatMap(account => {
    const here = linesFor(data, account.id).filter(({ date }) => date >= from && date <= to);
    if (!here.length) return [];
    const { in: into, out } = sumOf(here);
    return [{ account, in: account.kind === 'card' ? 0 : into, out, back: 0, paid: 0, toCards: 0, toOwn: 0 }];
  });
}
