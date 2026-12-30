import { useEffect, useEffectEvent, type RefObject } from 'react';

/** From here to the edge of the screen a swipe belongs to the phone, which goes back with it. */
const EDGE = 24;
/** So far a finger has to go to the side, and so much further than up or down. */
const FAR = 48;
const FLAT = 1.8;
const LONGEST_MS = 700;

/** A week or a month is turned like a page: the finger pushes it away to one side. The buttons do the same. */
export function useSwipe(part: RefObject<HTMLElement | null>, isOn: boolean, onTurn: (way: -1 | 1) => void): void {
  const turn = useEffectEvent(onTurn);
  useEffect(() => {
    const page = part.current;
    if (!isOn || !page) return;
    let from: { x: number; y: number; at: number } | null = null;
    const begin = ({ touches, timeStamp }: TouchEvent) => {
      const [finger] = touches;
      const isMine = finger && touches.length === 1 && finger.clientX > EDGE && finger.clientX < window.innerWidth - EDGE;
      from = isMine ? { x: finger.clientX, y: finger.clientY, at: timeStamp } : null;
    };
    const end = ({ changedTouches, timeStamp }: TouchEvent) => {
      const [finger] = changedTouches;
      if (!from || !finger) return;
      const [x, y] = [finger.clientX - from.x, finger.clientY - from.y];
      const isSwipe = Math.abs(x) >= FAR && Math.abs(x) >= FLAT * Math.abs(y) && timeStamp - from.at <= LONGEST_MS;
      from = null;
      if (isSwipe) turn(x < 0 ? 1 : -1);
    };
    const cancel = () => {
      from = null;
    };
    // None of them stops anything, so the page still scrolls at once.
    page.addEventListener('touchstart', begin, { passive: true });
    page.addEventListener('touchend', end, { passive: true });
    page.addEventListener('touchcancel', cancel, { passive: true });
    return () => {
      page.removeEventListener('touchstart', begin);
      page.removeEventListener('touchend', end);
      page.removeEventListener('touchcancel', cancel);
    };
  }, [part, isOn]);
}
