import { ChevronLeft, ChevronRight } from 'lucide-react';
import { monthWords } from './words';

interface MonthChooserProps {
  /** Newest first. Months without lines are not in it. */
  months: string[];
  month: string;
  onMonth: (month: string) => void;
}

/** The month that everything on the page is about. */
export function MonthChooser({ months, month, onMonth }: MonthChooserProps) {
  const at = months.indexOf(month);
  const [older, newer] = [months[at + 1], months[at - 1]];
  return (
    // Not `disabled` at the ends: the arrow that was just pressed would lose the keyboard.
    <div className="finance-month" role="group" aria-label="Month">
      <button
        type="button"
        className="icon-btn"
        aria-label={older ? `Back to ${monthWords(older)}` : 'No earlier month'}
        aria-disabled={!older}
        onClick={() => older && onMonth(older)}
      >
        <ChevronLeft size={18} aria-hidden="true" />
      </button>
      <select aria-label="Month" value={month} onChange={(event) => onMonth(event.target.value)}>
        {months.map((one) => (
          <option key={one} value={one}>{monthWords(one)}</option>
        ))}
      </select>
      <button
        type="button"
        className="icon-btn"
        aria-label={newer ? `On to ${monthWords(newer)}` : 'No later month'}
        aria-disabled={!newer}
        onClick={() => newer && onMonth(newer)}
      >
        <ChevronRight size={18} aria-hidden="true" />
      </button>
    </div>
  );
}
