// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { HoldToStart, NOT_HELD, type Holding } from './HoldToStart';

let root: ReturnType<typeof createRoot>;
let place: HTMLElement;
let frames: (() => void)[];
const told = vi.fn<(now: Holding) => void>();
const started = vi.fn();
/** Draws the next frame. The page keeps what it was given at first, as if it had no time to draw anew. */
const frame = () => act(() => frames.splice(0).forEach((run) => run()));
const finger = (type: string, clientX: number) =>
  act(() => {
    const event = new MouseEvent(type, { bubbles: true, button: 0, clientX, clientY: 20 });
    Object.defineProperty(event, 'isPrimary', { value: true });
    place.querySelector('button')!.dispatchEvent(event);
  });

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  frames = [];
  vi.stubGlobal('requestAnimationFrame', (run: () => void) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => {});
  place = document.body.appendChild(document.createElement('div'));
  root = createRoot(place);
  act(() => root.render(<HoldToStart lengths={[2, 5, 15, 25]} holding={NOT_HELD} onHolding={told} onStart={started} />));
  place.querySelector('button')!.getBoundingClientRect = () => new DOMRect(0, 0, 100, 40);
});
afterEach(() => {
  act(() => root.unmount());
  place.remove();
  vi.clearAllMocks();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('keeps in mind that the finger has left, also when the page is slow to draw', () => {
  finger('pointerdown', 50);
  vi.advanceTimersByTime(600);
  finger('pointermove', 300);
  frame();
  frame();
  expect(told).toHaveBeenLastCalledWith(expect.objectContaining({ isHeld: true, isOff: true, index: 1 }));
  finger('pointermove', 50);
  frame();
  expect(told).toHaveBeenLastCalledWith(expect.objectContaining({ isOff: false }));
  finger('pointermove', 300);
  finger('pointerup', 300);
  expect(started).not.toHaveBeenCalled();
});

it('is not held any more after it was let go, whatever frame still comes', () => {
  finger('pointerdown', 50);
  vi.advanceTimersByTime(1300);
  const late = [...frames];
  finger('pointerup', 50);
  expect(started).toHaveBeenCalledExactlyOnceWith(15);
  act(() => late.forEach((run) => run()));
  expect(told).toHaveBeenLastCalledWith(NOT_HELD);
});
