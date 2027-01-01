import { boxesOf, type Box } from './boxes';

/** The line of paper between two boxes, in pixels. */
export const GAP = 3;
/** What a finger needs to hit a box, in pixels. */
const FINGER = { w: 24, h: 40 };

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

/** From this width on most names have room, in pixels. */
const NAME = 74;

/** How far a box is from a square. One that is too narrow for a name counts as further, and one that is too small as very far. */
const farOf = (box: Box) => Math.max(box.w / box.h, box.h / box.w) + (box.w < NAME ? 2 : 0) + (isForFinger(box) ? 0 : 1000);

/** Tries every way to fill the drawing row by row. Gives the one that a finger can use and that is closest to squares, also when it is the usual one. */
function bestOf(areas: readonly number[], whole: Box, usual: Box[]): Box[] {
  let best = { boxes: usual, far: areForFingers(usual) ? usual.reduce((all, box) => all + farOf(box), 0) : Infinity };
  const fill = (done: Box[], far: number, { x, y, w, h }: Box) => {
    if (far >= best.far) return;
    const rest = areas.slice(done.length);
    if (!rest.length) {
      if (areForFingers(done)) best = { boxes: done, far };
      return;
    }
    for (let many = 1, sum = 0; many <= rest.length; many += 1) {
      sum += rest[many - 1] ?? 0;
      for (const isUpright of [true, false]) {
        const thick = sum / (isUpright ? h : w);
        let at = 0;
        const row = rest.slice(0, many).map((area): Box => {
          const long = area / thick;
          at += long;
          return isUpright ? { x, y: y + at - long, w: thick, h: long } : { x: x + at - long, y, w: long, h: thick };
        });
        // Only the last of all may be too small, so most ways end here.
        if (!row.slice(0, done.length + many === areas.length ? -1 : many).every(isForFinger)) continue;
        fill([...done, ...row], row.reduce((all, box) => all + farOf(box), far), isUpright ? { x: x + thick, y, w: w - thick, h } : { x, y: y + thick, w, h: h - thick });
      }
    }
  };
  fill([], 0, whole);
  return best.boxes;
}

/**
 * The boxes for a phone. They are as on a computer where a finger can hit all of those and most names have room, and else
 * in the order of rows that is best for both.
 */
export function boxesForFingers(amounts: readonly number[], width: number, height: number): Box[] {
  const usual = boxesOf(amounts, width, height);
  if (usual.every((box) => isForFinger(box) && box.w >= NAME)) return usual;
  const total = amounts.reduce((sum, one) => sum + one, 0);
  return bestOf(amounts.map((amount) => (amount / total) * width * height), { x: 0, y: 0, w: width, h: height }, usual);
}

/**
 * How many of the biggest keep a box of their own on a phone. The smallest share the last box, as few of them as it
 * takes until a finger can hit every box. `null` when all can have their own.
 */
export function manyForFingers(amounts: readonly number[], width: number, height: number): number | null {
  const isGood = (some: readonly number[]) => areForFingers(boxesForFingers(some, width, height));
  if (amounts.length < 3 || isGood(amounts)) return null;
  let many = amounts.length - 2;
  while (many > 1 && !isGood([...amounts.slice(0, many), amounts.slice(many).reduce((sum, one) => sum + one, 0)])) many -= 1;
  return many;
}
