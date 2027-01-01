// @vitest-environment jsdom
import React, { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { Choose } from './Choose';

const WAYS = [{ value: 'out', name: 'Money out' }, { value: 'in', name: 'Money in' }, { value: 'left', name: 'What is left' }] as const;
type Way = (typeof WAYS)[number]['value'];

let root: Root;
const heard = vi.fn();

function Page() {
  const [value, setValue] = useState<Way>('out');
  return <><Choose label="Follow" value={value} options={WAYS} onChange={(next) => { heard(next); setValue(next); }} /><button id="next">next</button></>;
}
const opener = () => document.querySelector<HTMLElement>('[aria-haspopup=listbox]')!;
const list = () => document.querySelector('[role=listbox]');
const at = () => document.activeElement?.textContent;
const key = (name: string) => act(async () => void document.activeElement!.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true })));

beforeEach(async () => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  heard.mockClear();
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<Page />));
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
});

it('opens on the chosen name, goes with the arrow keys and letters, and takes the choice with Enter', async () => {
  opener().focus();
  await key('ArrowDown');
  expect(at()).toBe('Money out');
  expect(list()?.querySelector('[aria-selected=true]')?.textContent).toBe('Money out');
  await key('ArrowDown');
  expect(at()).toBe('Money in');
  await key('End');
  await key('ArrowDown');
  expect(at()).toBe('What is left');
  await key('m');
  expect(at()).toBe('Money out');
  await key('m');
  expect(at()).toBe('Money in');
  await key('Enter');
  expect(heard).toHaveBeenCalledExactlyOnceWith('in');
  expect(list()).toBeNull();
  expect(document.activeElement).toBe(opener());
  expect(opener().getAttribute('aria-label')).toBe('Follow: Money in');
});

it('closes with Escape without a change, and keeps that key for itself', async () => {
  const outside = vi.fn();
  document.addEventListener('keydown', outside);
  await act(async () => opener().click());
  await key('ArrowDown');
  outside.mockClear();
  await key('Escape');
  document.removeEventListener('keydown', outside);
  expect(list()).toBeNull();
  expect(document.activeElement).toBe(opener());
  expect(heard).not.toHaveBeenCalled();
  expect(outside).not.toHaveBeenCalled();
});

it('closes when somebody presses or goes somewhere else, and says nothing when the same name is chosen again', async () => {
  await act(async () => opener().click());
  await act(async () => void document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })));
  expect(list()).toBeNull();
  await act(async () => opener().click());
  await act(async () => document.querySelector<HTMLElement>('#next')!.focus());
  expect(list()).toBeNull();
  await act(async () => opener().click());
  await act(async () => (list()!.querySelector('[aria-selected=true]') as HTMLElement).click());
  expect(list()).toBeNull();
  expect(heard).not.toHaveBeenCalled();
});
