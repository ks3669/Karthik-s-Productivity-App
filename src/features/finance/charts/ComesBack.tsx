import { useMemo } from 'react';
import { everySeries, whatComesBack } from '../../../domain/finance/find';
import type { Day, FixedCost, SeriesMark, Transaction } from '../../../domain/finance/types';
import { SeriesReminder } from '../links';
import type { Only } from '../shown';
import { count, dayWords, dollars } from '../words';

interface ComesBackProps {
  rows: readonly Transaction[];
  /** What the person decided about them, for example that a reminder was made. */
  marks: readonly SeriesMark[];
  /** The last month of the time that is shown. */
  month: string;
  today: Day;
  /** Shows the lines of one of them. */
  onLead: (only: Only) => void;
}

const whenWords = ({ taken, varies, day }: FixedCost) =>
  taken ? `taken ${dayWords(day)}` : `expected ${dayWords(day)}${varies ? ', about' : ''}`;

/** What comes back in one month, taken already or still expected, and all of it together. Counted only when it is opened. */
export function ComesBack({ rows, marks, month, today, onLead }: ComesBackProps) {
  // Also the charges that are over by now: in an earlier month they still came.
  const series = useMemo(() => everySeries(rows, today), [rows, today]);
  const { costs, total } = useMemo(() => whatComesBack(series, rows, month), [series, rows, month]);
  const open = costs.filter(({ taken }) => !taken);
  const lead = ({ key, name }: FixedCost) => {
    const ids = series.find((one) => one.key === key)?.rowIds;
    if (ids) onLead({ by: 'rows', ids, name });
  };

  if (!costs.length) return <p className="finance-quiet">Nothing that comes back was found in this month.</p>;
  return (
    <>
      <ul className="finance-costs">
        {costs.map((cost) => (
          <li key={cost.key}>
            <button type="button" className="finance-cost" data-open={!cost.taken} onClick={() => lead(cost)}>
              <span>
                <span className="finance-name">{cost.name}</span>{' '}
                <span className="finance-when">{whenWords(cost)}</span>
              </span>{' '}
              <span className="finance-number">{dollars(cost.amount)}</span>
            </button>
            <SeriesReminder seriesKey={cost.key} name={cost.name} marks={marks} />
          </li>
        ))}
      </ul>
      <p className="finance-left">
        <span>{count(costs.length, 'charge')}{open.length > 0 && `, ${open.length} still expected`}</span>
        <span className="finance-number">{dollars(total)}</span>
      </p>
    </>
  );
}
