import type { Cents } from '../../../domain/finance/types';
import { wholeDollars } from '../words';
import { GAP, type Box } from './boxes';
import { lettersAreBigger, textWidth } from './card/textWidth';

/** One box before it has a place. */
export interface Named {
  label: string;
  amount: Cents;
}
/** The least width and height with which a name has room. */
export interface Room {
  w: number;
  h: number;
}

/** Ways to break a name into lines, from one line to one line for every word: how wide, and how many lines. */
function waysToBreak(label: string): Array<{ wide: number; lines: number }> {
  const words = label.split(' ');
  const widths = words.flatMap((_, from) => words.slice(from).map((__, at) => textWidth(words.slice(from, from + at + 1).join(' '), '2xs')));
  const linesAt = (wide: number) => {
    let [lines, line] = [1, ''];
    for (const word of words) {
      const longer = line ? `${line} ${word}` : word;
      if (textWidth(longer, '2xs') <= wide) line = longer;
      else if (line) [lines, line] = [lines + 1, word];
    }
    return lines;
  };
  const longest = Math.max(...words.map((word) => textWidth(word, '2xs')));
  return widths.filter((wide) => wide >= longest).map((wide) => ({ wide, lines: linesAt(wide) }));
}

/** The room that a name and its amount need in small letters, one for every way to break the name. */
export function roomsFor({ label, amount }: Named): Room[] {
  const below = textWidth(wholeDollars(amount), '2xs');
  return waysToBreak(label).map(({ wide, lines }) => ({ w: Math.max(wide, below) + 11, h: (4 + 16 * (lines + 1)) * lettersAreBigger() }));
}

export const hasRoom = (rooms: readonly Room[], { w, h }: Box) => rooms.some((room) => w - GAP >= room.w && h - GAP >= room.h);

/** What stands in a box: its name and its amount, both in small letters, only its name in small letters, or nothing. */
export type Words = 'both' | 'small' | 'name' | 'none';

/**
 * What stands in each box. A box with less money never has larger letters than one with more, so once one of them has
 * only room for small letters, all that are smaller have small ones, too.
 */
export function wordsIn(all: readonly Named[], boxes: readonly Box[]): Words[] {
  const more = lettersAreBigger();
  const words = all.map((): Words => 'none');
  let isSmall = false;
  for (const at of all.map((_, index) => index).sort((a, b) => all[b]!.amount - all[a]!.amount)) {
    const [one, box] = [all[at]!, boxes[at]!];
    const [wide, high] = [box.w - GAP, box.h - GAP];
    isSmall ||= high < 48 * more || wide < Math.max(textWidth(one.label, 'ui'), textWidth(wholeDollars(one.amount), 'xs')) + 20;
    if (!isSmall) words[at] = 'both';
    else if (hasRoom(roomsFor(one), box)) words[at] = 'small';
    else if (high >= 22 * more && wide >= textWidth(one.label, '2xs') + 11) words[at] = 'name';
  }
  return words;
}
