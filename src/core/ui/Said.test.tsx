// @vitest-environment jsdom
import React, { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../storage/scope';
import { Said } from './Said';
import { useSay, type SayOptions } from './useSay';

let host: HTMLElement;
let root: Root;
let say: (words: string, options?: SayOptions) => void;

function Page() {
  say = useSay();
  return <button type="button">Tick</button>;
}
const show = (children: ReactNode) => act(async () => root.render(children));
const tell = (words: string, options?: SayOptions) => act(async () => say(words, options));
const line = () => host.querySelector('[role="status"]')!;
const button = (name: string) => [...host.querySelectorAll('button')].find((el) => el.textContent === name);
const press = (name: string) => act(async () => button(name)!.click());
const wait = (ms: number) => act(async () => vi.advanceTimersByTime(ms));
/** Presses Cmd+Z and says if the line took it. */
const undoKey = async (target: EventTarget = document.body) => {
  const event = new KeyboardEvent('keydown', { key: 'z', metaKey: true, bubbles: true, cancelable: true });
  await act(async () => target.dispatchEvent(event));
  return event.defaultPrevented;
};
/** The frame with its line stays, the page in it changes. */
const showPage = (page: ReactNode) => show(<>{page}<Said /></>);

beforeEach(async () => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await showPage(<Page />);
});

afterEach(async () => {
  await act(async () => root.unmount());
  setActiveUserScopeId(null);
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('is there before the first word, so a screen reader hears it, and goes by itself', async () => {
  expect(line().textContent).toBe('');
  await tell('Back in the list');
  expect(line().textContent).toBe('Back in the list');
  await wait(2500);
  expect(line().textContent).toBe('Back in the list');
  await wait(100);
  expect(line().querySelector('.said')?.hasAttribute('inert')).toBe(true);
  await wait(300);
  expect(line().textContent).toBe('');
});

it('stays longer when there is something to press', async () => {
  await tell('Moved to tomorrow', { undo: vi.fn() });
  await wait(5100);
  expect(button('Undo')).toBeDefined();
  await wait(500);
  await wait(300);
  expect(button('Undo')).toBeUndefined();

  await tell('Added', { also: { label: 'Show it', run: vi.fn() } });
  await wait(8900);
  expect(button('Show it')).toBeDefined();
  await wait(500);
  await wait(300);
  expect(line().textContent).toBe('');
});

it('waits as long as the keyboard is on it', async () => {
  await tell('Moved to tomorrow', { undo: vi.fn() });
  await act(async () => button('Undo')!.focus());
  await wait(60_000);
  expect(button('Undo')).toBeDefined();
  await act(async () => button('Tick')!.focus());
  await wait(5300);
  await wait(300);
  expect(line().textContent).toBe('');
});

it('waits as long as the mouse is on it, and stays when only the mouse goes away', async () => {
  const mouse = (type: string) => act(async () => {
    const event = new MouseEvent(type, { bubbles: true, relatedTarget: document.body });
    line().querySelector('.said')!.dispatchEvent(Object.assign(event, { pointerType: 'mouse' }));
  });
  await tell('Moved to tomorrow', { undo: vi.fn() });
  await mouse('pointerover');
  await wait(60_000);
  expect(button('Undo')).toBeDefined();
  await act(async () => button('Undo')!.focus());
  await mouse('pointerout');
  await wait(60_000);
  expect(button('Undo')).toBeDefined();
  await act(async () => button('Undo')!.blur());
  await wait(5300);
  await wait(300);
  expect(line().textContent).toBe('');
});

it('takes back once, and gives the keyboard back', async () => {
  const undo = vi.fn();
  await act(async () => button('Tick')!.focus());
  await tell('Moved to tomorrow', { undo });
  await act(async () => button('Undo')!.focus());
  await press('Undo');
  expect(undo).toHaveBeenCalledOnce();
  expect(line().textContent).toBe('');
  expect(document.activeElement).toBe(button('Tick'));
});

it('a new word takes the place of the old one, with a time and an Undo of its own', async () => {
  const [first, second] = [vi.fn(), vi.fn()];
  await tell('Moved to tomorrow', { undo: first });
  await wait(5000);
  await tell('Moved to Friday', { undo: second });
  await wait(5000);
  expect(line().querySelector('.said-words')?.textContent).toBe('Moved to Friday');
  await press('Undo');
  expect([first.mock.calls.length, second.mock.calls.length]).toEqual([0, 1]);
});

it('keeps the words but not the buttons when the page that said it is gone', async () => {
  const undo = vi.fn();
  await tell('Moved to the Recycle Bin', { undo, also: { label: 'Show it', run: vi.fn() } });
  await showPage(null);
  expect(line().textContent).toBe('Moved to the Recycle Bin');
  await undoKey();
  expect(undo).not.toHaveBeenCalled();
});

it('speaks in the window that is open, and goes on in the page when that closes', async () => {
  const frame = (inWindow: ReactNode) => show(<><Page /><Said /><div role="dialog">{inWindow}</div></>);
  const lines = () => [...host.querySelectorAll('[role="status"]')].map((el) => el.textContent);
  await frame(null);
  await tell('Moved to tomorrow', { undo: vi.fn() });
  await frame(<Said />);
  // What the page said before stays where it was.
  expect(lines()).toEqual(['Moved to tomorrowUndo', '']);

  const undo = vi.fn();
  await tell('Moved to Friday', { undo });
  expect(lines()).toEqual(['', 'Moved to FridayUndo']);
  await frame(null);
  expect(lines()).toEqual(['Moved to FridayUndo']);
  await press('Undo');
  expect(undo).toHaveBeenCalledOnce();
});

it('speaks in the window that is open also when that was there first', async () => {
  await show(<><Page /><div role="dialog"><Said /></div><Said /></>);
  await tell('Copied');
  expect(host.querySelector('[role="dialog"]')?.textContent).toBe('Copied');
});

it('says nothing about one account to the next', async () => {
  await tell('Moved to the Recycle Bin: Call the lawyer', { undo: vi.fn() });
  await act(async () => setActiveUserScopeId('somebody-else'));
  expect(line().textContent).toBe('');
});

it('takes back with the keys for it, but never while somebody is typing', async () => {
  const undo = vi.fn();
  const field = document.createElement('input');
  document.body.append(field);
  await tell('Moved to tomorrow', { undo });
  field.focus();
  expect(await undoKey(field)).toBe(false);
  expect(undo).not.toHaveBeenCalled();
  field.blur();
  expect(await undoKey()).toBe(true);
  expect(undo).toHaveBeenCalledOnce();
  // There is nothing more to take back, so the keys do what they always do.
  expect(await undoKey()).toBe(false);
});
