// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { WaitingWork } from './WaitingWork';

const now = vi.hoisted(() => ({ lost: false, waiting: false, openAuthModal: vi.fn() }));
vi.mock('../core/auth/AuthContext', () => ({ useAuth: () => ({ status: 'guest', openAuthModal: now.openAuthModal }) }));
vi.mock('../core/storage/accountStore', () => ({ takeLostWork: () => now.lost }));
vi.mock('../core/storage/leftovers', () => ({ hasWaitingWork: async () => now.waiting }));

let host: HTMLElement;
let root: Root;
const button = (name: string) =>
  [...host.querySelectorAll('button')].find((el) => (el.getAttribute('aria-label') ?? el.textContent) === name);
const press = (name: string) => act(async () => button(name)!.click());
const show = () => act(async () => root.render(<WaitingWork />));

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Object.assign(now, { lost: false, waiting: false });
  now.openAuthModal.mockClear();
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

it('says nothing when nothing waits', async () => {
  await show();
  expect(host.textContent).toBe('');
});

it('tells that changes wait on this device, and leads to the account', async () => {
  now.waiting = true;
  await show();
  expect(host.querySelector('[role="status"]')?.textContent).toContain('not uploaded yet. Sign in to it within 30 days');
  await press('Sign in');
  expect(now.openAuthModal).toHaveBeenCalledExactlyOnceWith('signin');
  await press('Dismiss');
  expect(host.textContent).toBe('');
});

it('says at once that the latest changes could not be saved', async () => {
  now.lost = true;
  now.waiting = true;
  await show();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('before its latest changes could be saved');
  // The other line comes after it.
  await press('Dismiss');
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.querySelector('[role="status"]')?.textContent).toContain('not uploaded yet');
});
