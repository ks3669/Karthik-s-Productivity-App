// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { getScopedStorageKey, setActiveUserScopeId } from '../../core/storage/scope';
import { theWord } from '../../core/ui/useSay';
import { HomePage } from './HomePage';

vi.mock('../../core/auth/AuthContext', async (original) => ({
  ...(await original<typeof import('../../core/auth/AuthContext')>()),
  useAuth: () => ({ user: null, status: 'guest' })
}));

let root: Root;
const passTime = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const save = (account: string, title: string) =>
  window.localStorage.setItem(
    getScopedStorageKey(STORAGE_KEYS.REMINDERS, account),
    JSON.stringify([{ id: title, title, tag: 'General', completed: false, subReminders: [], schedule: { date: '2026-12-22', time: null, repeat: 'none' } }])
  );
const press = (name: string) =>
  act(async () => [...document.querySelectorAll('button')].find((one) => one.textContent === name)!.click());

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.useFakeTimers();
  vi.setSystemTime(new Date(2026, 11, 23, 10, 15));
  window.localStorage.clear();
  save('account-a', 'Water the plants');
  save('account-b', 'Pay the rent');
  setActiveUserScopeId('account-a');
  root = createRoot(document.body.appendChild(document.createElement('div')));
  await act(async () => root.render(<HomePage prefetchService={vi.fn()} onSelect={vi.fn()} onOpenPalette={vi.fn()} />));
  await passTime(400);
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  setActiveUserScopeId(null);
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('shows another account its own page from the first moment, and nothing of the one before', async () => {
  const title = () => document.querySelector('.do-now-title')?.textContent;
  const field = () => document.querySelector<HTMLInputElement>('.universal-search-input')!;
  expect(title()).toBe('Water the plants');
  await press('Start 2 minutes');
  expect(document.querySelector('[role="timer"]')).not.toBeNull();
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(), 'my secret plan');
    field().dispatchEvent(new Event('input', { bubbles: true }));
  });
  expect(document.body.textContent).toContain('Remind me: My secret plan');

  // Looked at right away, before anything of the new account was read from the storage.
  act(() => setActiveUserScopeId('account-b'));
  expect(title()).toBe('Pay the rent');
  expect(document.querySelector('[role="timer"]')).toBeNull();
  expect(field().value).toBe('');
  for (const words of ['Water the plants', 'secret plan']) expect(document.body.textContent).not.toContain(words);

  await passTime(1000);
  await press('Already done');
  expect(theWord.now()!.words).toBe('Done: Pay the rent');
  await passTime(0);
  const saved = (account: string) => JSON.parse(window.localStorage.getItem(getScopedStorageKey(STORAGE_KEYS.REMINDERS, account))!);
  expect([saved('account-a')[0].completed, saved('account-b')[0].completed]).toEqual([false, true]);
});

it('stays up when an entry of the saved list is empty, and still shows what is for today', async () => {
  vi.spyOn(console, 'error').mockImplementation(() => {});
  const list = [null, 7, { id: 'x', title: 'Pay the rent', completed: false, tag: 'Today' }];
  window.localStorage.setItem(getScopedStorageKey(STORAGE_KEYS.REMINDERS, 'account-c'), JSON.stringify(list));
  act(() => setActiveUserScopeId('account-c'));
  await passTime(400);
  expect(document.querySelector('.home-greeting')).not.toBeNull();
  expect(document.querySelector('.briefing-card')!.textContent).toContain('Pay the rent');
  vi.restoreAllMocks();
});
