import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

/**
 * A press this soon after the card changed was meant for what was there before. The card changes right
 * under the finger, and when it comes or goes, the rest of Home moves down or up.
 */
const SETTLE_MS = 350;

/**
 * Holds back every press for a moment whenever `view` changes, by a press or by fresh data. `cover` lies
 * over all that moves then. A press that needs no finger, such as Enter, is not stopped by a cover, so
 * the buttons of the card ask `settled` as well. A card that is there when the page opens moves nothing:
 * then only its own buttons wait, for the second press of whatever led here.
 */
export function useSettled(view: string | null, area?: HTMLElement | null) {
  /** When the card last came, went or changed. Null once that moment has passed. */
  const [heldSince, setHeldSince] = useState<number | null>(null);
  const changedAt = useRef<number | null>(null);
  const lastView = useRef<string | null>(undefined);

  useLayoutEffect(() => {
    if (lastView.current === view) return;
    const isOpening = lastView.current === undefined;
    lastView.current = view;
    changedAt.current = Date.now();
    if (!isOpening) setHeldSince(changedAt.current);
  }, [view]);

  // Another change during the wait starts it again. The clock belongs to this effect alone, which also
  // stops it, so it holds up when React runs effects twice, as it does in development.
  useEffect(() => {
    if (heldSince === null) return;
    const timerId = window.setTimeout(() => setHeldSince(null), SETTLE_MS);
    return () => window.clearTimeout(timerId);
  }, [heldSince]);

  const settled = () => {
    if (changedAt.current === null) return true;
    const since = Date.now() - changedAt.current;
    // A device clock that was set back must not leave the buttons dead.
    return since >= SETTLE_MS || since < 0;
  };

  // What it catches does nothing at all, so it does not take the keyboard away from where it is either.
  const cover = heldSince !== null
    ? <div className="do-now-shield" aria-hidden="true" onMouseDown={(event) => event.preventDefault()} />
    : null;
  return { settled, cover: area ? createPortal(cover, area) : cover };
}
