import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import { HOLD_AT, heldFor } from '../focusTask';

/** So far beside the button a finger may slip, in pixels. Further away it means "no". */
const SLIP = 18;
const LONGEST = HOLD_AT[HOLD_AT.length - 1];

export interface Holding {
  /** Which length it is now. */
  index: number;
  /** How far the ring is, from 0 to 1. */
  part: number;
  isHeld: boolean;
  /** The finger has left the button. Letting go there starts nothing. */
  isOff: boolean;
}

export const NOT_HELD: Holding = { index: 0, part: 0, isHeld: false, isOff: false };

interface HoldToStartProps {
  /** In minutes, the shortest first. */
  lengths: number[];
  holding: Holding;
  onHolding: (now: Holding) => void;
  onStart: (minutes: number) => void;
}

/**
 * One button for four lengths. A press starts the shortest, and the longer it is held the longer the round
 * gets. With the keyboard the arrows choose the length and Enter starts it, so nobody has to hold anything.
 */
export function HoldToStart({ lengths, holding, onHolding, onStart }: HoldToStartProps) {
  const button = useRef<HTMLButtonElement>(null);
  const since = useRef<number | null>(null);
  const [isDown, setIsDown] = useState(false);
  const isOff = useRef(false);
  const latest = useRef(onHolding);
  latest.current = onHolding;

  useEffect(() => {
    if (!isDown) return;
    let frame = 0;
    const grow = () => {
      // Let go between two frames. A frame that comes after it must not say that it is still held.
      if (since.current === null) return;
      const ms = Date.now() - since.current;
      // The finger is asked for in the ref: a frame can come before the page was drawn with what it did last.
      latest.current({ isHeld: true, isOff: isOff.current, index: heldFor(ms), part: Math.min(1, ms / LONGEST) });
      frame = requestAnimationFrame(grow);
    };
    frame = requestAnimationFrame(grow);
    return () => cancelAnimationFrame(frame);
  }, [isDown]);

  const isBeside = ({ clientX, clientY }: PointerEvent) => {
    const box = button.current!.getBoundingClientRect();
    return clientX < box.left - SLIP || clientX > box.right + SLIP || clientY < box.top - SLIP || clientY > box.bottom + SLIP;
  };
  const letGo = () => {
    since.current = null;
    setIsDown(false);
    onHolding(NOT_HELD);
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || !event.isPrimary) return;
    // Without this the finger could leave the button and nobody would hear of it.
    event.currentTarget.setPointerCapture?.(event.pointerId);
    since.current = Date.now();
    isOff.current = false;
    onHolding({ ...NOT_HELD, isHeld: true });
    setIsDown(true);
  };
  const onPointerMove = (event: PointerEvent) => {
    if (since.current !== null) isOff.current = isBeside(event);
  };
  const onPointerUp = (event: PointerEvent) => {
    if (since.current === null) return;
    const minutes = lengths[heldFor(Date.now() - since.current)];
    const isBesideIt = isBeside(event);
    letGo();
    if (!isBesideIt) onStart(minutes);
  };
  const onKeyDown = (event: KeyboardEvent) => {
    // Enter is still down from "Focus" on the page. That was not meant for this button.
    if (event.key === 'Enter' && event.repeat) event.preventDefault();
    const step = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const index = Math.min(lengths.length - 1, Math.max(0, holding.index + step));
    onHolding({ ...NOT_HELD, index, part: HOLD_AT[index] / LONGEST });
  };

  return (
    <button
      ref={button}
      type="button"
      className="btn btn-primary focus-hold"
      aria-describedby="focus-hold-hint"
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={letGo}
      onContextMenu={(event) => event.preventDefault()}
      onKeyDown={onKeyDown}
      // A press with a finger or a mouse was counted when it let go. This is Enter, Space or a screen reader.
      onClick={({ detail }) => detail === 0 && onStart(lengths[holding.index])}
    >
      {holding.isHeld ? 'Hold to start' : holding.index > 0 ? `Start ${lengths[holding.index]} minutes` : 'Hold to start'}
    </button>
  );
}
