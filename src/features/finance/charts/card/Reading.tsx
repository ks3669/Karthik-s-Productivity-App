import type { ReactNode } from 'react';

interface ReadingProps {
  /** Short pieces, each in its own `span`. */
  words: ReactNode;
  /** The buttons that lead on from here. */
  children?: ReactNode;
}

/**
 * The line above every chart that says what the finger, the mouse or the keyboard points at. On a phone its words always
 * have two lines and the buttons one, so nothing below them moves while a finger goes along.
 */
export function Reading({ words, children }: ReadingProps) {
  return (
    <div className="finance-reading">
      <p>{words}</p>
      <div>{children}</div>
    </div>
  );
}
