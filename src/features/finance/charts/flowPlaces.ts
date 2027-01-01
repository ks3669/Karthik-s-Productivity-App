import type { Flow, FlowEnd } from '../../../domain/finance/types';

/**
 * Where everything of the money flow stands. All is counted in points from the top, 16 of them are one line of letters
 * in the size that the person has chosen, so bigger letters get more room as well.
 */

/** One end: its own room, in which its bar stands in the middle, and its part of the bar that holds all money. */
export interface EndPlace {
  end: FlowEnd;
  /** The room that reacts to a press. Rooms of one side never lie over each other. */
  top: number;
  room: number;
  /** The bar at the edge, as thick as the amount. */
  from: number;
  to: number;
  /** The same money in the middle, where no air is between the parts. */
  midFrom: number;
  midTo: number;
}

export interface FlowPlaces {
  height: number;
  middle: { from: number; to: number };
  sources: EndPlace[];
  uses: EndPlace[];
}

/** A band thinner than the letters would run through its words like a line that crosses them out. */
const THIN = 12;
/** Air between two thick bars. */
export const AIR = 10;
/** An end with this much room has two lines for its name and one for its amount. */
export const TALL = 48;
/** One line of letters. */
const LINE = 16;
/** The smallest amount is still seen as a short line. */
const LEAST = 2;
/** What all names of a side leave over for thick bars. */
const SPARE = 90;
/** So many ends one side can have: eight of spending, and what is left. */
const ENDS = 9;

/**
 * `low` is the least room for one end: a line of words for a mouse, more for a finger. The height depends on nothing else.
 * After an import the model finds one category after the other, and what stands below the drawing must not move by that.
 * `linesOf` says how many lines the words of an end need. One with more of them than usual gets room for all.
 */
export function flowPlaces({ total, sources, uses }: Flow, low: number, linesOf: (end: FlowEnd) => number = () => 1): FlowPlaces {
  const height = Math.max(ENDS, sources.length, uses.length) * low + SPARE;
  const thickIn = (all: number) => (amount: number) => (total > 0 ? (amount / total) * all : 0);
  // Where more went out than came in, the name of the gap is a few words of ours. A phone gives it three lines from the beginning.
  const leastOf = (end: FlowEnd) => Math.max(low, linesOf(end) * LINE, end.kind === 'from before' && low * 2 > TALL ? TALL : 0);
  // To count lines means to measure letters, so each name is asked once.
  const least = new Map([...sources, ...uses].map((end) => [end, leastOf(end)]));
  const roomIn = (all: number) => (end: FlowEnd) => Math.max(least.get(end) ?? low, thickIn(all)(end.amount) + AIR);
  const tall = (ends: readonly FlowEnd[], all: number) => ends.reduce((sum, end) => sum + roomIn(all)(end), 0);
  // The thickest bars with which both sides fit. So a few ends fill the drawing as well as many do.
  let all = height;
  while (all > 0 && Math.max(tall(sources, all), tall(uses, all)) > height) all -= 1;
  const [thick, roomOf] = [thickIn(all), roomIn(all)];
  const start = (height - all) / 2;

  const side = (ends: readonly FlowEnd[]): EndPlace[] => {
    let top = (height - tall(ends, all)) / 2;
    let inside = start;
    return ends.map((end) => {
      const room = roomOf(end);
      const bar = Math.max(LEAST, thick(end.amount));
      const from = top + (room - bar) / 2;
      const place = { end, top, room, from, to: from + bar, midFrom: inside, midTo: inside + thick(end.amount) };
      top += room;
      inside += thick(end.amount);
      return place;
    });
  };
  return { height, middle: { from: start, to: start + all }, sources: side(sources), uses: side(uses) };
}

/** The words of an end: how wide they are, in pixels, and how many lines they have. */
export interface Words {
  wide: number;
  lines: number;
  /** The name alone is too long for a line, so name and amount are one text that breaks by itself. */
  isText?: boolean;
  /** A single word of it is wider than its side, so its letters are smaller and the air beside it is used as well. */
  isSmall?: boolean;
}
/** From the end of a band to its words, and the air at their other side, in pixels. */
const [TO_WORDS, AFTER] = [8, 5];

/**
 * What is seen of a thin band: everything but the piece behind its own words. Gives the outline of the whole picture with a
 * hole in it, or nothing when the band is thick enough to carry its words. `width` is the one of the picture in pixels.
 */
export function aroundWords({ from, to }: EndPlace, side: 'from' | 'to', words: Words, width: number, height: number): string | undefined {
  if (to - from >= THIN) return undefined;
  const part = Math.min(100, ((TO_WORDS + words.wide + AFTER) / Math.max(1, width)) * 100).toFixed(1);
  const half = words.lines * 8 + 1;
  const [top, bottom] = [(from + to) / 2 - half, (from + to) / 2 + half].map((y) => y.toFixed(1));
  const hole = side === 'from' ? `M0 ${top}H${part}V${bottom}H0Z` : `M100 ${top}H${100 - Number(part)}V${bottom}H100Z`;
  return `M0 0H100V${height}H0Z${hole}`;
}

/** A band from one bar to another, in a picture that is 100 wide and as high as the places say. */
export function band([a0, a1]: readonly [number, number], [b0, b1]: readonly [number, number]): string {
  const at = (y: number) => y.toFixed(1);
  return `M0 ${at(a0)}C50 ${at(a0)} 50 ${at(b0)} 100 ${at(b0)}V${at(b1)}C50 ${at(b1)} 50 ${at(a1)} 0 ${at(a1)}Z`;
}
