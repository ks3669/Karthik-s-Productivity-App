import { useLayoutEffect, useRef } from 'react';
import { getActiveUserScopeId } from '../../../core/storage/scope';

/** While the cards open or close softly their size changes with every picture. Only where that ends counts. */
const AT_REST_MS = 90;
const LEAVING = { duration: 220, easing: 'cubic-bezier(0.3, 0.6, 0.25, 1)' };

/** The last card is gone the moment it is answered. What fades there is only a picture of it. */
function fadeAway(picture: HTMLElement, { left, top, width }: DOMRect) {
  picture.classList.add('is-leaving');
  picture.inert = true;
  picture.setAttribute('aria-hidden', 'true');
  picture.style.cssText = `left:${left}px;top:${top}px;width:${width}px`;
  document.body.append(picture);
  const fading = picture.animate({ opacity: [1, 0], transform: ['none', 'translateY(8px)'] }, LEAVING);
  fading.onfinish = fading.oncancel = () => picture.remove();
}

/**
 * The place of the alert cards at the edge of the window. The page is told how much room they take
 * (`--alerts-high`, `--alerts-wide`), so that the quiet line keeps clear of them and the end of a long
 * page can be scrolled out from under them. When the last one goes, a keyboard that was in it goes
 * back to where it came from.
 */
export function useAlertPlace() {
  const stack = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const cards = stack.current;
    const box = cards?.firstElementChild;
    if (!cards || !(box instanceof HTMLElement)) return;
    const owner = getActiveUserScopeId();
    const page = document.documentElement.style;
    let cameFrom: HTMLElement | null = null;
    let timer = 0;

    const tell = () => {
      page.setProperty('--alerts-high', `${box.offsetHeight}px`);
      page.setProperty('--alerts-wide', `${box.offsetWidth}px`);
    };
    const comeIn = ({ relatedTarget: from }: FocusEvent) => {
      if (from instanceof HTMLElement && !cards.contains(from)) cameFrom = from;
    };
    tell();
    cards.addEventListener('focusin', comeIn);
    const watcher =
      typeof ResizeObserver === 'undefined'
        ? null
        : new ResizeObserver(() => {
            window.clearTimeout(timer);
            timer = window.setTimeout(tell, AT_REST_MS);
          });
    watcher?.observe(box);

    return () => {
      watcher?.disconnect();
      window.clearTimeout(timer);
      cards.removeEventListener('focusin', comeIn);
      page.removeProperty('--alerts-high');
      page.removeProperty('--alerts-wide');
      const hadKeyboard = cards.contains(document.activeElement);
      const isStill = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;
      const picture = isStill || !box.animate ? null : (box.cloneNode(true) as HTMLElement);
      const place = box.getBoundingClientRect();
      // Only once the cards are really gone, and nothing of theirs for the next account.
      queueMicrotask(() => {
        if (cards.isConnected) return;
        if (hadKeyboard) cameFrom?.focus({ preventScroll: true });
        if (picture && owner === getActiveUserScopeId()) fadeAway(picture, place);
      });
    };
  }, []);

  return stack;
}
