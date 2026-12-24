import { useCallback, useEffect, useRef, useState } from 'react';
import { createReminderFromText } from '../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { getLocalStorageJson } from '../../core/storage/scope';
import { useSay, type SayOptions } from '../../core/ui/useSay';
import { withDay } from '../../domain/reminders/choosing';
import { DEFAULT_REMINDERS } from '../../domain/reminders/defaultReminders';
import { toIsoDate } from '../../domain/reminders/schedule';
import type { ReminderItem } from '../../domain/reminders/types';
import { useOwnOrder } from './hooks/useOwnOrder';
import { useReminderChanges } from './hooks/useReminderChanges';
import { useReminders } from './hooks/useReminders';
import { useHomeNow } from './useHomeNow';

const NONE: ReminderItem[] = [];
const readSaved = () => localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, NONE);

/**
 * True once the saved list was read, by `useReminders` above it, which does not say so itself. It stays
 * false when the storage cannot be read.
 */
function useIsRead(): boolean {
  const [isRead, setIsRead] = useState(() => getLocalStorageJson<unknown>(STORAGE_KEYS.REMINDERS, null) !== null);
  useEffect(() => {
    let isHere = true;
    readSaved().then(() => isHere && setIsRead(true), () => {});
    return () => {
      isHere = false;
    };
  }, []);
  return isRead;
}

/**
 * The reminders for Home. It has no list of its own: it reads and changes the one of the Reminders page,
 * so both always say the same, with the same words and Undo. The app layer hands them over to it.
 */
export function useHomeReminders() {
  const now = useHomeNow();
  const say = useSay();
  /** Said behind the next change, as in "Done: Call mom. All 3 done". */
  const andThen = useRef('');
  const sayAll = useCallback(
    (words: string, options?: SayOptions) => say([words, andThen.current].filter(Boolean).join('. '), options),
    [say]
  );
  const saved = useReminders();
  const isRead = useIsRead();
  const { changes, shown } = useReminderChanges(saved, { say: sayAll });
  // The example for somebody new belongs to its page. It is also what is there while an account is
  // still being read, and nothing may be changed then.
  const isExample = saved.reminders.every((reminder) => DEFAULT_REMINDERS.includes(reminder));
  const all = isExample ? NONE : shown;
  const { ownOrder: order } = useOwnOrder(all, now);

  /** The last of several things that belong together. Without a change only the words are said. */
  const finish = useCallback(
    (words: string, change?: () => void) => {
      if (!change) return words ? say(words) : undefined;
      andThen.current = words;
      change();
      andThen.current = '';
    },
    [say]
  );

  /** To another day, with the time and the rhythm it has. */
  const move = useCallback(
    (reminder: ReminderItem, day: string) => {
      const moment = new Date();
      // "Some time today" is a postponement too, and only this way it is counted as one.
      if (day === toIsoDate(moment)) changes.moveTogether([reminder], 'today');
      else changes.schedule(reminder, withDay(reminder.schedule, day, moment));
    },
    [changes]
  );

  /** Saves the typed words as a reminder. False when that did not work, so that they can stay. */
  const add = useCallback(
    async (words: string): Promise<boolean> => {
      try {
        const before = new Set((await readSaved()).map(({ id }) => id));
        await createReminderFromText(words);
        const added = (await readSaved()).find(({ id }) => !before.has(id));
        if (!added) throw new Error('It was not saved.');
        changes.added(added);
        return true;
      } catch {
        say('That was not saved. Your words are still here');
        return false;
      }
    },
    [changes, say]
  );

  return { now, all, isRead, canChange: true, order, tick: changes.tick, move, finish, add };
}
