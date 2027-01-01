import type { ThisMonth } from '../../../domain/finance/types';
import type { Only } from '../shown';
import { dollars, monthWords } from '../words';
import { Bar } from './Bar';

/** Chart 1: what came in, what went out and what is left, written like a sum on paper. */
export function ThisMonthSum({ sum, onLead }: { sum: ThisMonth; onLead: (only: Only) => void }) {
  const most = Math.max(sum.in, sum.out, 1);
  return (
    <section className="finance-sum" aria-label={monthWords(sum.month)}>
      <button type="button" className="finance-bar-row" onClick={() => onLead({ by: 'in' })}>
        <span>In</span>
        <Bar part={sum.in / most} />{' '}
        <span className="finance-number">{dollars(sum.in)}</span>
      </button>
      <button type="button" className="finance-bar-row" onClick={() => onLead({ by: 'out' })}>
        <span>Out</span>
        <Bar part={sum.out / most} tone="out" />{' '}
        <span className="finance-number">{dollars(sum.out)}</span>
      </button>
      <p className="finance-left">
        <span>Left</span>{' '}
        <span className="finance-number">{dollars(sum.left)}</span>
      </p>
    </section>
  );
}
