import { useMemo } from 'react';
import { countedAs, keyOf, stretchSum } from '../../domain/finance/find';
import type { Account, AccountKind, Cents, Stretch, Transaction } from '../../domain/finance/types';
import { useNarrow } from '../../core/ui/useNarrow';
import { dollars } from './words';

const KIND: Record<AccountKind, string> = { checking: 'Bank account', savings: 'Savings account', card: 'Credit card', other: '' };

/** 'Bank account ··4821'. Without the last digits its own name has to tell it from the others. */
export const kindWords = ({ kind, name, lastDigits }: Account): string =>
  KIND[kind] && lastDigits ? `${KIND[kind]} ··${lastDigits}` : [name, KIND[kind]].filter(Boolean).join(', ');

/** True when nothing but credit cards is shown, so nobody can say what was earned. */
export const isOnlyCards = (accounts: readonly Account[]): boolean => accounts.length > 0 && accounts.every(({ kind }) => kind === 'card');

interface AccountsRowProps {
  accounts: readonly Account[];
  /** The id of the chosen one, or empty for all. */
  chosen: string;
  onChoose: (id: string) => void;
}

/** Which account the whole page is about. */
export function AccountsRow({ accounts, chosen, onChoose }: AccountsRowProps) {
  const all = useNarrow() ? 'All' : 'All accounts';
  return <div className="finance-which" role="group" aria-label="Account">
    {[{ id: '', words: all }, ...accounts.map((one) => ({ id: one.id, words: kindWords(one) }))].map(({ id, words }) => (
      <button key={id} type="button" className="chip" aria-pressed={id === chosen} onClick={() => onChoose(id)}>{words}</button>
    ))}
  </div>;
}

/** What a statement shows but the sums leave out: money between own accounts, and what shops gave back. */
export function besides(rows: readonly Transaction[], { from, to }: Pick<Stretch, 'from' | 'to'>) {
  const all = { toCard: 0, toOwn: 0, paid: 0, cameBack: 0 };
  for (const row of rows) {
    if (row.date < from || row.date > to) continue;
    const counted = countedAs(row);
    if (counted.as === 'neither') {
      if (row.amount > 0) all.paid += row.amount;
      else if (keyOf(row) === 'BANK CARD PAYMENT') all.toCard -= row.amount;
      else all.toOwn -= row.amount;
    } else if (counted.as === 'out' && row.amount > 0) all.cameBack += row.amount;
  }
  return all;
}

/** One quiet sentence, so that the numbers can be compared with the paper of the bank. */
export function besideWords(account: Account, { toCard, toOwn, cameBack }: ReturnType<typeof besides>): string {
  if (account.kind === 'card') return cameBack ? `${dollars(cameBack)} came back from shops and is taken off.` : '';
  const moved = [toCard && `${dollars(toCard)} to your credit card`, toOwn && `${dollars(toOwn)} to your other account`].filter(Boolean);
  return moved.length ? `Not counted: ${moved.join(' and ')}.` : '';
}

const Sum = ({ words, amount, isIn }: { words: string; amount: Cents; isIn?: boolean }) => (
  <div>
    <dt>{words}</dt>
    <dd className="finance-number" data-in={isIn}>{dollars(amount)}</dd>
  </div>
);

interface ByAccountProps {
  accounts: readonly Account[];
  rows: readonly Transaction[];
  stretch: Stretch;
  onChoose: (id: string) => void;
}

/** What came in and went out on each account. */
export function ByAccount({ accounts, rows, stretch, onChoose }: ByAccountProps) {
  const all = useMemo(() => accounts.map((account) => {
    const own = rows.filter(({ accountId }) => accountId === account.id);
    return { account, sum: stretchSum(own, stretch), beside: besides(own, stretch) };
  }), [accounts, rows, stretch]);
  return (
    <section className="finance-part" aria-labelledby="finance-by-account">
      <div className="finance-head"><h2 id="finance-by-account">By account</h2></div>
      <div className="finance-by" role="list">
        {all.map(({ account, sum, beside }) => (
          <div key={account.id} role="listitem">
            <button type="button" className="finance-by-name" onClick={() => onChoose(account.id)}>{kindWords(account)}</button>
            <dl>
              {account.kind === 'card' ? (
                <>
                  <Sum words="Paid to the card" amount={beside.paid} />
                  <Sum words="Spent" amount={sum.out} />
                </>
              ) : (
                <>
                  <Sum words="Credit (money in)" amount={sum.in} isIn />
                  <Sum words="Debit (money out)" amount={sum.out} />
                </>
              )}
            </dl>
            <p className="finance-quiet">{besideWords(account, beside)}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
