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

/** How tall the bar in the middle is. */
const ALL = 200;
/** Air between two thick bars. */
const AIR = 10;
/** The smallest amount is still seen as a short line. */
const LEAST = 2;

/** `low` is the least room for one end: a line of words for a mouse, more for a finger. */
export function flowPlaces({ total, sources, uses }: Flow, low: number): FlowPlaces {
  const thick = (amount: number) => (total > 0 ? (amount / total) * ALL : 0);
  const roomOf = ({ amount }: FlowEnd) => Math.max(low, thick(amount) + AIR);
  const tall = (ends: readonly FlowEnd[]) => ends.reduce((sum, end) => sum + roomOf(end), 0);
  const height = Math.max(ALL + AIR, tall(sources), tall(uses));
  const start = (height - ALL) / 2;

  const side = (ends: readonly FlowEnd[]): EndPlace[] => {
    let top = (height - tall(ends)) / 2;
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
  return { height, middle: { from: start, to: start + ALL }, sources: side(sources), uses: side(uses) };
}

/** A band from one bar to another, in a picture that is 100 wide and as high as the places say. */
export function band([a0, a1]: readonly [number, number], [b0, b1]: readonly [number, number]): string {
  const at = (y: number) => y.toFixed(1);
  return `M0 ${at(a0)}C50 ${at(a0)} 50 ${at(b0)} 100 ${at(b0)}V${at(b1)}C50 ${at(b1)} 50 ${at(a1)} 0 ${at(a1)}Z`;
}
