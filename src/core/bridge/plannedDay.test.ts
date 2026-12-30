// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../storage/scope';
import { forgetPlanned, plannedJustNow, rememberPlanned } from './plannedDay';

afterEach(() => {
  forgetPlanned();
  setActiveUserScopeId(null);
  vi.useRealTimers();
});

it('is remembered for a minute, until it was seen, and never for another account', () => {
  vi.useFakeTimers();
  expect(plannedJustNow()).toBeNull();
  rememberPlanned('mail', '2026-12-31');
  vi.advanceTimersByTime(59_000);
  expect(plannedJustNow()).toEqual({ id: 'mail', day: '2026-12-31' });
  vi.advanceTimersByTime(1000);
  expect(plannedJustNow()).toBeNull();
  rememberPlanned('mail', '2026-12-31');
  forgetPlanned();
  expect(plannedJustNow()).toBeNull();
  rememberPlanned('mail', '2026-12-31');
  setActiveUserScopeId('somebody-else');
  expect(plannedJustNow()).toBeNull();
});
