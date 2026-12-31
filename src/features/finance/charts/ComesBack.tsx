import type { FixedCost, SeriesMark } from '../../../domain/finance/types';
import { SeriesReminder } from '../links';
import { count, dayWords, dollars } from '../words';

interface ComesBackProps {
  costs: FixedCost[];
  total: number;
  /** What the person decided about them, for example that a reminder was made. */
  marks: readonly SeriesMark[];
  /** Shows the lines of one of them. */
  onLead: (cost: FixedCost) => void;
}

const whenWords = ({ taken, varies, day }: FixedCost) =>
  taken ? `taken ${dayWords(day)}` : `expected ${dayWords(day)}${varies ? ', about' : ''}`;

/** Chart 4: what comes back in this month, taken already or still expected, and all of it together. */
export function ComesBack({ costs, total, marks, onLead }: ComesBackProps) {
  const open = costs.filter(({ taken }) => !taken);
  return (
    <section className="finance-part" aria-labelledby="finance-back">
      <div className="finance-head">
        <h3 id="finance-back">What comes back</h3>
        {open.length > 0 && <span className="finance-count">{open.length} still expected</span>}
      </div>
      {costs.length === 0 ? (
        <p className="finance-quiet">Nothing that comes back was found in this month.</p>
      ) : (
        <>
          <ul className="finance-costs">
            {costs.map((cost) => (
              <li key={cost.key}>
                <button type="button" className="finance-cost" data-open={!cost.taken} onClick={() => onLead(cost)}>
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
            <span>{count(costs.length, 'charge')}</span>
            <span className="finance-number">{dollars(total)}</span>
          </p>
        </>
      )}
    </section>
  );
}
