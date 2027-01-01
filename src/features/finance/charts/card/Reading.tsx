import type { ReactNode } from 'react';

interface ReadingProps {
  /** Short pieces, each in its own `span`. */
  words: ReactNode;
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
export function Reading({ words, children, hasList }: ReadingProps) {
  return (
    <div className="finance-reading" data-list={hasList || undefined}>
      <p>{words}</p>
      <div>{children}</div>
    </div>
  );
}
