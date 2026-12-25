// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { House, Timer } from 'lucide-react';
import { saveAvatar } from '../core/avatar/Avatar';
import { setActiveUserScopeId } from '../core/storage/scope';
import { MobileDock } from './MobileDock';

const items = [
  { id: 'home', mobileLabel: 'Home', icon: House },
  { id: 'pomodoro', mobileLabel: 'Focus', icon: Timer }
] as const;
const photo = 'data:image/jpeg;base64,AAA=';
let host: HTMLElement;
let root: Root;
const onNavigate = vi.fn();

async function show(props: Partial<React.ComponentProps<typeof MobileDock>> = {}) {
  await act(async () => root.render(
    <MobileDock items={items} activeView="home" settingsLabel="Guest settings"
      onNavigate={onNavigate} {...props} />
  ));
  return host.querySelector<HTMLButtonElement>('button:last-child')!;
}

beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('div');
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  onNavigate.mockClear();
  setActiveUserScopeId(null);
  localStorage.clear();
  vi.unstubAllGlobals();
});

it('gives guests a neutral icon that opens settings', async () => {
  const profile = await show();
  expect(host.querySelectorAll('button')).toHaveLength(3);
  expect(profile.getAttribute('aria-label')).toBe('Guest settings');
  expect(profile.textContent).toBe('Guest');
  expect(profile.querySelector('.has-avatar')).toBeNull();
  await act(async () => profile.click());
  expect(onNavigate).toHaveBeenCalledExactlyOnceWith('settings');
});

it('shows the account picture, follows changes and drops it on sign-out', async () => {
  setActiveUserScopeId('alice');
  const signedIn = { accountId: 'alice', settingsLabel: 'Account settings' };
  const profile = await show(signedIn);
  expect(profile.getAttribute('aria-label')).toBe('Account settings');
  expect(profile.querySelector('.has-avatar svg')).not.toBeNull();
  await act(async () => saveAvatar('alice', photo));
  expect(profile.querySelector('img')?.getAttribute('src')).toBe(photo);
  await act(async () => setActiveUserScopeId(null));
  expect((await show()).querySelector('img')).toBeNull();
});

it('marks only the current page', async () => {
  const profile = await show({ activeView: 'settings' });
  expect([...host.querySelectorAll('[aria-current="page"]')]).toEqual([profile]);
});

it('shows the time left on the focus button only while the timer runs', async () => {
  await show({ timeLeft: '24:10' });
  const focus = () => host.querySelectorAll('button')[1];
  expect(focus().textContent).toBe('24:10');
  expect(focus().getAttribute('aria-label')).toBe('Focus, 24:10 left');
  await show();
  expect(focus().textContent).toBe('Focus');
  expect(focus().hasAttribute('aria-label')).toBe(false);
});

it('flags a failed sync on the account button only while it lasts', async () => {
  const signedIn = { accountId: 'alice', settingsLabel: 'Account settings' };
  let profile = await show({ ...signedIn, syncIssue: true });
  expect(profile.getAttribute('aria-label')).toBe('Account settings, sync issue');
  expect(host.querySelectorAll('.ws-mobile-tab-alert')).toHaveLength(1);
  profile = await show(signedIn);
  expect(profile.getAttribute('aria-label')).toBe('Account settings');
  expect(host.querySelector('.ws-mobile-tab-alert')).toBeNull();
});
