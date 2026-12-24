// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PomodoroProvider, usePomodoroContext } from '../PomodoroContext';
import { TimerOptions } from './TimerOptions';

vi.mock('../../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));

let host: HTMLElement;
let root: Root;
const Clock = () => <output>{usePomodoroContext().formattedTime}</output>;
const clock = () => host.querySelector('output')!.textContent;
const field = () => host.querySelector<HTMLInputElement>('input')!;
/** What the field shows after each letter, the way somebody types it. */
const type = (value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), value);
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  localStorage.clear();
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () =>
    root.render(
      <PomodoroProvider>
        <Clock />
        <TimerOptions />
      </PomodoroProvider>
    )
  );
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('lets somebody empty the field and type another length', async () => {
  await act(async () => field().focus());
  await type('2');
  expect(clock()).toBe('02:00');
  await type('');
  expect(field().value).toBe('');
  expect(clock()).toBe('25:00');
  await type(`${field().value}3`);
  await type(`${field().value}0`);
  expect(field().value).toBe('30');
  expect(clock()).toBe('30:00');
});

it('shows the usual length again when an empty field is left, and keeps every number between 1 and 90', async () => {
  await act(async () => field().focus());
  await type('');
  await act(async () => field().blur());
  expect(field().value).toBe('25');
  await type('500');
  expect(field().value).toBe('90');
  await type('0');
  expect(field().value).toBe('1');
});
