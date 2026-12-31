import { useEffect, useEffectEvent, useLayoutEffect, useRef, type RefObject } from 'react';
import { comeFrom } from './grow';
import { pressed } from './pressed';

const TAKES_KEYBOARD = 'button, [href], input, select, textarea, summary, [tabindex], [contenteditable="true"]';

interface OpenWindow {
  box: HTMLElement;
  /** Where the keyboard was in it. */
  last: Element | null;
  giveBack: (from: Element) => void;
  /** It is meant to start on the window itself, and not on its first button. */
  isOwn: boolean;
}

/** The windows that are open, the last one on top. One that fades away is not among them. */
const open: OpenWindow[] = [];

/** It hears the keys, also while it fades with none below it. In a `<dialog>`, which lies over all, the browser does that. */
const isInFront = (one: OpenWindow) => (open.at(-1) ?? one) === one && !document.querySelector('dialog[open]');

/**
 * Whether something lies on top of the page. The page is switched off then, but Safari still takes the keyboard away
 * from a window when a text behind it asks for it, and the next letters would go nowhere. So nothing there may ask.
 */
export const hasWindow = () => open.length > 0 || document.querySelector('dialog[open]') !== null;

/** On the page or in a window below. What lies on top of all, like a card of a reminder or a password manager, is not. */
const isBehind = (part: Element) => Boolean(part.closest('.ws-shell')) || open.some(({ box }) => box.contains(part));

/** Whether what somebody types now would go nowhere, or behind the window. What is around everything can hold the
    keyboard for a moment, like the page itself, but nobody can type in it. */
const isLost = (at: Element | null, { box }: OpenWindow) => !box.contains(at) && (!at || at.contains(box) || isBehind(at));

/** The window that goes in this moment. A next one in its place takes over where the keyboard belongs after it. */
let handedOn: OpenWindow | undefined;

/** What is switched off now. */
let off: Element[] = [];
/** Something lies open on the page (`LeafPlaces`), so the page below it is off, but not the menu beside it. Those that
    lie below another one are switched off there. */
let isCovered = false;

/**
 * Switches off all that lies behind the window on top, so that no key, press or late part of the app gets there.
 * Without the quiet line: words that come into it as the window closes would not be read out. A part with an open
 * `<dialog>` in it stays on, or nobody could press anything in that.
 */
export function switchOffBehind(): void {
  off.forEach((part) => part.removeAttribute('inert'));
  off = open.length
    ? [...document.querySelectorAll('.ws-shell > :not(.ws-stage), .ws-stage > :not(.said-place)'), ...open.slice(0, -1).map(({ box }) => box)]
        .filter((part) => !part.querySelector('dialog[open]'))
    : isCovered
      ? [...document.querySelectorAll('.ws-bar, .ws-stage-body')]
      : [];
  // One that was off before is switched on again by whoever did that.
  off = off.filter((part) => !part.hasAttribute('inert'));
  off.forEach((part) => part.setAttribute('inert', ''));
}

/** Call it whenever something opens or closes on the page, once that is drawn. */
export function coverPage(covered: boolean): void {
  isCovered = covered;
  switchOffBehind();
}

/** The card of a window comes out of the button that was pressed for it. One that takes the place of another just stands there. */
function comeOut(box: HTMLElement): void {
  const card = box.matches('dialog') ? box : box.querySelector<HTMLElement>('.dialog, .cmd-card');
  if (card && !handedOn) comeFrom(card, pressed(), { small: 0.84 });
}

const partsIn = (box: HTMLElement) =>
  [...box.querySelectorAll<HTMLElement>(TAKES_KEYBOARD)].filter(
    (part) => part.tabIndex >= 0 && part.offsetParent && !part.matches(':disabled') && !part.closest('[inert]')
  );

function hasTaken(part: Element | null, how?: FocusOptions): boolean {
  if (part instanceof HTMLElement) part.focus(how);
  return Boolean(part) && document.activeElement === part;
}

/** Also for a part that is no button, when the one that was pressed goes away. */
export function takeKeyboard(part: HTMLElement): boolean {
  if (hasTaken(part)) return true;
  if (part.hasAttribute('tabindex')) return false;
  // It has the keyboard until the next key.
  part.tabIndex = -1;
  part.style.outline = 'none';
  const forget = () => {
    part.removeAttribute('tabindex');
    part.style.outline = '';
  };
  part.addEventListener('blur', forget, { once: true });
  if (hasTaken(part, { preventScroll: true })) return true;
  part.removeEventListener('blur', forget);
  forget();
  return false;
}

/** Where it was, or at the start. A window in which nothing can be pressed right now has the keyboard itself. */
function takeIn({ box, last, isOwn }: OpenWindow): void {
  const places = [last, ...(isOwn ? [box] : partsIn(box))];
  if (!places.some((part) => hasTaken(part))) takeKeyboard(box);
}

/** Nobody has the keyboard who could use it. The window itself only keeps it until something in it can take it. */
function isWaiting(one: OpenWindow): boolean {
  const at = document.activeElement;
  return at === one.box ? !one.isOwn && partsIn(one.box).length > 0 : isLost(at, one);
}

/**
 * Safari gives the keyboard to nobody while the styles of another part of the app are on their way, and what somebody
 * types would go nowhere. So a window that has just opened asks again until it has it, for three seconds at most.
 */
function insist(isMissing: () => boolean, take: () => void): () => void {
  let left = 30;
  // Not through `window`. The page of a test can be gone before the last look.
  const again = setInterval(() => {
    left -= 1;
    if (isMissing()) take();
    // Once it is there, it is up to whoever sits in front of it.
    if (left === 0 || !isMissing()) clearInterval(again);
  }, 100);
  return () => clearInterval(again);
}

/** After something on top is gone: the window below has the keyboard, unless a card over it does. */
function backToFront(): void {
  const front = open.at(-1);
  if (front && isLost(document.activeElement, front)) takeIn(front);
}

/**
 * Remembers where the keyboard is. The answer brings it back there. When that button is gone, like the one of a
 * reminder that is done, it goes to what was around it. Whoever has the keyboard by then keeps it.
 */
function keyboardPlace(): (from: Element) => void {
  const around: HTMLElement[] = [];
  for (let part = document.activeElement; part instanceof HTMLElement && part !== document.body; part = part.parentElement) around.push(part);
  return (from) => {
    const now = document.activeElement;
    if (now && now !== document.body && !from.contains(now)) return;
    around.some((part) => part.isConnected && takeKeyboard(part));
  };
}

/**
 * For everything that lies on top of the page. The window takes the keyboard, keeps it while it is there, hears
 * Escape, and gives the keyboard back. It starts at the first button, or at the window if that has a `tabIndex`.
 * Meanwhile the page behind is switched off. One that fades away says so with `isLeaving`, and may come back.
 */
export function useFocusTrap(containerRef: RefObject<HTMLElement | null>, active: boolean, onEscape: () => void, isLeaving = false): void {
  const escape = useEffectEvent(onEscape);
  const own = useRef<OpenWindow>(undefined);
  // The page is on again before a part of it that comes in the same moment, like a new note, asks for the keyboard.
  useLayoutEffect(() => {
    const box = containerRef.current;
    if (!active || isLeaving || !box) return;
    if (!own.current) comeOut(box);
    // While the last one still fades, the keyboard can be in it.
    const isHandedOn = document.activeElement === document.body || handedOn?.box.contains(document.activeElement);
    const giveBack = (isHandedOn && handedOn?.giveBack) || keyboardPlace();
    const one = (own.current ??= { box, last: null, giveBack, isOwn: box.hasAttribute('tabindex') });
    open.push(one);
    switchOffBehind();
    return () => {
      handedOn = one;
      open.splice(open.indexOf(one), 1);
      switchOffBehind();
    };
  }, [active, isLeaving, containerRef]);

  useEffect(() => {
    const one = own.current;
    if (!active || !one) return;
    const { box } = one;
    // A part of the page that came after the window is still on. It does not get the keyboard either.
    const onFocusIn = ({ target }: FocusEvent) => {
      if (!open.length || !isInFront(one) || !(target instanceof HTMLElement)) return;
      if (box.contains(target)) one.last = target === box && !one.isOwn ? null : target;
      else if (isLost(target, one)) takeIn(one);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isInFront(one)) return;
      if (event.key === 'Escape') {
        // Else Safari leaves the full screen as well.
        event.preventDefault();
        escape();
      }
      if (event.key !== 'Tab') return;
      const parts = partsIn(box);
      const at = document.activeElement;
      const way = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
      // While there is another one on the way, the browser goes there.
      if (at && at !== box && box.contains(at) && parts.some((part) => at.compareDocumentPosition(part) & way)) return;
      event.preventDefault();
      parts.at(event.shiftKey ? -1 : 0)?.focus();
    };

    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('focusin', onFocusIn);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('focusin', onFocusIn);
      own.current = handedOn = undefined;
      one.giveBack(box);
      backToFront();
    };
  }, [active]);
  useEffect(() => {
    const one = own.current;
    if (!one || isLeaving) return;
    if (one.box.contains(document.activeElement)) one.last = document.activeElement;
    else takeIn(one);
    return insist(() => isInFront(one) && isWaiting(one), () => takeIn(one));
  }, [active, isLeaving]);
}

/**
 * Opens a window of the browser itself. The browser puts the keyboard on the first button, but Safari puts it nowhere
 * while the styles of another part of the app are on their way. So this looks, at once and when the window is drawn.
 */
export function openModal(whole: HTMLDialogElement): void {
  whole.showModal();
  comeOut(whole);
  // Another window may have switched off the page that this one is in.
  switchOffBehind();
  whole.addEventListener('close', () => { switchOffBehind(); backToFront(); }, { once: true });
  const begin = () => {
    if (!whole.open || whole.contains(document.activeElement)) return;
    partsIn(whole).some((part) => hasTaken(part, { preventScroll: true }));
  };
  begin();
  requestAnimationFrame(begin);
  insist(() => whole.open && !whole.contains(document.activeElement), begin);
}

/**
 * The same for a `<dialog>`, where the browser does most of it. It has to be closed while it is still on the page:
 * from one that is gone, the browser does not bring the keyboard back. Only when its button is gone too, we do.
 */
export function useShowModal(dialog: RefObject<HTMLDialogElement | null>): void {
  useLayoutEffect(() => {
    const whole = dialog.current;
    return () => whole?.close();
  }, [dialog]);
  useEffect(() => {
    const whole = dialog.current;
    if (!whole) return;
    const giveBack = keyboardPlace();
    openModal(whole);
    return () => giveBack(whole);
  }, [dialog]);
}
