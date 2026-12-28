// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Shore } from './Shore';

let root: Root;
let box: HTMLElement;
let height: number;
let tell: () => void;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class {
    constructor(told: () => void) { tell = told; }
    observe() {}
    disconnect() {}
  });
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockImplementation(() => height);
  height = 500;
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
  act(() => root.render(<Shore isEmpty={false} />));
});
afterEach(() => {
  act(() => root.unmount());
  box.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const room = () => box.querySelector<HTMLElement>('.shore')!.style.getPropertyValue('--room');

it('has its new height before the browser paints, and not one frame later', () => {
  expect(room()).toBe('500px');
  // No `act` around it: that would wait for what is drawn later as well.
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', false);
  height = 300;
  tell();
  expect(room()).toBe('300px');
  expect(box.querySelector('.sky')).not.toBeNull();
  height = 150;
  tell();
  expect(box.querySelector('.sky'), 'with little room there is no picture').toBeNull();
});
