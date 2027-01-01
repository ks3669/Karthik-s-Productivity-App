import type { Cents, Day, Stretch, StretchSum } from '../../../domain/finance/types';
import type { Only } from '../shown';
import { dayAndYear, dollars, monthName, timeWords, wholeDollars } from '../words';
import { useHasRoom } from './card/useHasRoom';

interface ThisMonthSumProps {
  sum: StretchSum;
  stretch: Stretch;
  /** The day of the first line, when lines begin in this time. */
  begin: Day | undefined;
  today: Day;
  onLead: (only: Only) => void;
  /** 'card' when only credit cards are shown. Nothing is earned on them, so there is nothing to compare with. */
  look?: 'all' | 'card';
  /** Only for the look 'card': what was paid to the cards, and how many they are. */
  paid?: Cents;
  cards?: number;
  /** What the numbers leave out, as a whole sentence. */
  leftOut?: string;
  /** Nothing but credit cards was ever imported, so the page says how to see what was earned. */
  isMissingBank?: boolean;
}

/** What the three numbers say together, in one plain sentence. On a card there can be nothing to say. */
export function sentence(sum: StretchSum, { to, before }: Stretch, today: Day, isCard = false): string {
  if (sum.in > 0 && !isCard) {
    if (sum.out > sum.in) return `${dollars(sum.out - sum.in)} more went out than came in.`;
    if (sum.out <= 0) return 'Nothing went out.';
    const ofHundred = Math.round((sum.out / sum.in) * 100);
    return `Of every $100 that came in, ${ofHundred ? `$${ofHundred}` : 'less than $1'} went out.`;
  }
  // Nothing to compare with came in. Then the time before says more, as soon as this time is over.
  if (!sum.before || to >= today) return isCard ? '' : 'Nothing came in.';
  const more = sum.out - sum.before.out;
  const then = before.months.length > 1 ? timeWords(before.months) : monthName(before.months[0] ?? '');
  return more ? `${dollars(Math.abs(more))} ${more > 0 ? 'more' : 'less'} went out than in ${then}.` : `As much went out as in ${then}.`;
}

/** In many months nothing happens on the first days, so the lines can begin so many days late without a word. */
const QUIET = 7 * 86_400_000;

/** A year with three months of statements is not a year, and the numbers would look as if it was. */
export const beginWords = (begin: Day | undefined, { from }: Pick<Stretch, 'from'>): string =>
  begin && Date.parse(begin) - Date.parse(from) > QUIET ? `Your lines begin on ${dayAndYear(begin)}.` : '';

const missingWords = (cards: number): string =>
  `Only your credit ${cards > 1 ? 'cards are' : 'card is'} here, so you see what you spent. To see what you earned, import a statement from your bank account.`;

/** One number with its name. Some lead to their lines. */
function Sum({ name, words, isIn, onPress }: { name: string; words: string; isIn?: boolean; onPress?: () => void }) {
  const inside = <><span>{name}</span>{' '}<span className="finance-number" data-in={isIn}>{words}</span></>;
  return onPress ? <button type="button" onClick={onPress}>{inside}</button> : <p>{inside}</p>;
}

/** What came in, what went out and what is left. With only credit cards: what was spent, and what was paid to them. */
export function ThisMonthSum({ sum, stretch, begin, today, onLead, look = 'all', paid = 0, cards = 1, leftOut, isMissingBank }: ThisMonthSumProps) {
  const isCard = look === 'card';
  const amounts = isCard ? [sum.out, paid] : [sum.in, sum.out, sum.left];
  // A whole year on a small phone: where the cents have no room, none of the three has them. The lines have them all.
  const withCents = amounts.map(dollars);
  const [room, hasRoom] = useHasRoom(withCents.join(' '));
  const words = hasRoom ? dollars : wholeDollars;
  const toOut = () => onLead({ by: 'out' });
  return (
    <section className="finance-sum" aria-label={timeWords(stretch.months)}>
      {isCard ? (
        <div data-look="card">
          <Sum name="Spent" words={words(sum.out)} onPress={toOut} />
          <Sum name={cards > 1 ? 'Paid to the cards' : 'Paid to the card'} words={words(paid)} />
        </div>
      ) : (
        <div>
          <Sum name="In" words={words(sum.in)} isIn onPress={() => onLead({ by: 'in' })} />
          <Sum name="Out" words={words(sum.out)} onPress={toOut} />
          <Sum name="Left" words={words(sum.left)} />
        </div>
      )}
      {/* Only to measure. The words stand in an attribute, so nobody finds or hears them twice. */}
      <div ref={room} className="finance-sum-room" aria-hidden="true">
        <div>{withCents.map((one, at) => <b key={at} data-words={one} />)}</div>
      </div>
      <p className="finance-quiet">{[sentence(sum, stretch, today, isCard), beginWords(begin, stretch), leftOut].filter(Boolean).join(' ')}</p>
      {isMissingBank && <p className="finance-quiet finance-missing">{missingWords(cards)}</p>}
    </section>
  );
}
