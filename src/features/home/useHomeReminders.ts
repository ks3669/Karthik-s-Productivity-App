import { useCallback, useRef } from 'react';
import { createReminderFromText } from '../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { useSay, type SayOptions } from '../../core/ui/useSay';
import { withDay } from '../../domain/reminders/choosing';
import { DEFAULT_REMINDERS } from '../../domain/reminders/defaultReminders';
import { toIsoDate } from '../../domain/reminders/schedule';
import type { ReminderItem } from '../../domain/reminders/types';
import { useNow } from '../reminders/hooks/useNow';
import { useReminderChanges } from '../reminders/hooks/useReminderChanges';
import { useReminders } from '../reminders/hooks/useReminders';

const NONE: ReminderItem[] = [];
const NO_ORDER = {};
const notHere = () => {};
const notLearned = async () => {};
const readSaved = () => localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, NONE);

/**
 * The reminders for Home, and the only way to them from here. Home keeps no list of its own: it reads
 * and changes the one of the Reminders page, so both always say the same, with the same words and Undo.
 */
export function useHomeReminders() {
  const now = useNow();
  const say = useSay();
  /** Said behind the next change, as in "Done: Call mom. All 3 done". */
  const andThen = useRef('');
  const sayAll = useCallback(
    (words: string, options?: SayOptions) => say([words, andThen.current].filter(Boolean).join('. '), options),
    [say]
  );
  const saved = useReminders();
  const { changes, shown } = useReminderChanges(saved, {
    say: sayAll,
    light: notHere,
    show: notHere,
    ownOrder: NO_ORDER,
    giveOrder: notHere,
    learnCategory: notLearned
  });
  // The example for somebody new belongs to its page. It is also what is there while an account is
  // still being read, and nothing may be changed then.
  const isExample = saved.reminders.every((reminder) => DEFAULT_REMINDERS.includes(reminder));
  const reminders = isExample ? NONE : shown;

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

  return { now, reminders, changes, finish, move, add };
}

export type HomeReminders = ReturnType<typeof useHomeReminders>;

/** Home without them, for a saved list that `useReminders` cannot read. */
export const useNoReminders = (): HomeReminders => ({
  now: useNow(),
  reminders: NONE,
  changes: {} as HomeReminders['changes'],
  finish: notHere,
  move: notHere,
  add: async () => false
});
