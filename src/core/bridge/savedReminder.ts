import { withDay } from '../../domain/reminders/choosing';
import { isSchedulePostponed } from '../../domain/reminders/overdue';
import type { ReminderItem, TrashedReminderItem } from '../../domain/reminders/types';
import { recordBroughtBack, recordRemovedInNote, recordSavedChange } from '../diary/bridge';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { getActiveUserScopeId } from '../storage/scope';
import { executeConfirmedRestore } from '../storage/trashSync';
import { localBridgeFetch } from './localBridge';

// Changes to one saved reminder, for a page that does not have the list of reminders.

async function savedList<T>(key: string): Promise<T[]> {
  const saved = await localStore.get<T[]>(key, []);
  return Array.isArray(saved) ? saved : [];
}

/** Every part of the app that shows reminders reads them again. */
function tell(reminders: ReminderItem[]) {
  window.dispatchEvent(new CustomEvent('playground:reminders-updated', { detail: { external: true } }));
  void localBridgeFetch('/api/reminders', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reminders })
  });
}

/** Changes one reminder. Returns how it was and how it is, or nothing when it is not there any more. */
export async function changeReminder(id: string, change: (reminder: ReminderItem) => ReminderItem) {
  recordSavedChange(id, change, 'note');
  const owner = getActiveUserScopeId();
  const list = await savedList<ReminderItem>(STORAGE_KEYS.REMINDERS);
  const was = list.find((one) => one?.id === id);
  // Whoever signed in while this was read must not get the list of the one before.
  if (!was || owner !== getActiveUserScopeId()) return undefined;
  const is = { ...change(was), updatedAt: Date.now() };
  const reminders = list.map((one) => (one === was ? is : one));
  await localStore.change(STORAGE_KEYS.REMINDERS, { items: list }, { items: reminders });
  tell(reminders);
  return { was, is };
}

/** Puts a reminder on another day, the way the list of reminders does it. */
export function putOnDay(id: string, day: string, now: Date) {
  return changeReminder(id, (one) => {
    const schedule = withDay(one.schedule, day, now);
    const isLater = isSchedulePostponed(one.schedule, schedule);
    return {
      ...one,
      schedule,
      ...(isLater ? { postponeCount: (one.postponeCount ?? 0) + 1, lastPostponedAt: now.getTime() } : {})
    };
  });
}

/** Moves a reminder to the Recycle Bin. Returns it, or nothing when it is not there any more. */
export async function removeReminder(id: string): Promise<ReminderItem | undefined> {
  recordRemovedInNote(id);
  const owner = getActiveUserScopeId();
  const [list, bin] = await Promise.all([
    savedList<ReminderItem>(STORAGE_KEYS.REMINDERS),
    savedList<TrashedReminderItem>(STORAGE_KEYS.REMINDERS_TRASH)
  ]);
  const was = list.find((one) => one?.id === id);
  if (!was || owner !== getActiveUserScopeId()) return undefined;
  const reminders = list.filter((one) => one !== was);
  const inBin = [{ ...was, deletedAt: Date.now() }, ...bin.filter((one) => one?.id !== id)];
  await localStore.change(STORAGE_KEYS.REMINDERS, { items: list, bin }, { items: reminders, bin: inBin });
  tell(reminders);
  return was;
}

/** Takes a reminder out of the Recycle Bin again. False when it was deleted for good on another device. */
export async function bringBackReminder(id: string): Promise<boolean> {
  recordBroughtBack(id);
  await executeConfirmedRestore<ReminderItem, TrashedReminderItem>({
    id,
    activeKey: STORAGE_KEYS.REMINDERS,
    trashKey: STORAGE_KEYS.REMINDERS_TRASH,
    toActiveItem: ({ deletedAt: _, purged: _p, purgedAt: _at, ...reminder }, now) => ({ ...reminder, updatedAt: now })
  });
  return (await savedList<ReminderItem>(STORAGE_KEYS.REMINDERS)).some((one) => one?.id === id);
}
