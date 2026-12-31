import type { Cents } from '../../../domain/finance/types';
import { roughly } from '../words';

/** The end of a scale: the next round number, so that the lines behind a chart stand at $500, $1,000 and the like. */
export function roundTop(most: Cents): Cents {
  if (most <= 0) return 10_000;
  const step = 10 ** Math.floor(Math.log10(most));
  return step * ([1, 2, 4, 6, 8, 10].find((times) => times * step >= most) ?? 10);
}

/** The thin lines behind a chart, with their amounts. Every number is also in the words of the chart itself. */
export function Scale({ top }: { top: Cents }) {
  return (
    <div className="finance-scale" aria-hidden="true">
      {[top, top / 2, 0].map((amount) => (
        <span key={amount}>{roughly(amount, top)}</span>
      ))}
    </div>
  );
}
