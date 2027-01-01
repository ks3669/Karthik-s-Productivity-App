import { REST } from '../../../domain/finance/find';
import { hasRoom, roomsFor, type Named, type Room } from './boxNames';
import { GAP, boxesOf, type Box } from './boxes';

/** What a finger needs to hit a box, in pixels. */
const FINGER = { w: 24, h: 40 };
/** So many boxes of a phone may have no name in them. With more, nobody could tell which is which. */
const BLANK = 2;

/** Whether a finger can hit this box. */
export const isForFinger = ({ w, h }: Box) => w - GAP >= FINGER.w && h - GAP >= FINGER.h;

/** An area around the middle of a box. */
const around = ({ x, y, w, h }: Box, wide: number, high: number): Box => ({ x: x + (w - GAP - wide) / 2, y: y + (h - GAP - high) / 2, w: wide, h: high });
const isApart = (one: Box, two: Box) => one.x >= two.x + two.w || two.x >= one.x + one.w || one.y >= two.y + two.h || two.y >= one.y + one.h;

/** So much around a small box belongs to it as well. `whereItWent.css` has the same number. */
const REACH = 44;

/**
 * Whether a finger can hit all of them. Only the last one may be too small for that. A press beside it counts for it
 * then, and that must not take the middle of another box.
 */
export function areForFingers(boxes: readonly Box[]): boolean {
  const last = boxes.at(-1);
  if (!last || !boxes.slice(0, -1).every(isForFinger)) return false;
  if (isForFinger(last)) return true;
  const reach = around(last, Math.max(last.w - GAP, REACH), Math.max(last.h - GAP, REACH));
  return boxes.slice(0, -1).every((box) => isApart(reach, around(box, FINGER.w, FINGER.h)));
}

/** How far a box is from a good one: from a square, much further without room for its name, and very far when it is too small. */
const farOf = (box: Box, isBlank: boolean) => Math.max(box.w / box.h, box.h / box.w) + (isBlank ? 4 : 0) + (isForFinger(box) ? 0 : 1000);

/** Places are tried from the biggest to the smallest, so what is known so far tells early when a way is no good. */
interface Tried {
  boxes: Box[];
  far: number;
  blank: number;
}
const START: Tried = { boxes: [], far: 0, blank: 0 };
const withRow = (before: Tried, row: readonly Box[], rooms: ReadonlyArray<readonly Room[]>): Tried => row.reduce<Tried>(({ boxes, far, blank }, box) => {
  const isBlank = !hasRoom(rooms[boxes.length] ?? [], box);
  return { boxes: [...boxes, box], far: far + farOf(box, isBlank), blank: blank + (isBlank ? 1 : 0) };
}, before);

/** The boxes of one row, in the upper or the left part of what is free, and what is still free then. */
function rowOf(areas: readonly number[], { x, y, w, h }: Box, isUpright: boolean): { row: Box[]; free: Box } {
  const thick = areas.reduce((sum, area) => sum + area, 0) / (isUpright ? h : w);
  let at = 0;
  const row = areas.map((area): Box => {
    const long = area / thick;
    at += long;
    return isUpright ? { x, y: y + at - long, w: thick, h: long } : { x: x + at - long, y, w: long, h: thick };
  });
  return { row, free: isUpright ? { x: x + thick, y, w: w - thick, h } : { x, y: y + thick, w, h: h - thick } };
}

/**
 * The boxes for a phone. They are as on a computer where a finger can hit all of those and every name has room. Else
 * every other way to fill the drawing row by row is tried, and the best one is taken. `null` when no way is good.
 */
function goodBoxes(all: readonly Named[], width: number, height: number): Box[] | null {
  const amounts = all.map(({ amount }) => amount);
  const total = amounts.reduce((sum, one) => sum + one, 0);
  const rooms = all.map(roomsFor);
  const usual = withRow(START, boxesOf(amounts, width, height), rooms);
  const isGood = ({ boxes, blank }: Tried) => blank <= BLANK && areForFingers(boxes);
  if (!usual.blank && usual.boxes.every(isForFinger)) return usual.boxes;

  const areas = amounts.map((amount) => (amount / total) * width * height);
  let best = isGood(usual) ? usual : null;
  const fill = (tried: Tried, free: Box) => {
    const from = tried.boxes.length;
    if (tried.blank > BLANK || (best && tried.far >= best.far)) return;
    if (from === areas.length) {
      if (isGood(tried)) best = tried;
      return;
    }
    for (let to = from + 1; to <= areas.length; to += 1) {
      for (const isUpright of [true, false]) {
        const next = rowOf(areas.slice(from, to), free, isUpright);
        // Only the last of all may be too small, so most ways end here.
        if (next.row.slice(0, to === areas.length ? -1 : undefined).every(isForFinger)) fill(withRow(tried, next.row, rooms), next.free);
      }
    }
  };
  fill(START, { x: 0, y: 0, w: width, h: height });
  return best && (best as Tried).boxes;
}

export const boxesForFingers = (all: readonly Named[], width: number, height: number): Box[] =>
  goodBoxes(all, width, height) ?? boxesOf(all.map(({ amount }) => amount), width, height);

/** The biggest with a box of their own, and one for all the others. */
const together = (all: readonly Named[], many: number): Named[] =>
  [...all.slice(0, many), { label: REST, amount: all.slice(many).reduce((sum, { amount }) => sum + amount, 0) }];

/**
 * How many of the biggest keep a box of their own on a phone. The smallest share the last box, as few of them as it
 * takes until a finger can hit every box and at most two have no name. `null` when all can have their own.
 */
export function manyForFingers(all: readonly Named[], width: number, height: number): number | null {
  if (all.length < 3 || goodBoxes(all, width, height)) return null;
  let many = all.length - 2;
  while (many > 1 && !goodBoxes(together(all, many), width, height)) many -= 1;
  return many;
}
