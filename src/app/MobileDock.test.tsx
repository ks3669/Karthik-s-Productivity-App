// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { House, Timer } from 'lucide-react';
import { MobileDock } from './MobileDock';

const items = [
  { id: 'home', mobileLabel: 'Home', icon: House },
  { id: 'pomodoro', mobileLabel: 'Focus', icon: Timer }
] as const;
let host: HTMLElement;
let root: Root;
const onNavigate = vi.fn();

async function show(props: Partial<React.ComponentProps<typeof MobileDock>> = {}) {
  await act(async () => root.render(
    <MobileDock items={items} activeView="home" onNavigate={onNavigate} {...props} />
  ));
  return [...host.querySelectorAll('button')];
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
  vi.unstubAllGlobals();
});

it('has one button for each place, and leads there', async () => {
  const [home, focus, other] = await show();
  expect([home!.textContent, focus!.textContent, other]).toEqual(['Home', 'Focus', undefined]);
  await act(async () => focus!.click());
  expect(onNavigate).toHaveBeenCalledExactlyOnceWith('pomodoro');
});

it('marks only the current page, and none of them while the account is open', async () => {
  const current = () => [...host.querySelectorAll('[aria-current="page"]')];
  const [, focus] = await show({ activeView: 'pomodoro' });
  expect(current()).toEqual([focus]);
  await show({ activeView: 'settings' });
  expect(current()).toEqual([]);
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

it('leads to the account on Home while a sync has failed, and says so', async () => {
  const dots = () => host.querySelectorAll('.ws-alert-dot').length;
  let [home] = await show({ activeView: 'pomodoro', syncIssue: true });
  expect([home!.getAttribute('aria-label'), dots()]).toEqual(['Home, sync issue', 1]);
  // On Home itself the button of the account has the dot.
  [home] = await show({ syncIssue: true });
  expect([home!.hasAttribute('aria-label'), dots()]).toEqual([false, 0]);
  [home] = await show({ activeView: 'pomodoro' });
  expect([home!.hasAttribute('aria-label'), dots()]).toEqual([false, 0]);
});
