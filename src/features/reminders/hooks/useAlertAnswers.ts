import { useMemo } from 'react';
import { localBridgeFetch } from '../../../core/bridge/localBridge';
import { recordSavedChange } from '../../../core/diary/bridge';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import { useSay } from '../../../core/ui/useSay';
import { computeNextOccurrence } from '../../../domain/reminders/occurrence';
import { comesBackWords, movedWords } from '../../../domain/reminders/saidWords';
import type { ReminderItem } from '../../../domain/reminders/types';

const NOT_SAVED = 'That could not be saved. It is still open';

async function savedReminders(): Promise<ReminderItem[]> {
  const saved = await localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
  return Array.isArray(saved) ? saved : [];
}

const savedOne = async (id: string) => (await savedReminders()).find((one) => one?.id === id);

/**
 * Changes one saved reminder and tells the page that shows the list, if one is open. Returns how it
 * was, or nothing when it is not there any more. Then nothing is written.
 */
async function changeSaved(
  id: string,
  change: (reminder: ReminderItem) => ReminderItem
): Promise<ReminderItem | undefined> {
  recordSavedChange(id, change, 'alert');
  const owner = getActiveUserScopeId();
  const list = await savedReminders();
  const was = list.find((one) => one?.id === id);
  // Whoever signed in while this was read must not get the list of the one before.
  if (!was || owner !== getActiveUserScopeId()) return undefined;
  const reminders = list.map((one) => (one === was ? change(was) : one));
  await localStore.change(STORAGE_KEYS.REMINDERS, { items: list }, { items: reminders });
  window.dispatchEvent(new CustomEvent('playground:reminders-updated', { detail: { external: true } }));
  void localBridgeFetch('/api/reminders', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ reminders })
  });
  return was;
}

/**
 * What can be answered to an alert besides "Got it": done, and tomorrow. An alert shows up on every
 * page, also where nobody has the list, so this works with what is saved. It says the same words and
 * offers the same way back as the list does (`useReminderChanges`).
 */
export function useAlertAnswers() {
  const say = useSay();

  return useMemo(() => {
    /** Runs a change that was asked for. When the device is full, it says so instead of doing nothing. */
    const ask = (work: Promise<unknown>) => void work.catch(() => say(NOT_SAVED));

    /** One that repeats stands on its next day again. */
    const bringBack = async (id: string, day: string) => {
      const was = await changeSaved(id, (one) => {
        const next = one.schedule && computeNextOccurrence(one.schedule, new Date(), one.completedAt);
        if (!next) return one;
        const subReminders = one.subReminders.map((step) => ({ ...step, completed: false }));
        return { ...one, completed: false, schedule: next, subReminders, updatedAt: Date.now() };
      });
      if (!was) return;
      const undo = () =>
        ask(
          changeSaved(id, (one) => {
            if (one.completed) return one;
            const { schedule, completed, completedAt, subReminders } = was;
            return { ...one, schedule, completed, completedAt, subReminders, updatedAt: Date.now() };
          })
        );
      say(`It comes back ${day}`, { undo });
    };

    return {
      /** Ticks it. False when that could not be saved. */
      async tick({ id }: ReminderItem): Promise<boolean> {
        const now = new Date();
        const doneAt = now.getTime();
        try {
          const was = await changeSaved(id, (one) => ({
            ...one,
            completed: true,
            completedAt: doneAt,
            updatedAt: doneAt
          }));
          // Only an example, or it was deleted a moment ago: there is nothing to say and nothing to undo.
          if (!was) return true;
          const day = comesBackWords(was, doneAt, now);
          say(`Done: ${was.title}`, {
            undo: () =>
              ask(changeSaved(id, (one) => ({ ...one, completed: false, completedAt: null, updatedAt: Date.now() }))),
            also: day ? { label: `Bring it back ${day}`, run: () => ask(bringBack(id, day)) } : undefined
          });
          return true;
        } catch {
          say(NOT_SAVED);
          return false;
        }
      },

      /** Says where it went after `move` has moved it, and brings it back to the time it had. */
      async move({ id }: ReminderItem, move: () => Promise<void>): Promise<void> {
        try {
          const was = await savedOne(id);
          await move();
          const is = await savedOne(id);
          const words = was && is && movedWords(was, is, new Date());
          if (!words) return;
          const { schedule, postponeCount, lastPostponedAt } = was;
          const undo = () =>
            ask(
              changeSaved(id, (one) => ({ ...one, schedule, postponeCount, lastPostponedAt, updatedAt: Date.now() }))
            );
          say(words, { undo });
        } catch {
          say(NOT_SAVED);
        }
      }
    };
  }, [say]);
}
