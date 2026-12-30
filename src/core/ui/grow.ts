/**
 * What opens grows out of what was pressed, and shrinks back into it. So nobody has to ask where something came
 * from or where it went. The browser only moves, stretches and fades finished pictures here. It lays nothing out
 * again while something moves, so it is smooth on a slow phone too.
 *
 * Nothing here decides what is shown. Without it, or with "reduce motion", things simply are there.
 */
export const SOFT = 'cubic-bezier(0.3, 0.6, 0.25, 1)';
/** Quick at first, then it settles: the answer to a press is there at once. */
const OPENING = 'cubic-bezier(0.2, 0.75, 0.2, 1)';
const OPEN_MS = 340;
const CLOSE_MS = 260;

export const still = () => !Element.prototype.animate || Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

/** Where a part can be seen, or null when it is away or outside of the window. */
export function seenAt(part: Element | null | undefined): DOMRect | null {
  if (!part?.isConnected) return null;
  const place = part.getBoundingClientRect();
  const isSeen = place.width > 0 && place.height > 0 && place.bottom > 0 && place.top < window.innerHeight &&
    place.right > 0 && place.left < window.innerWidth;
  return isSeen ? place : null;
}

/** Where on the way the corners are set right. Most of them at the beginning, where the sheet is stretched the most. */
const STEPS = [0, 0.08, 0.2, 0.4, 0.7, 1];
/** Also a sheet that ends as the whole page is round while it is on its way. */
const ROUND = 18;

/**
 * The corners of a part that is stretched would be stretched as well. So on each step they are drawn as much smaller or
 * larger, and look the same all the way: from `radius` where it is as small as `wide` and `high`, to its own `end`.
 */
function corners(radius: number, { wide, high }: { wide: number; high: number }, end: number): string[] {
  return STEPS.map((at) => {
    const round = at === 1 ? end : radius + (Math.max(end, ROUND) - radius) * at;
    const [x, y] = [wide, high].map((size) => size + (1 - size) * at) as [number, number];
    return `${round / x}px / ${round / y}px`;
  });
}
const radiusOf = (part: Element, place: DOMRect) =>
  Math.min(parseFloat(getComputedStyle(part).borderTopLeftRadius) || 10, place.height / 2, place.width / 2);

const ownRadius = (skin: Element) => parseFloat(getComputedStyle(skin).borderTopLeftRadius) || 0;

/** The move that puts `own` where `there` is. */
function onto(own: DOMRect, there: DOMRect) {
  const [wide, high] = [there.width / own.width, there.height / own.height];
  return { wide, high, transform: `translate(${there.left - own.left}px, ${there.top - own.top}px) scale(${wide}, ${high})` };
}

interface Growing {
  /** The empty sheet that is stretched. */
  skin: HTMLElement;
  /** What stands on it. It only fades, or its letters would be stretched too. */
  parts: Iterable<HTMLElement>;
  /** What dims the page behind it. */
  shade?: HTMLElement | null;
}

/** Lets a sheet grow out of `from`, and its words come up on it. */
export function growOut({ skin, parts, shade }: Growing, from: HTMLElement | null): void {
  if (still()) return;
  const place = seenAt(from);
  const own = skin.getBoundingClientRect();
  shade?.animate({ opacity: [0, 1] }, { duration: OPEN_MS, easing: 'ease-out' });
  if (place && from && own.width && own.height) {
    const start = onto(own, place);
    const how = { duration: OPEN_MS, easing: OPENING };
    skin.animate([{ transformOrigin: '0 0', transform: start.transform }, { transformOrigin: '0 0', transform: 'none' }], how);
    skin.animate({ borderRadius: corners(radiusOf(from, place), start, ownRadius(skin)), offset: STEPS }, how);
    skin.animate({ opacity: [0.4, 1, 1, 1] }, how);
  } else {
    skin.animate([{ opacity: 0, transform: 'translateY(10px) scale(0.97)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: SOFT });
  }
  for (const part of parts) {
    part.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 220, delay: place ? 90 : 0, easing: SOFT, fill: 'backwards' });
  }
}

/** Lets the sheet shrink back into where it came from. Settles once it is gone. */
export async function shrinkBack({ skin, parts, shade }: Growing, to: HTMLElement | null): Promise<void> {
  if (still()) return;
  const place = seenAt(to);
  const own = skin.getBoundingClientRect();
  for (const part of parts) part.animate({ opacity: [1, 0] }, { duration: 110, fill: 'forwards', easing: 'ease-out' });
  shade?.animate({ opacity: [1, 0] }, { duration: CLOSE_MS, fill: 'forwards', easing: 'ease-out' });
  if (!place || !to || !own.width || !own.height) {
    await skin.animate({ opacity: [1, 0], transform: ['none', 'translateY(10px) scale(0.98)'] }, { duration: 180, fill: 'forwards', easing: SOFT }).finished.catch(() => {});
    return;
  }
  const end = onto(own, place);
  const how: KeyframeAnimationOptions = { duration: CLOSE_MS, fill: 'forwards', easing: SOFT };
  const back = STEPS.map((at) => 1 - at).reverse();
  skin.animate({ borderRadius: corners(radiusOf(to, place), end, ownRadius(skin)).reverse(), offset: back }, how);
  skin.animate({ opacity: [1, 1, 1, 0] }, how);
  await skin.animate([{ transformOrigin: '0 0', transform: 'none' }, { transformOrigin: '0 0', transform: end.transform }], how).finished.catch(() => {});
}

/** For a page or a window: it comes a little smaller, from the side of what was pressed. */
export function comeFrom(part: HTMLElement, from: HTMLElement | null, { small = 0.94, duration = 240 } = {}): void {
  if (still()) return;
  const [place, own] = [seenAt(from), part.getBoundingClientRect()];
  const transformOrigin = place
    ? `${place.left + place.width / 2 - own.left}px ${place.top + place.height / 2 - own.top}px`
    : '50% 40%';
  part.animate(
    [{ transformOrigin, opacity: 0, transform: `scale(${small})` }, { transformOrigin, opacity: 1, transform: 'none' }],
    { duration, easing: OPENING }
  );
}

/** Everything beside a part, on each level up to `root`. The part itself is not in it. */
function around(part: Element, root: Element): Element[] {
  const beside: Element[] = [];
  for (let at = part; at !== root && at.parentElement; at = at.parentElement) {
    for (const one of at.parentElement.children) if (one !== at) beside.push(one);
  }
  return beside;
}
const sizeOf = (part: Element) => parseFloat(getComputedStyle(part).fontSize) || 16;
const moveOnto = (own: DOMRect, there: DOMRect, size: number) =>
  `translate(${there.left - own.left}px, ${there.top - own.top}px) scale(${size})`;

/**
 * The words that were pressed become the title of what opens (`title` in `root`), and everything around it comes up.
 * Without a title that can travel all of it comes up.
 */
export function bringTitle(root: HTMLElement, title: HTMLElement | null, from: HTMLElement | null): void {
  if (still()) return;
  const place = title && seenAt(from);
  const rising = title && place ? around(title, root) : [...root.children];
  for (const part of rising) {
    part.animate([{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }], { duration: 220, delay: place ? 90 : 0, easing: SOFT, fill: 'backwards' });
  }
  if (!title || !place || !from) return;
  const transform = moveOnto(title.getBoundingClientRect(), place, sizeOf(from) / sizeOf(title));
  title.animate([{ transformOrigin: '0 0', transform }, { transformOrigin: '0 0', transform: 'none' }], { duration: OPEN_MS, easing: OPENING });
}

/** The way back: the title becomes the words again. Gives back what has to fade meanwhile. */
export function takeTitleBack(root: HTMLElement, title: HTMLElement | null, to: HTMLElement | null): HTMLElement[] {
  const place = title && seenAt(to);
  if (!title || !place || !to || still()) return [root];
  const transform = moveOnto(title.getBoundingClientRect(), place, sizeOf(to) / sizeOf(title));
  const how: KeyframeAnimationOptions = { duration: CLOSE_MS, easing: SOFT, fill: 'forwards' };
  title.animate([{ transformOrigin: '0 0', transform: 'none' }, { transformOrigin: '0 0', transform }], how);
  // The words it becomes are there already, so at the end it gives way to them.
  title.animate({ opacity: [1, 1, 1, 0] }, how);
  return around(title, root).filter((part): part is HTMLElement => part instanceof HTMLElement);
}
