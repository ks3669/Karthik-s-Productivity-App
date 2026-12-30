import { SOFT, seenAt, still } from './grow';

const MS = 620;

/** The button in the menu that leads to a page. The menu can be away, and then nothing flies. */
export const placeInMenu = (page: string) =>
  [...document.querySelectorAll<HTMLElement>(`[data-place="${page}"]`)].find((part) => seenAt(part)) ?? null;

/**
 * Shows where something went: its words leave the button that was pressed and fly into their place in the menu, and
 * that place answers. It is only a picture. What was pressed has already happened, and nothing waits for this.
 */
export function flyTo(from: HTMLElement | null, words: string, to: HTMLElement | null): void {
  const [start, goal] = [seenAt(from), seenAt(to)];
  if (still() || !start || !goal || !to) return;
  const chip = document.createElement('span');
  chip.className = 'flying';
  chip.setAttribute('aria-hidden', 'true');
  chip.textContent = words;
  document.body.append(chip);
  const own = chip.getBoundingClientRect();
  const middle = (place: DOMRect) => [place.left + place.width / 2 - own.width / 2, place.top + place.height / 2 - own.height / 2] as const;
  const [[x, y], [toX, toY]] = [middle(start), middle(goal)];
  // Up a little and then down, as something that was thrown there.
  const [overX, overY] = [x + (toX - x) * 0.4, Math.min(y, toY) - 26];
  const flight = chip.animate(
    [
      { transform: `translate(${x}px, ${y}px) scale(0.8)`, opacity: 0 },
      { transform: `translate(${overX}px, ${overY}px) scale(1)`, opacity: 1, offset: 0.4 },
      { transform: `translate(${toX}px, ${toY}px) scale(0.24)`, opacity: 0.5 }
    ],
    { duration: MS, easing: SOFT, fill: 'both' }
  );
  const land = () => {
    chip.remove();
    to.firstElementChild?.animate({ transform: ['scale(1)', 'scale(1.28)', 'scale(1)'] }, { duration: 320, easing: SOFT });
  };
  flight.finished.then(land, () => chip.remove());
}
