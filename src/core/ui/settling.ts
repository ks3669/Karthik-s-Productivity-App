/** Where the parts of a list stood before something changed. */
export interface Places {
  box: DOMRect;
  parts: Map<HTMLElement, DOMRect>;
}

/** Not what is only paint: the picture of one that left, and the gap for one in the hand. That one is hidden. */
const partsOf = (box: HTMLElement) =>
  [...box.children].filter(
    (part): part is HTMLElement => part instanceof HTMLElement && !part.matches('.ghost, .rem-gap, .is-in-hand')
  );

export function placesIn(box: HTMLElement | null): Places | null {
  if (!box?.isConnected || !box.offsetParent) return null;
  return {
    box: box.getBoundingClientRect(),
    parts: new Map(partsOf(box).map((part) => [part, part.getBoundingClientRect()]))
  };
}

/** The part of the list the keyboard is in, and which one of them that is. */
export interface Focus {
  part: HTMLElement;
  at: number;
}

export function whereFocusIs(box: HTMLElement | null): Focus | null {
  const parts = box ? partsOf(box) : [];
  const at = parts.findIndex((part) => part.contains(document.activeElement));
  const part = parts[at];
  return part ? { part, at } : null;
}

/**
 * The keyboard stays with its row when the button it was on is gone. When the whole row is gone, the
 * next one has it, and not the top of the page. There it goes to the circle. A row without a circle
 * holds it itself if it can: on its title, Space (to scroll) would open it.
 */
export function keepFocus(box: HTMLElement | null, was: Focus | null): void {
  if (!box || !was || (document.activeElement && document.activeElement !== document.body)) return;
  const parts = partsOf(box);
  // A heading only goes when something in it was pressed, and that has shown something else.
  if (!was.part.matches('.row') && !parts.includes(was.part)) return;
  // One that is gone can be on the page once more as its own fading picture, so only `parts` count.
  const row = [was.part, ...parts.slice(was.at), ...parts.slice(0, was.at).reverse()].find(
    (part) => parts.includes(part) && part.matches('.row')
  );
  const circle = row?.querySelector<HTMLElement>('.tick');
  const title = row?.querySelector<HTMLElement>('[role="button"]');
  (circle ?? (row?.hasAttribute('tabindex') ? row : title))?.focus({ preventScroll: true });
}

/**
 * The most parts that kept their order among each other. They slide to their new place. All others
 * leave where they were and appear where they land, so that nothing slides across other lines.
 */
export function keptOrder<Part>(before: readonly Part[], after: readonly Part[]): Set<Part> {
  const oldPlace = new Map(before.map((part, index) => [part, index]));
  // Each tail links to its predecessor, so rebuilding the order needs no parallel index arrays.
  type Tail = { part: Part; place: number; previous?: Tail };
  const ends: Tail[] = [];
  for (const part of after) {
    const place = oldPlace.get(part);
    if (place === undefined) continue;
    let low = 0;
    let high = ends.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const tail = ends[middle];
      if (tail && tail.place < place) low = middle + 1;
      else high = middle;
    }
    ends[low] = { part, place, previous: ends[low - 1] };
  }
  const kept = new Set<Part>();
  for (let tail = ends.at(-1); tail; tail = tail.previous) kept.add(tail.part);
  return kept;
}

/** On two pages a part can land on the other one, beside where it was. */
const isBeside = (was: DOMRect, is: DOMRect) => Math.abs(was.left - is.left) >= Math.min(was.width, is.width);

/** The same curve as `--soft`. */
const SOFT = 'cubic-bezier(0.3, 0.6, 0.25, 1)';
const isStill = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;

/**
 * Closes the list up and opens it softly from where everything stood to where it stands now. While
 * something is carried the others make room at once, and the list has its new height at once, because
 * the hand has to know where everything belongs.
 */
export function settle(box: HTMLElement | null, before: Places | null, { isCarrying = false } = {}): void {
  if (!box || !before || !box.animate || isStill() || !box.offsetParent) return;
  const parts = partsOf(box);
  const kept = keptOrder([...before.parts.keys()], parts);
  const animations = parts.flatMap((part) => part.getAnimations?.() ?? []);
  animations.forEach((animation) => animation.id === 'settle' && animation.cancel());
  // All of it is read before anything moves. In turns the browser would lay out the page for every row.
  const height = box.getBoundingClientRect().height;
  const end = window.innerHeight;
  /** What nobody can see neither fades nor appears, so a long list stays quick. */
  const isInSight = (place: DOMRect) => place.height > 0 && place.top < end && place.top + place.height > 0;
  const ways = parts.map((part) => {
    const was = before.parts.get(part);
    const is = part.getBoundingClientRect();
    if (was && kept.has(part) && !isBeside(was, is)) return was.top - is.top;
    kept.delete(part);
    return isInSight(is) ? null : 0;
  });

  for (const [part, was] of before.parts) {
    if (kept.has(part) || !isInSight(was)) continue;
    // One that is gone fades by itself. Of one that stands elsewhere now, a picture of it does.
    const ghost = part.isConnected ? (part.cloneNode(true) as HTMLElement) : part;
    ghost.classList.add('ghost');
    ghost.classList.remove('just-found');
    // It is only paint: nobody can press it, hear it or find it by its name.
    ghost.inert = true;
    ghost.removeAttribute('data-reminder-id');
    ghost.removeAttribute('data-note-id');
    ghost.querySelectorAll('[aria-label]').forEach((part) => part.removeAttribute('aria-label'));
    ghost.style.cssText = `left:${was.left - before.box.left}px;top:${was.top - before.box.top}px;width:${was.width}px`;
    box.append(ghost);
    ghost.animate({ opacity: [1, 0] }, { duration: 110, fill: 'forwards' }).onfinish = () => ghost.remove();
  }

  const [duration, delay] = isCarrying ? [210, 0] : [280, 60];
  const slide = { id: 'settle', duration, delay, fill: 'backwards', easing: SOFT } as const;
  parts.forEach((part, index) => {
    const way = ways[index] ?? null;
    if (way === null) {
      const appear = { duration: 260, delay: isCarrying ? 0 : 130, easing: 'ease-out' };
      part.animate({ opacity: [0, 1] }, { id: 'settle', fill: 'backwards', ...appear });
    } else if (Math.abs(way) > 0.5) {
      part.animate({ transform: [`translateY(${way}px)`, 'none'] }, slide);
    }
  });
  if (!isCarrying && Math.abs(height - before.box.height) > 0.5) {
    box.animate({ height: [`${before.box.height}px`, `${height}px`] }, slide);
  }
}
