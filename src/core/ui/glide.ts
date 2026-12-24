/**
 * From one page to the next. The frame stays, only the words change: the old ones are gone at once, so
 * two texts never lie on top of each other, and the new ones come up softly. The white line does not
 * fade. It glides to its new place, and only its words are new.
 *
 * Nothing here decides what is shown. Without it, or with "reduce motion", the page simply changes.
 */
const SOFT = 'cubic-bezier(0.3, 0.6, 0.25, 1)';
const RISING: Keyframe[] = [{ opacity: 0, transform: 'translateY(7px)' }, { opacity: 1, transform: 'none' }];

const still = () => !Element.prototype.animate || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const rise = (part: Element) => part.animate(RISING, { duration: 240, easing: SOFT, fill: 'backwards' });

/** The page on the screen, and its white line if that can be seen. */
function look() {
  const page = document.querySelector<HTMLElement>('.ws-stage-body > .page');
  const line = page?.querySelector<HTMLElement>('.pill');
  const room = page?.parentElement?.getBoundingClientRect();
  const place = line?.getBoundingClientRect();
  const seen = room && place && place.height > 0 && place.bottom > room.top && place.top < room.bottom;
  return { page, line: seen ? line : null, place: seen ? place : null };
}

let left: { place: DOMRect | null } | null = null;

/** Call this right before the page changes, or the room it has. */
export function leavePage() {
  left = still() ? null : { place: look().place };
}

/** Call this when the new page stands, but before it is painted. */
export function arriveOnPage() {
  const was = left;
  left = null;
  const { page, line, place } = look();
  if (!was || !page) return;

  if (!was.place || !line || !place) {
    page.getAnimations().forEach((own) => own.cancel());
    rise(page);
    return;
  }
  // The line must not fade with the parts it stands in. So everything beside it comes up, on each
  // level, and what these parts would do by themselves is left out.
  for (let part: HTMLElement = line; part !== page; part = part.parentElement!) {
    part.parentElement!.getAnimations().forEach((own) => own.cancel());
    for (const beside of part.parentElement!.children) if (beside !== part) rise(beside);
  }
  const from: Keyframe = { transform: `translate(${was.place.left - place.left}px, ${was.place.top - place.top}px)` };
  if (Math.abs(was.place.width - place.width) > 1) from.width = `${was.place.width}px`;
  line.animate([from, { transform: 'none', ...(from.width && { width: `${place.width}px` }) }], { duration: 280, easing: SOFT });
  for (const words of line.children) {
    words.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 180, delay: 70, easing: 'ease-out', fill: 'backwards' });
  }
}

/**
 * What was pressed travels along: the name of a note in the list becomes the big title of the note, and
 * small again on the way back. Take it before the change, and give what it returns the new place.
 */
export function carry(from: HTMLElement | null): (to: HTMLElement | null) => void {
  if (!from || still()) return () => {};
  const was = from.getBoundingClientRect();
  const size = parseFloat(getComputedStyle(from).fontSize);
  return (to) => {
    if (!to || !was.height) return;
    const is = to.getBoundingClientRect();
    const grow = size / parseFloat(getComputedStyle(to).fontSize);
    to.animate(
      [
        { transformOrigin: '0 0', transform: `translate(${was.left - is.left}px, ${was.top - is.top}px) scale(${grow})` },
        { transformOrigin: '0 0', transform: 'none' }
      ],
      { duration: 280, easing: SOFT }
    );
  };
}
