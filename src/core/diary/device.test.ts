// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { forgetAccount, tidyDevice } from '../storage/leftovers';
import { setActiveUserScopeId } from '../storage/scope';
import { diaryOwners, isRefusedHere, refuseHere, slotName, slotNames, store } from './device';

const DAY = 24 * 3_600_000;
const waiting = () => [slotNames('ann').length, slotNames('ben').length];

beforeEach(() => {
  vi.useFakeTimers({ now: new Date(2027, 0, 5) });
  vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon');
  localStorage.clear();
  for (const uid of ['ann', 'ben']) {
    store(slotName(uid, 'visit1', 0), 'encrypted lines');
    refuseHere(uid, true);
  }
});
afterEach(() => {
  setActiveUserScopeId(null);
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

it('keeps the lines of each account apart', () => {
  store(slotName('ann', 'visit1', 1), 'more');
  expect([diaryOwners().sort(), waiting()]).toEqual([['ann', 'ann', 'ben'], [2, 1]]);
  refuseHere('ann', false);
  expect([isRefusedHere('ann'), isRefusedHere('ben')]).toEqual([false, true]);
});

it('goes with everything else when an account is deleted', async () => {
  await forgetAccount('ann');
  expect([waiting(), isRefusedHere('ann'), isRefusedHere('ben')]).toEqual([[0, 1], false, true]);
});

it('waits 30 days for somebody who left, like their other work', async () => {
  setActiveUserScopeId('ben');
  await tidyDevice('ben');
  vi.setSystemTime(Date.now() + 29 * DAY);
  await tidyDevice('ben');
  expect(waiting()).toEqual([1, 1]);
  vi.setSystemTime(Date.now() + 2 * DAY);
  await tidyDevice('ben');
  expect([waiting(), isRefusedHere('ann'), isRefusedHere('ben')]).toEqual([[0, 1], false, true]);
});

it('works in a browser that lets nobody store anything', () => {
  vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new Error('blocked'); });
  store(slotName('ann', 'visit1', 0), 'more');
  refuseHere('ann', true);
  expect([diaryOwners(), slotNames('ann'), isRefusedHere('ann')]).toEqual([[], [], false]);
  vi.restoreAllMocks();
});
