import type { ReactNode } from 'react';
import { dollars, shareWords } from '../../words';

export interface BesideRow {
  key: string;
  name: string;
  /** The dot with its colour, where the drawing has one. */
  dot?: ReactNode;
  amount: number;
  /** From 0 to 1. Left out where a share says nothing. */
  share?: number;
}

interface BesideProps {
  rows: readonly BesideRow[];
  /** The key of the row that is chosen in the drawing. */
  chosen?: string;
  /** What the rows are, where the chart does not say it itself: 'The five biggest days'. */
  heading?: string;
  /** Chooses the same part as a press on the drawing, and moves the keyboard there. */
  onPress: (key: string) => void;
  /** The mouse moves on a row, or has left it. A row that comes up under a resting mouse does not count. */
  onPoint?: (key: string | null) => void;
}

/**
 * The numbers beside a drawing, where there is room for them. It is a second way to point at the same parts with the
 * mouse. The drawing itself says all of it to a screen reader and takes the keyboard, so these rows do neither.
 */
export function Beside({ rows, chosen, heading, onPress, onPoint }: BesideProps) {
  return (
    <div className="finance-beside" aria-hidden="true">
      {heading && <p>{heading}</p>}
      <ul>
        {rows.map(({ key, name, dot, amount, share }) => (
          <li key={key}>
            <button
              type="button"
              tabIndex={-1}
              data-on={key === chosen || undefined}
              onClick={() => onPress(key)}
              onPointerMove={() => onPoint?.(key)}
              onPointerLeave={() => onPoint?.(null)}
            >
              <span>{dot}{name}</span>
              <span className="finance-number">{dollars(amount)}</span>
              {share !== undefined && <span className="finance-number">{shareWords(share)}</span>}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
