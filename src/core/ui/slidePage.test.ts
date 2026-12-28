// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { slidePage } from './slidePage';

let page: HTMLElement;
beforeEach(() => {
  vi.useFakeTimers();
  page = document.body.appendChild(document.createElement('div'));
  page.scrollTop = 900;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  page.remove();
});

it('comes to rest where it should, on a way that never turns back', () => {
  slidePage(page, () => 0);
  const way = [page.scrollTop];
  for (let i = 0; i < 25; i++) {
    vi.advanceTimersByTime(16);
    way.push(page.scrollTop);
  }
  expect(way).toEqual([...way].sort((a, b) => b - a));
  expect(new Set(way).size, 'it slides and does not jump').toBeGreaterThan(8);
  expect(page.scrollTop).toBe(0);
  page.scrollTop = 300;
  vi.advanceTimersByTime(1000);
  expect(page.scrollTop, 'after that the page is left alone').toBe(300);
});

it('goes on with a page that grows longer than usual, and then leaves it alone', () => {
  let end = 1000;
  let isOpening = true;
  slidePage(page, () => end, () => isOpening);
  vi.advanceTimersByTime(500);
  expect(page.scrollTop).toBe(1000);
  end = 1200;
  vi.advanceTimersByTime(32);
  expect(page.scrollTop).toBe(1200);
  isOpening = false;
  vi.advanceTimersByTime(32);
  end = 1500;
  vi.advanceTimersByTime(500);
  expect(page.scrollTop).toBe(1200);
});

it.each([
  ['a finger or the mouse', () => new Event('pointerdown')],
  ['the wheel', () => new Event('wheel')],
  ['a key that scrolls', () => new KeyboardEvent('keydown', { key: 'PageDown' })]
])('holds still at once for %s', (_, event) => {
  let isOpening = true;
  slidePage(page, () => 0, () => isOpening);
  vi.advanceTimersByTime(100);
  const here = page.scrollTop;
  expect(here).toBeGreaterThan(0);
  expect(here).toBeLessThan(900);
  window.dispatchEvent(event());
  vi.advanceTimersByTime(1000);
  expect(page.scrollTop).toBe(here);
  expect(page.style.overflowAnchor, 'the browser does not move it either while something opens').toBe('none');
  isOpening = false;
  vi.advanceTimersByTime(32);
  expect(page.style.overflowAnchor).toBe('');
});

it('goes on while somebody writes, and stops when it is called off', () => {
  const callOff = slidePage(page, () => 0);
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }));
  vi.advanceTimersByTime(100);
  const here = page.scrollTop;
  expect(here).toBeLessThan(900);
  callOff();
  expect(page.style.overflowAnchor).toBe('');
  vi.advanceTimersByTime(1000);
  expect(page.scrollTop).toBe(here);
});

it('is there at once for somebody who wants less movement', () => {
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  slidePage(page, () => 0);
  expect(page.scrollTop).toBe(0);
});

it('goes on when the arrows go from day to day and do not scroll', () => {
  slidePage(page, () => 0);
  const days = page.appendChild(document.createElement('button'));
  days.addEventListener('keydown', (event) => event.preventDefault());
  days.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true }));
  vi.advanceTimersByTime(1000);
  expect(page.scrollTop).toBe(0);
});

it('makes way for the next one, which keeps what it needs', () => {
  const callOff = slidePage(page, () => 0);
  vi.advanceTimersByTime(100);
  slidePage(page, () => 1500);
  callOff();
  expect(page.style.overflowAnchor).toBe('none');
  vi.advanceTimersByTime(1000);
  expect(page.scrollTop).toBe(1500);
  expect(page.style.overflowAnchor).toBe('');
});
