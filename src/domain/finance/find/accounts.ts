import type { Account, Cents, FinanceData, Kind, Stretch, Transaction } from '../types';
import { arrivedOnCard, cardPayments, type CardPayments } from './cardPayments';
import { keyOf } from './merchant';
import { countedAs, knownAs, sumOf, type Counted } from './sums';

/** What the page looks at: one account, by its id, or all of them when it is missing. */
export type OneAccount = Account['id'] | undefined;

type Data = Pick<FinanceData, 'rows' | 'accounts'>;

const isCardOf = ({ accounts }: Data): ((account: string) => boolean) => {
  const cards = new Set(accounts.filter(({ kind }) => kind === 'card').map(({ id }) => id));
  return account => cards.has(account);
};

/** In which category something was last bought at a shop on that card, so that money back from it can be taken off there. */
type Bought = (row: Transaction) => Kind;

function boughtOn(rows: readonly Transaction[], isCard: (account: string) => boolean): Bought {
  const shopOf = (row: Transaction) => `${row.accountId} ${keyOf(row)}`;
  let shops: Map<string, Transaction[]> | undefined;
  const all = () => {
    const found = new Map<string, Transaction[]>();
    for (const row of rows) {
      if (row.amount >= 0 || !isCard(row.accountId)) continue;
      const shop = found.get(shopOf(row));
      if (shop) shop.push(row);
      else found.set(shopOf(row), [row]);
    }
    return found;
  };
  return row => {
    // most people need it for no line at all, so it is only made when somebody asks
    shops ??= all();
    const last = shops.get(shopOf(row))?.filter(({ date }) => date <= row.date).at(-1);
    const counted = last && countedAs(last);
    return counted?.as === 'out' ? counted.category : 'Unclear';
  };
}

/**
 * How money counts that arrived on a credit card. From a shop it comes back, also when no word and no category says so, and
 * then it is taken off where something was bought there. All else pays the card. Nobody earns money on a card.
 */
function arrivedAs(row: Transaction, bought: Bought): Counted {
  const counted = countedAs(row);
  if (row.categoryBy === 'you') return counted;
  if (arrivedOnCard(row, true)) return { as: 'neither' };
  return counted.as === 'out' && counted.category !== 'Unclear' ? counted : { as: 'out', category: bought(row) };
}

const isSame = (a: Counted, b: Counted): boolean => a.as === b.as && (a.as !== 'out' || b.as !== 'out' || a.category === b.category);

/** How one line counts for somebody who sees all accounts. */
function countedHere(row: Transaction, isCard: boolean, { toCards, toOthers, arrived }: CardPayments, bought: Bought): Counted {
  const counted = countedAs(row);
  if (toCards.has(row) || arrived.has(row)) return { as: 'neither' };
  if (toOthers.has(row) && (counted.as !== 'out' || counted.category === 'Unclear')) return { as: 'out', category: 'Credit card' };
  return isCard && row.amount > 0 ? arrivedAs(row, bought) : counted;
}

interface Look { rows: Transaction[]; payments: CardPayments }

function lookAt(data: Data): Look {
  const payments = cardPayments(data);
  const isCard = isCardOf(data);
  const bought = boughtOn(data.rows, isCard);
  let isChanged = false;
  const rows = data.rows.map(row => {
    const [before, now] = [countedAs(row), countedHere(row, isCard(row.accountId), payments, bought)];
    if (isSame(before, now)) return row;
    isChanged = true;
    return knownAs(row, now);
  });
  return { rows: isChanged ? rows : data.rows, payments };
}

const seen = new WeakMap<Transaction[], { accounts: Account[]; look: Look }>();
/** The page asks for the same lines for every account and every chart, so they are looked at once. They go when the lines go. */
function looked(data: Data): Look {
  const before = seen.get(data.rows);
  if (before?.accounts === data.accounts) return before.look;
  const look = lookAt(data);
  seen.set(data.rows, { accounts: data.accounts, look });
  return look;
}

/**
 * The lines as they count for this look. It knows all accounts, so a payment to a credit card and its other half find each
 * other and count on neither side. When the lines of that card are not here, the payment is all that is known of what was
 * spent with it, so it is money out under the name 'Credit card'. Everything that counts lines takes them from here.
 */
export function linesFor(data: Data, only?: OneAccount): Transaction[] {
  const { rows } = looked(data);
  return only === undefined ? rows : rows.filter(({ accountId }) => accountId === only);
}

/** 'card' when every line looked at is from a credit card: then there is spending, but no income to compare it with. */
export function lookOf(data: Data, only?: OneAccount): 'all' | 'card' {
  const isCard = isCardOf(data);
  const here = only === undefined ? data.rows.map(({ accountId }) => accountId) : [only];
  return here.length > 0 && here.every(isCard) ? 'card' : 'all';
}

/** One account in a stretch of time. All amounts are zero or above. */
export interface AccountSum {
  account: Account;
  /** What came in. Nothing comes in on a card, unless shops gave more back in a category than was spent on it. */
  in: Cents;
  /** What went out. What shops gave back is already taken off. */
  out: Cents;
  /** What shops gave back to a card. */
  back: Cents;
  /** What was paid to a card. */
  paid: Cents;
  /** What went to own credit cards whose lines are here. It counts on neither side. */
  toCards: Cents;
  /** What went to other own accounts, and what came from them. It counts on neither side. */
  toOwn: Cents;
  fromOwn: Cents;
}

/** Every account that has a line in the stretch, in the order of the accounts. `in` and `out` are what the page shows for that account alone. */
export function byAccount(data: Data, { from, to }: Pick<Stretch, 'from' | 'to'>): AccountSum[] {
  const { rows, payments: { toCards } } = looked(data);
  const paidIds = new Set([...toCards].map(({ id }) => id));
  return data.accounts.flatMap((account): AccountSum[] => {
    const here = rows.filter(({ accountId, date }) => accountId === account.id && date >= from && date <= to);
    if (!here.length) return [];
    const sum = (some: Transaction[]) => some.reduce((all, { amount }) => all + amount, 0);
    const { in: into, out } = sumOf(here);
    const counted = { account, in: into, out, back: 0, paid: 0, toCards: 0, toOwn: 0, fromOwn: 0 };
    const moved = here.filter(row => countedAs(row).as === 'neither');
    if (account.kind === 'card') {
      const back = here.filter(row => row.amount > 0 && countedAs(row).as === 'out');
      // a payment that the bank gave back later stands here below zero
      return [{ ...counted, back: sum(back), paid: Math.max(0, sum(moved)) }];
    }
    const away = moved.filter(({ amount }) => amount < 0);
    return [{
      ...counted,
      toCards: 0 - sum(away.filter(({ id }) => paidIds.has(id))),
      toOwn: 0 - sum(away.filter(({ id }) => !paidIds.has(id))),
      fromOwn: sum(moved.filter(({ amount }) => amount > 0))
    }];
  });
}
