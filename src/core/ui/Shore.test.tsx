// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Shore } from './Shore';

let root: Root;
let room: number;
let resize: () => void;
const watched = vi.fn();
const stopped = vi.fn();
const shore = () => document.querySelector<HTMLElement>('.shore')!;
const shown = () => [shore().style.getPropertyValue('--room'), Boolean(shore().firstElementChild)];

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.stubGlobal('ResizeObserver', class {
    constructor(tell: () => void) {
      resize = tell;
    }
    observe = watched;
    disconnect = stopped;
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => room);
  room = 400;
  root = createRoot(document.body.appendChild(document.createElement('div')));
  act(() => root.render(<Shore isEmpty={false} />));
});
afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('is there at once, follows its room with the next frame and goes when there is none', () => {
  expect(shown()).toEqual(['400px', true]);
  expect(watched).toHaveBeenCalledWith(shore());
  room = 300;
  act(() => {
    resize();
    room = 290;
    resize();
  });
  // Not in the same frame, in which it was told.
  expect(shown()).toEqual(['400px', true]);
  act(() => vi.advanceTimersToNextFrame());
  expect(shown()).toEqual(['290px', true]);
  room = 40;
  act(resize);
  act(() => vi.advanceTimersToNextFrame());
  expect(shown()).toEqual(['40px', false]);
  act(resize);
  act(() => root.unmount());
  expect([stopped.mock.calls.length, vi.getTimerCount()]).toEqual([1, 0]);
});
