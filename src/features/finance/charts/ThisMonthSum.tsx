import type { Day, Stretch, StretchSum } from '../../../domain/finance/types';
import type { Only } from '../shown';
import { dollars, monthName, timeWords } from '../words';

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

/** What came in, what went out and what is left. The first two lead to their lines. */
export function ThisMonthSum({ sum, stretch, today, onLead }: ThisMonthSumProps) {
  return (
    <section className="finance-sum" aria-label={timeWords(stretch.months)}>
      <div>
        <button type="button" onClick={() => onLead({ by: 'in' })}>
          <span>In</span>{' '}
          <span className="finance-number" data-in="true">{dollars(sum.in)}</span>
        </button>
        <button type="button" onClick={() => onLead({ by: 'out' })}>
          <span>Out</span>{' '}
          <span className="finance-number">{dollars(sum.out)}</span>
        </button>
        <p>
          <span>Left</span>{' '}
          <span className="finance-number">{dollars(sum.left)}</span>
        </p>
      </div>
      <p className="finance-quiet">{sentence(sum, stretch, today)}</p>
    </section>
  );
}
