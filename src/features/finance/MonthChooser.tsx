import { ChevronLeft, ChevronRight } from 'lucide-react';
import { stretchOf } from '../../domain/finance/find';
import type { Period } from '../../domain/finance/types';
import { timeWords } from './words';

interface MonthChooserProps {
  /** Newest first. Months without lines are not in it. */
  months: string[];
  /** The last month of the time that is shown. */
  month: string;
  period: Period;
  onMonth: (month: string) => void;
}

/** The time that everything on the page is about. It ends with the chosen month, and the arrows go month by month. */
export function MonthChooser({ months, month, period, onMonth }: MonthChooserProps) {
  const at = months.indexOf(month);
  const [older, newer] = [months[at + 1], months[at - 1]];
  const wordsOf = (last: string) => timeWords(stretchOf(last, period).months);
  return (
    // Not `disabled` at the ends: the arrow that was just pressed would lose the keyboard.
    <div className="finance-month" role="group" aria-label="Month">
      <button
        type="button"
        className="icon-btn"
        aria-label={older ? `Back to ${wordsOf(older)}` : 'No earlier month'}
        aria-disabled={!older}
        onClick={() => older && onMonth(older)}
      >
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      <select aria-label="Month" value={month} onChange={(event) => onMonth(event.target.value)}>
        {months.map((one) => (
          <option key={one} value={one}>{wordsOf(one)}</option>
        ))}
      </select>
      <button
        type="button"
        className="icon-btn"
        aria-label={newer ? `On to ${wordsOf(newer)}` : 'No later month'}
        aria-disabled={!newer}
        onClick={() => newer && onMonth(newer)}
      >
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    </div>
  );
}

const PERIODS: ReadonlyArray<[Period, string]> = [['month', 'Month'], ['3m', '3 months'], ['6m', '6 months'], ['year', 'Year']];

/** How much time the page shows. */
export function PeriodSwitch({ period, onPeriod }: { period: Period; onPeriod: (period: Period) => void }) {
  return (
    <div className="seg" role="group" aria-label="How much time">
      {PERIODS.map(([one, name]) => (
        <button key={one} type="button" aria-pressed={one === period} onClick={() => onPeriod(one)}>
          {name}
        </button>
      ))}
    </div>
  );
}
