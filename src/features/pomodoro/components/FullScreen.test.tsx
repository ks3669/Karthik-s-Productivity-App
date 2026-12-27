// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { FullScreen } from './FullScreen';

let host: HTMLElement;
let root: Root;
let shown: Element | null;
const can = (name: string, value: unknown) => Object.defineProperty(document, name, { configurable: true, value });
const changed = () => act(() => { document.dispatchEvent(new Event('fullscreenchange')); });
const button = () => host.querySelector('button');

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  shown = null;
  Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => shown });
  can('fullscreenEnabled', true);
  can('exitFullscreen', vi.fn(async () => { shown = null; }));
  document.documentElement.requestFullscreen = vi.fn(async () => { shown = document.documentElement; });
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  for (const name of ['fullscreenElement', 'fullscreenEnabled', 'exitFullscreen']) Reflect.deleteProperty(document, name);
  Reflect.deleteProperty(document.documentElement, 'requestFullscreen');
  vi.unstubAllGlobals();
});

it('takes the whole screen, gives it back, and says which of the two it does', () => {
  act(() => root.render(<FullScreen />));
  expect(button()!.getAttribute('aria-label')).toBe('Full screen');
  act(() => button()!.click());
  changed();
  expect(button()!.getAttribute('aria-label')).toBe('Leave full screen');
  act(() => button()!.click());
  changed();
  expect(button()!.getAttribute('aria-label')).toBe('Full screen');
});

it('gives the screen back when the page is left', () => {
  act(() => root.render(<FullScreen />));
  act(() => button()!.click());
  act(() => root.render(null));
  expect(document.exitFullscreen).toHaveBeenCalledOnce();
});

it('stays as it is when the browser says no', async () => {
  document.documentElement.requestFullscreen = vi.fn(async () => { throw new TypeError('Not allowed'); });
  act(() => root.render(<FullScreen />));
  await act(async () => button()!.click());
  expect(button()!.getAttribute('aria-label')).toBe('Full screen');
});

it('is left out where the browser cannot do it, as on an iPhone', () => {
  can('fullscreenEnabled', false);
  act(() => root.render(<FullScreen />));
  expect(button()).toBeNull();
});
