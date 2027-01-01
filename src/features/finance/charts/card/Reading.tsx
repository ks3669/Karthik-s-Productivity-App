import type { ReactNode } from 'react';
import type { Cents } from '../../../../domain/finance/types';
import { dollars } from '../../words';

interface ReadingProps {
  /** Short pieces, each in its own `span`. */
  words: ReactNode;
  /** The words that need the most lines, where that can be more than two on a phone. Their room is always kept. */
  longest?: ReactNode;
  /** The buttons that lead on from here. */
  children?: ReactNode;
  /** There is a list beside the drawing (`Beside`), and the buttons stand above it. */
  hasList?: boolean;
}

/**
 * The line above every chart that says what the finger, the mouse or the keyboard points at. The buttons have a place of
 * their own, so they stay where they are whatever the words say. On a phone the words always have two lines and the
 * buttons one, so nothing below them moves while a finger goes along.
 */
export function Reading({ words, longest, children, hasList }: ReadingProps) {
  return (
    <div className="finance-reading" data-list={hasList || undefined}>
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
