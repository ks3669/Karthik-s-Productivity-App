/** Where a slice of the ring begins and ends, both as parts of the whole way around. 0 is at the top. */
export interface Slice {
  from: number;
  to: number;
}

/** A tiny payment beside a huge one still has this much of the ring. With less, the lines beside it would cover it. */
const LEAST = 0.006;

/** The slices of a ring, one after the other and as big as their amounts. None of them is too thin to be seen. */
export function slicesOf(amounts: readonly number[]): Slice[] {
  const total = amounts.reduce((sum, one) => sum + one, 0);
  if (!(total > 0)) return [];
  const parts = amounts.map((amount) => Math.max(LEAST, amount / total));
  // What the thin ones have got too much is taken from all others, so the ring still closes.
  const thin = parts.filter((part) => part === LEAST).length * LEAST;
  const others = parts.reduce((sum, part) => sum + (part === LEAST ? 0 : part), 0);
  let at = 0;
  return parts.map((part) => {
    const from = at;
    at += part === LEAST ? part : (part / others) * (1 - thin);
    return { from, to: at };
  });
}

/** How big the drawing is, and how far its outer and inner edge are from the middle, in pixels. */
export const RING = { size: 250, outer: 122, inner: 78 };

/** From this much on a slice is the whole ring. Drawn as an arc it would have no length at all. */
const WHOLE = 0.9999;

const round = (number: number) => Number(number.toFixed(2));
const spot = (part: number, far: number) =>
  `${round(RING.size / 2 + far * Math.sin(part * 2 * Math.PI))} ${round(RING.size / 2 - far * Math.cos(part * 2 * Math.PI))}`;
const arc = (to: number, far: number, isLarge: boolean, isForward: boolean) => `A${far} ${far} 0 ${Number(isLarge)} ${Number(isForward)} ${spot(to, far)}`;
const circle = (far: number) => `M${spot(0, far)}${arc(0.5, far, false, true)}${arc(1, far, false, true)}Z`;

/** The shape of one slice. The whole ring is two circles, and the smaller one is the hole in it. */
export function shapeOf({ from, to }: Slice): string {
  const { outer, inner } = RING;
  if (to - from > WHOLE) return circle(outer) + circle(inner);
  const isLarge = to - from > 0.5;
  return `M${spot(from, outer)}${arc(to, outer, isLarge, true)}L${spot(to, inner)}${arc(from, inner, isLarge, false)}Z`;
}

/** The slice that a key goes to. They lie in a circle, so after the last one comes the first one again. */
export function sliceBeside(many: number, at: number, key: string): number {
  switch (key) {
    case 'ArrowRight':
    case 'ArrowDown': return (at + 1) % many;
    case 'ArrowLeft':
    case 'ArrowUp': return (at + many - 1) % many;
    case 'Home': return 0;
    case 'End': return many - 1;
    default: return at;
  }
}
