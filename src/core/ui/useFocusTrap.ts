import { useEffect, useEffectEvent, useLayoutEffect, type RefObject } from 'react';

const TAKES_KEYBOARD = 'button, [href], input, select, textarea, summary, [tabindex], [contenteditable="true"]';

/** The windows that are open, the last one on top. Only that one hears the keyboard. */
const open: object[] = [];

/** Also for a part that is no button, when the one that was pressed goes away. */
export function takeKeyboard(part: HTMLElement): boolean {
  part.focus();
  if (document.activeElement === part) return true;
  if (part.hasAttribute('tabindex')) return false;
  // It has the keyboard until the next key.
  part.tabIndex = -1;
  part.style.outline = 'none';
  const forget = () => {
    part.removeAttribute('tabindex');
    part.style.outline = '';
  };
  part.addEventListener('blur', forget, { once: true });
  part.focus({ preventScroll: true });
  if (document.activeElement === part) return true;
  part.removeEventListener('blur', forget);
  forget();
  return false;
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
 */
export function useFocusTrap(containerRef: RefObject<HTMLElement | null>, active: boolean, onEscape: () => void): void {
  const escape = useEffectEvent(onEscape);
  useEffect(() => {
    const container = containerRef.current;
    if (!active || !container) return;
    const giveBack = keyboardPlace();
    const inside = () =>
      [...container.querySelectorAll<HTMLElement>(TAKES_KEYBOARD)].filter(
        (part) => part.tabIndex >= 0 && part.offsetParent && !part.matches(':disabled') && !part.closest('[inert]')
      );
    if (!container.contains(document.activeElement)) (container.hasAttribute('tabindex') ? container : inside()[0])?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (open.at(-1) !== onKeyDown) return;
      if (event.key === 'Escape') {
        // Else Safari leaves the full screen as well.
        event.preventDefault();
        escape();
      }
      if (event.key !== 'Tab') return;
      const parts = inside();
      const at = document.activeElement;
      const way = event.shiftKey ? Node.DOCUMENT_POSITION_PRECEDING : Node.DOCUMENT_POSITION_FOLLOWING;
      // While there is another one on the way, the browser goes there.
      if (at && at !== container && container.contains(at) && parts.some((part) => at.compareDocumentPosition(part) & way)) return;
      event.preventDefault();
      parts.at(event.shiftKey ? -1 : 0)?.focus();
    };

    open.push(onKeyDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      open.splice(open.indexOf(onKeyDown), 1);
      document.removeEventListener('keydown', onKeyDown);
      giveBack(container);
    };
  }, [active, containerRef]);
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
    whole.showModal();
    return () => giveBack(whole);
  }, [dialog]);
}
