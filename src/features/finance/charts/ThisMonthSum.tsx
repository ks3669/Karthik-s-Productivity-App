import type { Account, Day, Stretch, StretchSum, Transaction } from '../../../domain/finance/types';
import { besides, besideWords, isOnlyCards } from '../Accounts';
import type { Only } from '../shown';
import { dayAndYear, dollars, monthName, timeWords, wholeDollars } from '../words';
import { useHasRoom } from './card/useHasRoom';

interface ThisMonthSumProps {
  sum: StretchSum;
  stretch: Stretch;
  /** The day on which the lines begin, when that is later than the stretch does. */
  begin: Day | undefined;
  today: Day;
  onLead: (only: Only) => void;
  rows?: readonly Transaction[];
  /** Those that the page shows. */
  accounts?: readonly Account[];
  /** No account of a bank was ever taken in. */
  isMissingBank?: boolean;
}

/** What the three numbers say together, in one plain sentence. */
export function sentence(sum: StretchSum, { to, before }: Stretch, today: Day): string {
  if (sum.in > 0) {
    if (sum.out > sum.in) return `${dollars(sum.out - sum.in)} more went out than came in.`;
    if (sum.out <= 0) return 'Nothing went out.';
    const ofHundred = Math.round((sum.out / sum.in) * 100);
    return `Of every $100 that came in, ${ofHundred ? `$${ofHundred}` : 'less than $1'} went out.`;
  }
  // On a card nothing comes in. Then the time before says more, as soon as this time is over.
  if (!sum.before || to >= today) return 'Nothing came in.';
  const more = sum.out - sum.before.out;
  const then = before.months.length > 1 ? timeWords(before.months) : monthName(before.months[0] ?? '');
  return more ? `${dollars(Math.abs(more))} ${more > 0 ? 'more' : 'less'} went out than in ${then}.` : `As much went out as in ${then}.`;
}

/** In many months nothing happens on the first days, so the lines can begin so many days late without a word. */
const QUIET = 7 * 86_400_000;

/** A year with three months of statements is not a year, and the numbers would look as if it was. */
export const beginWords = (begin: Day | undefined, { from }: Pick<Stretch, 'from'>): string =>
  begin && Date.parse(begin) - Date.parse(from) > QUIET ? `Your lines begin on ${dayAndYear(begin)}.` : '';

/** What came in, what went out and what is left. The first two lead to their lines. */
export function ThisMonthSum({ sum, stretch, begin, today, onLead, rows = [], accounts = [], isMissingBank }: ThisMonthSumProps) {
  const isCards = isOnlyCards(accounts);
  const beside = besides(rows, stretch);
  // A whole year on a small phone: where the cents have no room, none of the three has them. The lines have them all.
  const withCents = [sum.in, sum.out, sum.left].map(dollars);
  const [room, hasRoom] = useHasRoom(withCents.join(' '));
  const words = hasRoom ? dollars : wholeDollars;
  return (
    <section className="finance-sum" aria-label={timeWords(stretch.months)}>
      <div>
        {!isCards && <button type="button" onClick={() => onLead({ by: 'in' })}>
          <span>In</span>{' '}
          <span className="finance-number" data-in="true">{words(sum.in)}</span>
        </button>}
        <button type="button" onClick={() => onLead({ by: 'out' })}>
          <span>{isCards ? 'Spent' : 'Out'}</span>{' '}
          <span className="finance-number">{words(sum.out)}</span>
        </button>
        {isCards ? (
          <div>
            <span>Paid to the card</span>{' '}
            <span className="finance-number">{words(beside.paid)}</span>
          </div>
        ) : (
          <p>
            <span>Left</span>{' '}
            <span className="finance-number">{words(sum.left)}</span>
          </p>
        )}
      </div>
      {/* Only to measure. The words stand in an attribute, so nobody finds or hears them twice. */}
      <div ref={room} className="finance-sum-room" aria-hidden="true">
        <div>{withCents.map((one, at) => <b key={at} data-words={one} />)}</div>
      </div>
      <p className="finance-quiet">
        {sentence(sum, stretch, today)} {beginWords(begin, stretch)}
        {accounts.length === 1 && ` ${besideWords(accounts[0]!, beside)}`}
      </p>
      {isMissingBank && (
        <p className="finance-quiet finance-missing">
          Only your credit card is here, so you see what you spent. To see what you earned, import a statement from your bank account.
        </p>
      )}
    </section>
  );
}
