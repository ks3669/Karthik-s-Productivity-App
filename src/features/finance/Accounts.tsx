import { countedAs, keyOf, type AccountSum, type OneAccount } from '../../domain/finance/find';
import type { Account, Cents, Stretch, Transaction } from '../../domain/finance/types';
import { useNarrow } from '../../core/ui/useNarrow';
import { accountWords } from './accountNames';
import { dollars, inTime } from './words';
import './accounts.css';

interface AccountsRowProps {
  accounts: readonly Account[];
  /** The one that the page is about, or nothing for all of them. */
  only: OneAccount;
  onOnly: (only: OneAccount) => void;
}

/** Which account the whole page is about. With a single one there is nothing to choose. */
export function AccountsRow({ accounts, only, onOnly }: AccountsRowProps) {
  const isNarrow = useNarrow();
  if (accounts.length < 2) return null;
  return (
    <div className="finance-which" role="group" aria-label="Account">
      <button type="button" className="chip" aria-label="All accounts" aria-pressed={!only} onClick={() => onOnly(undefined)}>
        {isNarrow ? 'All' : 'All accounts'}
      </button>
      {accounts.map((one) => (
        <button key={one.id} type="button" className="chip" aria-pressed={one.id === only} onClick={() => onOnly(one.id)}>
          <span>{accountWords(one)}</span>
        </button>
      ))}
    </div>
  );
}

/** What a statement shows but the sums leave out, or take off. */
export type Beside = Pick<AccountSum, 'back' | 'paid' | 'toCards' | 'toOwn'>;

/** The same for several accounts together. */
export function besideOf(sums: readonly AccountSum[]): Beside {
  const all = { back: 0, paid: 0, toCards: 0, toOwn: 0 };
  for (const { back, paid, toCards, toOwn } of sums) {
    all.back += back;
    all.paid += paid;
    all.toCards += toCards;
    all.toOwn += toOwn;
  }
  return all;
}

/** One quiet sentence, so that the numbers can be compared with the paper of the bank. `cards` is how many of them are here. */
export function besideSentence({ back, toCards, toOwn }: Beside, isCard: boolean, cards: number): string {
  if (isCard) return back ? `${dollars(back)} came back from shops and is taken off.` : '';
  const moved = [toCards && `${dollars(toCards)} to your credit card${cards > 1 ? 's' : ''}`, toOwn && `${dollars(toOwn)} to your other account`].filter(Boolean);
  return moved.length ? `Not counted: ${moved.join(' and ')}.` : '';
}

const Sum = ({ words, amount, isIn }: { words: string; amount: Cents; isIn?: boolean }) => (
  <div>
    <dt>{words}</dt>
    <dd className="finance-number" data-in={isIn}>{dollars(amount)}</dd>
  </div>
);

const Sums = ({ account, in: into, out, paid }: AccountSum) => (
  <dl>
    {account.kind === 'card' ? (
      <>
        <Sum words="Paid to the card" amount={paid} />
        <Sum words="Spent" amount={out} />
      </>
    ) : (
      <>
        <Sum words="Credit (money in)" amount={into} isIn />
        <Sum words="Debit (money out)" amount={out} />
      </>
    )}
  </dl>
);

interface ByAccountProps {
  accounts: readonly Account[];
  /** Only those that have a line in this time. */
  sums: readonly AccountSum[];
  stretch: Pick<Stretch, 'months'>;
  onOnly: (only: OneAccount) => void;
}

/** What came in and went out on each account. One without a line says so: then its statement for this time may be missing. */
export function ByAccount({ accounts, sums, stretch, onOnly }: ByAccountProps) {
  const cards = accounts.filter(({ kind }) => kind === 'card').length;
  return (
    <section className="finance-part" aria-labelledby="finance-by-account">
      <div className="finance-head"><h2 id="finance-by-account">By account</h2></div>
      <div className="finance-by" role="list">
        {accounts.map((account) => {
          const sum = sums.find((one) => one.account.id === account.id);
          const words = sum ? besideSentence(sum, account.kind === 'card', cards) : `No lines ${inTime(stretch.months)}.`;
          return (
            <div key={account.id} role="listitem">
              <button type="button" className="finance-by-name" onClick={() => onOnly(account.id)}>{accountWords(account)}</button>
              {sum && <Sums {...sum} />}
              {words && <p className="finance-quiet">{words}</p>}
            </div>
          );
        })}
      </div>
    </section>
  );
}

/* What follows is from the draft. It goes as soon as `ThisMonthSum` takes its numbers from `byAccount`. */
export const isOnlyCards = (accounts: readonly Account[]): boolean => accounts.length > 0 && accounts.every(({ kind }) => kind === 'card');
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
export const besideWords = ({ kind }: Account, { toCard, toOwn, cameBack }: ReturnType<typeof besides>): string =>
  besideSentence({ back: cameBack, paid: 0, toCards: toCard, toOwn }, kind === 'card', 1);
