// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SmartSearchStatus } from './SmartSearchStatus';
import type { SmartSearchPhase } from './smartSearchPhase';

const host = document.createElement('div');
const onEnable = vi.fn();
const onDecline = vi.fn();
let root: ReturnType<typeof createRoot>;
const show = (phase: SmartSearchPhase) =>
  act(async () => root.render(<SmartSearchStatus phase={phase} onEnable={onEnable} onDecline={onDecline} />));

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  vi.clearAllMocks();
  vi.useRealTimers();
});

it('says who reads what before it asks, and takes a no as easily as a yes', async () => {
  await show({ kind: 'ask' });
  expect(host.textContent).toContain('our own server reads your notes, reminders and searches');
  expect(host.textContent).toContain('turn it off in Settings');
  const [yes, no] = host.querySelectorAll('button');
  expect([yes.textContent, no.textContent]).toEqual(['Turn on', 'No thanks']);
  expect(yes.className).toBe(no.className);
  no.click();
  expect([onEnable, onDecline].map((action) => action.mock.calls.length)).toEqual([0, 1]);
  yes.click();
  expect([onEnable, onDecline].map((action) => action.mock.calls.length)).toEqual([1, 1]);
});

it('says until when it rests, in local time', async () => {
  vi.useFakeTimers({ now: Date.UTC(2027, 0, 5, 20) });
  await show({ kind: 'resting' });
  const midnight = new Date(Date.UTC(2027, 0, 6)).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  expect(host.textContent).toBe(`Smart search rests until ${midnight}. Exact word search still works.`);
  expect(host.querySelector('button')).toBeNull();
});
