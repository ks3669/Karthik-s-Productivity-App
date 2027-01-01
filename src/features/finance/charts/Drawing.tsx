import type { ReactNode } from 'react';
import type { Cents } from '../../../domain/finance/types';
import { Reading } from './card/Reading';
import { roundTop, Scale } from './Scale';
import './drawing.css';

/** The upper and the lower end of a drawing. `low` is zero, or below it when an amount is. */
export interface Ends {
  top: Cents;
  low: Cents;
}

/** Round amounts around all of these. Zero is always in between, or a small difference would look like a big one. */
export function endsOf(amounts: readonly Cents[]): Ends {
  let [least, most] = [0, 0];
  for (const amount of amounts) {
    least = Math.min(least, amount);
    most = Math.max(most, amount);
  }
  return { top: most > 0 || !least ? roundTop(most) : 0, low: least < 0 ? -roundTop(-least) : 0 };
}

/** How far below the upper end an amount stands, in percent of the drawing. */
export const placeOf = (amount: Cents, { top, low }: Ends): number => ((top - amount) / (top - low)) * 100;

/** Words below a drawing. `at` goes from 0 at its left end to 1 at its right end. */
export interface AxisName {
  at: number;
  words: string;
  /** True when the words stand in the middle below their place, and do not begin there. */
  isMiddle?: boolean;
}

/** The level lines, the drawing on top of them, and the words below it. The chart says all of it in words, too. */
export function Drawing({ ends, names, children }: { ends: Ends; names: AxisName[]; children: ReactNode }) {
  return (
    <div className="finance-drawing">
      <div className="finance-drawing-plot">
        <Scale {...ends} />
        <div>{children}</div>
      </div>
      <div className="finance-drawing-names" data-many={names.length > 6} aria-hidden="true">
        {names.map(({ at, words, isMiddle }) => (
          <span key={at} data-middle={isMiddle} style={{ left: `${at * 100}%` }}>{words}</span>
        ))}
      </div>
    </div>
  );
}

interface SteadyReadingProps {
  words: ReactNode;
  /** The longest that the words and the buttons can become in this chart. */
  longest: { words: ReactNode; button: string; isSplit: boolean };
  /** On a phone the first words have a line of their own, so the amounts and the buttons are always in the same place. */
  isSplit: boolean;
  children?: ReactNode;
}

/** The reading line. The longest it can become stands unseen in the same place, so the drawing below it never moves. */
export function SteadyReading({ words, longest, isSplit, children }: SteadyReadingProps) {
  return (
    <div className="finance-steady">
      <div data-split={isSplit}><Reading words={words}>{children}</Reading></div>
      <div data-split={longest.isSplit} aria-hidden="true"><Reading words={longest.words}><span className="btn plain is-strong">{longest.button}</span></Reading></div>
    </div>
  );
}
