// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReminderItem, ReminderSchedule, TrashedReminderItem } from '../../domain/reminders/types';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { setActiveUserScopeId } from '../storage/scope';
import { bringBackReminder, changeReminder, putOnDay, removeReminder } from './savedReminder';

vi.mock('./localBridge', () => ({ localBridgeFetch: vi.fn() }));

const on = (date: string, time: string | null = null): ReminderSchedule =>
  ({ date, time, repeat: 'none', weeklyDays: [], customEvery: 2, customUnit: 'days' });
const soil: ReminderItem = {
  id: 'soil', title: 'Buy soil', tag: 'Today', completed: false, createdAt: 1, updatedAt: 1,
  schedule: on('2026-12-24', '10:00'), subReminders: [], sourceNoteId: '1', sourceNoteTitle: 'Garden'
};
const pots: ReminderItem = { ...soil, id: 'pots', title: 'Buy pots', schedule: null };
const NOW = new Date(2026, 11, 23, 9);

const saved = () => localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
const bin = () => localStore.get<TrashedReminderItem[]>(STORAGE_KEYS.REMINDERS_TRASH, []);
const told = vi.fn();

beforeEach(async () => {
  localStorage.clear();
  setActiveUserScopeId(null);
  await localStore.set(STORAGE_KEYS.REMINDERS, [pots, soil]);
  told.mockClear();
  window.addEventListener('playground:reminders-updated', told);
});
afterEach(() => {
  window.removeEventListener('playground:reminders-updated', told);
  setActiveUserScopeId(null);
});

describe('one saved reminder, changed from another page', () => {
  it('goes to another day with everything else it had, and being put off is counted', async () => {
    await putOnDay('soil', '2026-12-26', NOW);
    const [first, second] = await saved();
    expect(first).toEqual(pots);
    expect(second).toEqual({
      ...soil, schedule: on('2026-12-26', '10:00'), postponeCount: 1, lastPostponedAt: NOW.getTime(),
      updatedAt: expect.any(Number)
    });
    expect(second.updatedAt).toBeGreaterThan(1);
    expect(told).toHaveBeenCalledOnce();
  });

  it('gets its first day, or an earlier one, without being called late', async () => {
    await putOnDay('pots', '2026-12-26', NOW);
    await putOnDay('soil', '2026-12-23', NOW);
    const [first, second] = await saved();
    expect(first.schedule?.date).toBe('2026-12-26');
    expect(second.schedule).toEqual(on('2026-12-23', '10:00'));
    expect([first, second].some((one) => 'postponeCount' in one)).toBe(false);
  });

  it('is moved to the Recycle Bin and comes back as it was', async () => {
    expect(await removeReminder('soil')).toEqual(soil);
    expect(await saved()).toEqual([pots]);
    expect(await bin()).toEqual([{ ...soil, deletedAt: expect.any(Number) }]);

    expect(await bringBackReminder('soil')).toBe(true);
    expect(await saved()).toEqual([{ ...soil, updatedAt: expect.any(Number) }, pots]);
    expect(await bin()).toEqual([]);
  });

  it('does not come back when it was deleted for good on another device', async () => {
    await removeReminder('soil');
    await localStore.set(STORAGE_KEYS.REMINDERS_TRASH, []);
    expect(await bringBackReminder('soil')).toBe(false);
    expect(await saved()).toEqual([pots]);
  });

  it('changes nothing when the reminder is gone', async () => {
    expect(await putOnDay('other', '2026-12-26', NOW)).toBeUndefined();
    expect(await removeReminder('other')).toBeUndefined();
    expect(await saved()).toEqual([pots, soil]);
    expect(await bin()).toEqual([]);
    expect(told).not.toHaveBeenCalled();
  });

  it('never writes the list of one account into the next one', async () => {
    const changes = [changeReminder('soil', (one) => ({ ...one, title: 'Other' })), removeReminder('pots')];
    setActiveUserScopeId('somebody-else');
    expect(await Promise.all(changes)).toEqual([undefined, undefined]);
    expect(await saved()).toEqual([]);
    expect(await bin()).toEqual([]);
    setActiveUserScopeId(null);
    expect(await saved()).toEqual([pots, soil]);
  });
});
