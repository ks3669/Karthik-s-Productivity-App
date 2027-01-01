import type { Day, Stretch, StretchSum } from '../../../domain/finance/types';
import type { Only } from '../shown';
import { dollars, monthName, timeWords, wholeDollars } from '../words';
import { textWidth } from './card/textWidth';
import { useWidth } from './card/useWidth';

interface ThisMonthSumProps {
  sum: StretchSum;
  stretch: Stretch;
  today: Day;
  onLead: (only: Only) => void;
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

/** The space between two of the numbers, in pixels. */
const APART = 14;

/** What came in, what went out and what is left. The first two lead to their lines. */
export function ThisMonthSum({ sum, stretch, today, onLead }: ThisMonthSumProps) {
  const [place, width] = useWidth();
  // A whole year on a small phone: where the cents have no room, none of the three has them. The lines have them all.
  const needed = [sum.in, sum.out, sum.left].reduce((all, one) => all + textWidth(dollars(one), 'xl') + APART, 0);
  const words = needed > width ? wholeDollars : dollars;
  return (
    <section ref={place} className="finance-sum" aria-label={timeWords(stretch.months)}>
      <div>
        <button type="button" onClick={() => onLead({ by: 'in' })}>
          <span>In</span>{' '}
          <span className="finance-number" data-in="true">{words(sum.in)}</span>
        </button>
        <button type="button" onClick={() => onLead({ by: 'out' })}>
          <span>Out</span>{' '}
          <span className="finance-number">{words(sum.out)}</span>
        </button>
        <p>
          <span>Left</span>{' '}
          <span className="finance-number">{words(sum.left)}</span>
        </p>
      </div>
      <p className="finance-quiet">{sentence(sum, stretch, today)}</p>
    </section>
  );
}
