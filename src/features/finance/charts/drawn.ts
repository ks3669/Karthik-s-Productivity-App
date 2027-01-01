import type { CSSProperties, KeyboardEvent, Ref } from 'react';
import type { Category, Part, PartInside } from '../../../domain/finance/types';
import { inkOf, type Ink } from '../colours';

/** One piece of 'Where it went': a category, or a company inside one. */
export type One = Part | PartInside;

/** What the boxes and the ring have in common. They draw the same pieces, and somebody uses them the same way. */
export interface DrawnProps {
  ref: Ref<HTMLDivElement>;
  all: readonly One[];
  chosen: One;
  /** The category whose companies these are. Without one they are the categories. */
  split?: Part;
  /** What the drawing is, for a screen reader. */
  name: string;
  /** All that the reading line would say about one of them, for a screen reader. */
  wordsOf: (one: One) => string;
  onPress: (label: string) => void;
  onPoint: (label: string | null) => void;
  onEnter: () => void;
  onEscape?: () => void;
}

/** How strong the colour of each company is inside one category, in percent. The biggest one has all of it. */
const INSIDE = [100, 84, 70, 58, 48, 40, 33, 28];
/** In the look without colours: how much ink each piece has, the biggest one first, in percent. */
const INK = [19, 15, 12.5, 10.5, 9, 8, 7, 6];
/** In the dark a faint piece is harder to tell from the card, so there even the palest one has more. */
const INK_DARK = [23, 20, 18, 16.5, 15, 14, 13, 12];
/** The ring is thin and lies between two lines of paper, so it has twice as much. */
const INK_RING = [44, 36, 31, 27, 23, 20, 18, 16];

const at = (steps: readonly number[], place: number) => steps[Math.min(place, steps.length - 1)] ?? 0;

/** The colour of the piece at this place. All companies inside one category have the colour of that one. */
export function colourOf(one: One, place: number, split?: Part): Ink & { style: CSSProperties } {
  const own: Category | undefined = 'category' in one ? one.category : undefined;
  const style = {
    '--strength': `${at(INK, place)}%`,
    '--strength-dark': `${at(INK_DARK, place)}%`,
    '--strength-ring': `${at(INK_RING, place)}%`,
    ...(split ? { '--of-hue': `${at(INSIDE, place)}%` } : {})
  };
  return { ...inkOf(split ? split.category : own), style: style as CSSProperties };
}

/** The keys: some go to another piece, Enter shows the lines of the chosen one, and Escape goes back. */
export function keysOf({ all, chosen, onPress, onEnter, onEscape }: DrawnProps, goTo: (from: number, key: string) => number) {
  return (event: KeyboardEvent) => {
    const next = all[goTo(all.indexOf(chosen), event.key)];
    if (event.key === 'Enter') onEnter();
    else if (event.key === 'Escape' && onEscape) onEscape();
    else if (next && next !== chosen) onPress(next.label);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };
}

/** What every piece has, be it a box or a slice. Only the chosen one is on the way of the Tab key. */
export const pieceOf = (one: One, { chosen, wordsOf, onPress, onPoint }: DrawnProps) => ({
  tabIndex: one === chosen ? 0 : -1,
  'aria-pressed': one === chosen,
  'aria-label': wordsOf(one),
  onClick: () => onPress(one.label),
  onPointerMove: ({ pointerType }: { pointerType: string }) => {
    if (pointerType === 'mouse') onPoint(one.label);
  },
  onPointerLeave: () => onPoint(null)
});
