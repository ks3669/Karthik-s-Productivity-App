/** A box of a drawing, in pixels from its upper left corner. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** The line of paper between two boxes, in pixels. Every box gives its last ones to it. */
export const GAP = 3;

const sumOf = (all: readonly number[]) => all.reduce((sum, one) => sum + one, 0);

/** How far the longest box of a row is from a square, when the row lies along a side of this length. */
function worst(row: readonly number[], side: number): number {
  const sum = sumOf(row);
  return Math.max(...row.map((area) => Math.max((side * side * area) / (sum * sum), (sum * sum) / (side * side * area))));
}

/**
 * Fills a drawing with boxes that are as big as their amounts, in the order they come, biggest first. They are laid in
 * rows along the shorter side, and each row takes as many as keep its boxes close to squares.
 */
export function boxesOf(amounts: readonly number[], width: number, height: number): Box[] {
  const total = sumOf(amounts);
  if (!(total > 0)) return [];
  let rest = amounts.map((amount) => (amount / total) * width * height);
  let [x, y, w, h] = [0, 0, width, height];
  const boxes: Box[] = [];
  while (rest.length) {
    const side = Math.min(w, h);
    let many = 1;
    while (many < rest.length && worst(rest.slice(0, many + 1), side) <= worst(rest.slice(0, many), side)) many += 1;
    const row = rest.slice(0, many);
    const thick = sumOf(row) / side;
    let at = 0;
    for (const area of row) {
      const long = area / thick;
      boxes.push(w >= h ? { x, y: y + at, w: thick, h: long } : { x: x + at, y, w: long, h: thick });
      at += long;
    }
    if (w >= h) [x, w] = [x + thick, w - thick];
    else [y, h] = [y + thick, h - thick];
    rest = rest.slice(many);
  }
  return boxes;
}

/** Whether `to` lies on the side of `from` that an arrow key goes to. Half a pixel more or less comes from rounding. */
function isBeside(from: Box, to: Box, key: string): boolean {
  switch (key) {
    case 'ArrowRight': return to.x >= from.x + from.w - 0.5;
    case 'ArrowLeft': return to.x + to.w <= from.x + 0.5;
    case 'ArrowDown': return to.y >= from.y + from.h - 0.5;
    case 'ArrowUp': return to.y + to.h <= from.y + 0.5;
    default: return false;
  }
}

/** The box that an arrow key goes to: the nearest one on that side. Gives the same one when there is none. */
export function boxBeside(boxes: readonly Box[], at: number, key: string): number {
  const from = boxes[at];
  if (!from) return at;
  let [best, nearest] = [at, Infinity];
  boxes.forEach((to, index) => {
    if (!isBeside(from, to, key)) return;
    const [dx, dy] = [Math.abs(to.x + to.w / 2 - from.x - from.w / 2), Math.abs(to.y + to.h / 2 - from.y - from.h / 2)];
    // What lies straight ahead comes before what lies to the side.
    const far = key === 'ArrowRight' || key === 'ArrowLeft' ? dx + 2 * dy : dy + 2 * dx;
    if (far < nearest) [best, nearest] = [index, far];
  });
  return best;
}
