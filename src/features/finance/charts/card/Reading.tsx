import type { ReactNode } from 'react';
import type { Cents } from '../../../../domain/finance/types';
import { dollars } from '../../words';

interface ReadingProps {
  /** Short pieces, each in its own `span`. */
  words: ReactNode;
  /** The words that need the most room. It is always kept, so the buttons and the drawing stay where they are. */
  longest?: ReactNode;
  /** The buttons that lead on from here. */
  children?: ReactNode;
  /** On a computer the buttons stand right after the words, and not at the end of the line. */
  isNear?: boolean;
}

/**
 * The line above every chart that says what the finger, the mouse or the keyboard points at. The buttons have a place of
 * their own, so they stay where they are whatever the words say. On a phone the words always have two lines and the
 * buttons one, so nothing below them moves while a finger goes along.
 */
export function Reading({ words, longest, children, isNear }: ReadingProps) {
  return (
    <div className="finance-reading" data-near={isNear || undefined}>
      <p>{words}</p>
      {longest && <p aria-hidden="true">{longest}</p>}
      <div>{children}</div>
    </div>
  );
}

/** A name with its amount. A very long name is cut off at its end, and the amount never is. */
export const Named = ({ name, amount }: { name: string; amount: Cents }) => (
  <span className="finance-named"><strong>{name}</strong> {dollars(amount)}</span>
);
