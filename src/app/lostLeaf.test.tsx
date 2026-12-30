// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { App } from '../App';
import { STORAGE_KEYS } from '../core/storage/keys';
import { setActiveUserScopeId } from '../core/storage/scope';
import { theWord } from '../core/ui/useSay';
import { LEAVES } from './prefetch';

const SORRY = 'That did not open. Check your connection and try again.';
let root: Root;
const passTime = (ms = 60) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const press = async (part: string) => {
  await act(async () => document.querySelector<HTMLElement>(part)!.click());
  await passTime();
};

beforeEach(async () => {
  vi.useFakeTimers({ now: new Date(2026, 11, 30, 9, 15) });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
  vi.stubGlobal('fetch', vi.fn(async () => new Response('{}', { status: 401 })));
  vi.spyOn(console, 'error').mockImplementation(() => {});
  Element.prototype.scrollTo ??= () => {};
  window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify([
    { id: 'cake', title: 'Pick up cake', tag: 'General', completed: false, subReminders: [], schedule: { date: '2026-12-30', time: null, repeat: 'none' } }
  ]));
  window.history.replaceState(null, '', '/');
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(<App />));
  await passTime(200);
});
afterEach(async () => {
  await passTime(500);
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  act(() => setActiveUserScopeId('nobody'));
  act(() => setActiveUserScopeId(null));
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  ['today', '.home-count', '.today'],
  ['start', '.home-start', '.start-page']
] as const)('goes back to Home when the file of %s got lost, and the next press asks for it again', async (kind, button, inside) => {
  vi.spyOn(LEAVES, kind).mockRejectedValueOnce(new Error('Failed to fetch dynamically imported module'));
  await press(button);
  await passTime(500);
  expect([theWord.now()?.words, document.querySelector('.leaf-place, .start-page')]).toEqual([SORRY, null]);
  expect(document.querySelector('.ws-stage-body')!.hasAttribute('inert')).toBe(false);
  expect(document.querySelector('.home h1')).not.toBeNull();

  await press(button);
  await vi.waitFor(() => expect(document.querySelector(inside)).not.toBeNull());
});
