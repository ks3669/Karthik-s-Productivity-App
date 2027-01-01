import type { Cents } from '../../../domain/finance/types';
import { levelWords } from '../words';

/** The end of a scale: the next round number, so that the lines behind a chart stand at $500, $1,000 and the like. */
export function roundTop(most: Cents): Cents {
  if (most <= 0) return 10_000;
  const step = 10 ** Math.floor(Math.log10(most));
  return step * ([1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10].find((times) => times * step >= most) ?? 10);
}

/** The round amounts that get a line: always zero, and two to five others. `low` is below zero when the chart goes there. */
export function levelsOf(top: Cents, low: Cents = 0): Cents[] {
  const far = top - low;
  const power = 10 ** Math.floor(Math.log10(far));
  const step = power * ([5, 2.5, 2, 1, 0.5, 0.25, 0.2].find((times) => far / (times * power) >= 2) ?? 0.2);
  const levels: Cents[] = [];
  for (let at = Math.ceil(low / step); at * step <= top; at += 1) levels.push(at * step);
  return levels;
}

/**
 * The thin level lines behind a chart, with their amounts in front of them. They go from `low` at the lower edge of the
 * plot to `top` at its upper one. Every number is also in the words of the chart itself.
 */
export function Scale({ top, low = 0 }: { top: Cents; low?: Cents }) {
  return (
    <div className="finance-scale" aria-hidden="true">
      {levelsOf(top, low).map((amount) => (
        <span key={amount} data-base={amount === 0 || undefined} style={{ bottom: `${((amount - low) / (top - low)) * 100}%` }}>
          {/* At the lower edge everybody takes the line for zero. In the middle it has to say so. */}
          {amount ? levelWords(amount) : low < 0 && '$0'}
        </span>
      ))}
    </div>
  );
}
