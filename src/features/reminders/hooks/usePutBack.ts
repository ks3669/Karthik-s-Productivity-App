import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import { placeAmong, wayBack } from '../../../domain/reminders/ownOrder';
import type { ReminderItem } from '../../../domain/reminders/types';
import type { useReminders } from './useReminders';

/** How often to look whether the saved list has it already, in milliseconds. */
const LOOK_EVERY = 50;

interface OnItsWay {
  reminder: ReminderItem;
  /** The ids of all reminders in the order they had when it was deleted. */
  before: string[];
}

const idsOf = (reminders: readonly ReminderItem[]) => reminders.map(({ id }) => id);

async function isSaved(id: string): Promise<boolean> {
  const saved = await localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
  return Array.isArray(saved) && saved.some((reminder) => reminder?.id === id);
}

/**
 * Takes a deletion back. The reminder stands in its old place at once. For somebody who is signed in
 * it is only really back when the server was asked, which takes a moment or fails, and until then
 * it can be seen but not pressed (`onItsWay`).
 */
export function usePutBack(saved: ReturnType<typeof useReminders>) {
  const [waiting, setWaiting] = useState<OnItsWay[]>([]);
  const { reminders, restoreFromTrash, reorderActiveReminders } = saved;
  const looks = useRef(new Set<number>());

  useEffect(() => {
    const running = looks.current;
    return () => running.forEach((look) => window.clearInterval(look));
  }, []);

  /** `before` is the order of the ids when it was deleted. False when it is gone for good. */
  const putBack = useCallback(
    async (reminder: ReminderItem, before: string[]): Promise<boolean> => {
      setWaiting((list) => [...list, { reminder, before }]);
      // It is saved before the page is told, and it is never told without the server. A change made
      // meanwhile would save the page's old list, without this reminder. So the page looks by itself.
      let told = false;
      const tellPage = async () => {
        const back = !told && (await isSaved(reminder.id));
        if (told || !back) return;
        told = true;
        window.dispatchEvent(new CustomEvent('playground:reminders-updated', { detail: { external: true } }));
      };
      const look = window.setInterval(() => void tellPage(), LOOK_EVERY);
      looks.current.add(look);
      // However this ends, what counts is whether the saved list has it.
      await restoreFromTrash(reminder.id).catch(() => undefined);
      window.clearInterval(look);
      looks.current.delete(look);
      await tellPage();
      if (!told) setWaiting((list) => list.filter((one) => one.reminder.id !== reminder.id));
      return told;
    },
    [restoreFromTrash]
  );

  // It comes back in front of all others. From there it goes to where it was, one after the other.
  useEffect(() => {
    const here = waiting.find(({ reminder }) => reminders.some(({ id }) => id === reminder.id));
    if (!here) return;
    const target = wayBack(here.reminder.id, here.before, idsOf(reminders));
    if (target) reorderActiveReminders(here.reminder.id, target);
    setWaiting((list) => list.filter((one) => one !== here));
  }, [waiting, reminders, reorderActiveReminders]);

  /** All reminders, with the ones that are on their way back already in their old place. */
  const shown = useMemo(
    () =>
      waiting.reduce((list, { reminder, before }) => {
        if (list.some(({ id }) => id === reminder.id)) return list;
        const place = placeAmong(reminder.id, before, idsOf(list));
        return [...list.slice(0, place), reminder, ...list.slice(place)];
      }, reminders),
    [waiting, reminders]
  );
  const onItsWay = useMemo(() => new Set(waiting.map(({ reminder }) => reminder.id)), [waiting]);

  return { putBack, shown, onItsWay };
}
