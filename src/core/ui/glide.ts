/**
 * From one page to the next. The frame stays, only the words change: the old ones are gone at once, so
 * two texts never lie on top of each other, and the new ones come up softly, from the side of the button
 * that led to them. The white line does not fade. It glides to its new place, and only its words are new. A
 * big picture is there at once, because the bar above it has the colour of its sky.
 *
 * The five places in the menu of a phone lie side by side instead (`turnPage`).
 *
 * Nothing here decides what is shown. Without it, or with "reduce motion", the page simply changes.
 */
import { flushSync } from 'react-dom';
import { SOFT, comeFrom, still } from './grow';
import { pressed } from './pressed';

const RISING: Keyframe[] = [{ opacity: 0, transform: 'translateY(7px)' }, { opacity: 1, transform: 'none' }];

/** Only what a style sheet started. A part that code is moving would be left where it was stopped. */
const settle = (part: Element) => {
  for (const own of part.getAnimations()) if ('animationName' in own) own.cancel();
};
const rise = (part: Element, delay = 0) => part.animate(RISING, { duration: 240, delay, easing: SOFT, fill: 'backwards' });

/** The page on the screen, and its white line if that can be seen. */
function look() {
  const page = document.querySelector<HTMLElement>('.ws-stage-body > .page');
  const line = page?.querySelector<HTMLElement>('.pill');
  const room = page?.parentElement?.getBoundingClientRect();
  const place = line?.getBoundingClientRect();
  const seen = room && place && place.height > 0 && place.bottom > room.top && place.top < room.bottom;
  return { page, line: seen ? line : null, place: seen ? place : null };
}

/** Everything around this part comes up, on each level of the page. The part itself and a big picture do not. */
function riseAround(kept: HTMLElement, page: HTMLElement, delay = 0, watch?: MutationObserver) {
  for (let part = kept; part !== page; part = part.parentElement!) {
    const around = part.parentElement!;
    settle(around);
    for (const beside of around.children) if (beside !== part && !beside.matches('.sky')) rise(beside, delay);
    watch?.observe(around, { childList: true });
  }
}

let left: { place: DOMRect | null; by: HTMLElement | null } | null = null;

/** The page that slides in right now. First it may still wait for its file, and in the end it is there. */
let turn: { waits: boolean; isThere: boolean } | null = null;
/** So long the old page stays for one that still loads. After that the new one does not slide any more. */
const PATIENCE_MS = 150;
/** Something else was asked for meanwhile. That counts, also when it is to stay. */
const forgetWaiting = () => {
  if (turn?.waits) turn = null;
};
const inTime = (load: () => Promise<unknown>) =>
  new Promise<boolean>((resolve) => {
    load().then(() => resolve(true), () => resolve(false));
    window.setTimeout(resolve, PATIENCE_MS, false);
  });

/** The menu of a phone, and whether what was pressed in it lies after the place that is lit, or before it. */
function pressInMenu(): { menu: Element; way: 'after' | 'before' } | null {
  const button = pressed();
  const menu = button?.closest('.ws-mobile-dock');
  if (!button || !menu) return null;
  const places = [...menu.querySelectorAll('[data-place]')];
  const from = places.findIndex((place) => place.hasAttribute('aria-current'));
  const to = places.indexOf(button);
  return from < 0 || to < 0 || from === to ? null : { menu, way: to > from ? 'after' : 'before' };
}

/**
 * Changes the page as somebody asked. When they did so in the menu of a phone, the old page slides out on one side and
 * the new one in from the other, as the buttons lie. The browser takes a picture of the old one for that, so it is
 * really gone and nothing of it can be pressed or read out. In a browser that cannot do so, the new page comes as from
 * everywhere else. It also does when its file takes too long (`load`): nobody wants to see an empty page slide in.
 */
export function turnPage(change: () => void, load?: () => Promise<unknown>): void {
  forgetWaiting();
  const press = still() || !('startViewTransition' in document) ? null : pressInMenu();
  if (!press) return change();
  const root = document.documentElement;
  const mine = { waits: true, isThere: false };
  let light: Animation[] = [];
  turn = mine;
  root.dataset.turns = press.way;
  const turning = document.startViewTransition(async () => {
    const isLoaded = !load || (await inTime(load));
    if (turn === mine) {
      mine.waits = false;
      if (!isLoaded) turn = null;
      flushSync(change);
    }
    if (!mine.isThere) {
      if (turn === mine) turn = null;
      turning.skipTransition();
      return;
    }
    // The screen stands still until the browser has both pictures, and a slow phone needs a while for them. The light in
    // the menu would be there by then. So it waits, and both set out together.
    light = press.menu.getAnimations({ subtree: true });
    for (const one of light) one.pause();
  });
  const setOut = () => {
    for (const one of light) if (one.playState === 'paused') one.play();
  };
  // Pressed again meanwhile, this one ends at once. That is no mistake.
  turning.ready.then(setOut, setOut);
  void turning.finished.finally(() => {
    if (turn && turn !== mine) return;
    turn = null;
    delete root.dataset.turns;
  });
}

/** Call this right before the page changes, or the room it has. The new one comes from what was pressed (`by`). */
export function leavePage(by: HTMLElement | null = pressed()) {
  forgetWaiting();
  left = still() ? null : { place: look().place, by };
}

/** Call this when the new page stands, but before it is painted. */
export function arriveOnPage() {
  const was = left;
  left = null;
  if (turn) {
    // It slides in as a whole. What fades in by itself would be missing on the way. What waits before it does so,
    // like "Loading…", still waits.
    for (const own of document.querySelector('.ws-stage')?.getAnimations({ subtree: true }) ?? []) {
      if ('animationName' in own && own.animationName === 'fade-in' && !own.effect?.getTiming().delay) own.finish();
    }
    turn.isThere = true;
    return;
  }
  const { page, line, place } = look();
  if (!was || !page) return;

  if (!was.place || !line || !place) {
    settle(page);
    const picture = page.querySelector<HTMLElement>('.sky');
    if (picture) riseAround(picture, page);
    else if (was.by) comeFrom(page, was.by);
    else rise(page);
    return;
  }
  // The line must not fade with the parts it stands in. So everything beside it comes up, on each
  // level, and what these parts would do by themselves is left out. The line gets a little head start,
  // so it does not cross the new words. What waits for its data comes up as soon as it is there.
  const late = new MutationObserver((changes) => {
    for (const { addedNodes } of changes) for (const part of addedNodes) if (part instanceof Element) rise(part);
  });
  riseAround(line, page, 70, late);
  window.setTimeout(() => late.disconnect(), 400);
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
