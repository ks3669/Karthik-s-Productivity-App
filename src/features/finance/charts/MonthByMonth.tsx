import type { MonthSum } from '../../../domain/finance/types';
import { dollars, monthShort, monthWords, yearOf } from '../words';
import { roundTop, Scale } from './Scale';

interface MonthByMonthProps {
  sums: MonthSum[];
  month: string;
  /** Opens another month. */
  onMonth: (month: string) => void;
}

const wordsOf = (sum: MonthSum) => `${monthWords(sum.month)}: ${dollars(sum.in)} in, ${dollars(sum.out)} out`;

/** How tall a column is, in percent. The smallest amount can still be seen, or its month would look empty. */
const heightOf = (amount: number, top: number) => (amount > 0 ? Math.max((amount / top) * 100, 1.5) : 0);

/** Chart 3: two columns for each month, what came in and what went out. Pressing one opens that month. */
export function MonthByMonth({ sums: all, month, onMonth }: MonthByMonthProps) {
  // Months before the first statement would only be an empty room.
  const sums = all.slice(Math.max(0, all.findIndex((sum) => sum.in > 0 || sum.out > 0)));
  const top = roundTop(Math.max(...sums.map((sum) => Math.max(sum.in, sum.out)), 0));
  return (
    <section className="finance-part" aria-labelledby="finance-months">
      <div className="finance-head">
        <h3 id="finance-months">Month by month</h3>
        <span className="finance-key">In</span>
        <span className="finance-key" data-tone="out">Out</span>
      </div>
      <div className="finance-plot">
        <Scale top={top} />
        <ul className="finance-months">
          {sums.map((sum, at) => {
            const isEmpty = !sum.in && !sum.out;
            return (
              <li key={sum.month}>
                <button
                  type="button"
                  aria-label={wordsOf(sum)}
                  aria-current={sum.month === month ? 'true' : undefined}
                  data-tooltip={wordsOf(sum)}
                  disabled={isEmpty}
                  onClick={() => onMonth(sum.month)}
                >
                  <svg aria-hidden="true">
                    {[sum.in, sum.out].map((amount, side) => (
                      <rect
                        key={side}
                        data-tone={side ? 'out' : 'area'}
                        x={side ? '53%' : '19%'}
                        width="28%"
                        y={`${100 - heightOf(amount, top)}%`}
                        height={`${heightOf(amount, top)}%`}
                        rx="2"
                      />
                    ))}
                  </svg>
                  <span>{monthShort(sum.month)}</span>
                  {/* The year only where it begins, or the row would be full of numbers. */}
                  {(at === 0 || sum.month.endsWith('-01')) && <small>{yearOf(sum.month)}</small>}
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </section>
  );
}
