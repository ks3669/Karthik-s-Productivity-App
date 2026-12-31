import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createReminders } from '../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { getLocalStorageJson } from '../../core/storage/scope';
import { useSay, type SayOptions } from '../../core/ui/useSay';
import { withDay } from '../../domain/reminders/choosing';
import { DEFAULT_REMINDERS } from '../../domain/reminders/defaultReminders';
import { readReminder } from '../../domain/reminders/readReminder';
import { toIsoDate } from '../../domain/reminders/schedule';
import type { ReminderItem } from '../../domain/reminders/types';
import { useOwnOrder } from './hooks/useOwnOrder';
import { useReminderChanges } from './hooks/useReminderChanges';
import { useReminders } from './hooks/useReminders';
import { useHomeNow } from './useHomeNow';

const NONE: ReminderItem[] = [];
/** So many lines are read in one go. */
const READ_AT_ONCE = 250;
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
 * The reminders for Home and for everything that opens on a page: today, and one reminder. It has no list of its own:
 * it reads and changes the one of the Reminders page, so all of them always say the same, with the same words and
 * Undo. The app layer hands them over.
 */
export function useHomeReminders() {
  const now = useHomeNow();
  const say = useSay();
  /** Said behind the next change, as in "Done: Call mom. All 3 done". */
  const andThen = useRef('');
  /** What else to do when somebody takes the next change back. */
  const afterUndo = useRef<(() => void) | null>(null);
  const sayAll = useCallback(
    (words: string, options?: SayOptions) => {
      const [undo, after] = [options?.undo, afterUndo.current];
      const undoAll = undo && after ? () => { undo(); after(); } : undo;
      say([words, andThen.current].filter(Boolean).join('. '), options && { ...options, undo: undoAll });
    },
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

  /** The typed words of a reminder that was taken back. A new object each time, also for the same words. */
  const [takenBack, setTakenBack] = useState<{ words: string } | null>(null);

  /**
   * Saves the typed words as a reminder. `read` is what became of them after somebody pressed a day or a time. False
   * when that did not work, so that they can stay.
   */
  const add = useCallback(
    async (words: string, read = readReminder(words)): Promise<boolean> => {
      const [added] = await createReminders([read]).catch(() => []);
      if (added) {
        afterUndo.current = () => setTakenBack({ words });
        changes.added(added);
        afterUndo.current = null;
      } else say('That was not saved. Your words are still here');
      return Boolean(added);
    },
    [changes, say]
  );

  const { takeBackAdded } = saved;
  /** Saves each line as a reminder, thousands of them too. All of them can be taken back with one press. */
  const addMany = useCallback(
    async (lines: readonly string[]): Promise<boolean> => {
      const read = [];
      for (const line of lines) {
        read.push(readReminder(line));
        // The page stays alive meanwhile.
        if (read.length % READ_AT_ONCE === 0) await new Promise((resolve) => { window.setTimeout(resolve); });
      }
      const added = await createReminders(read).catch(() => []);
      if (added.length === 0) {
        say('That was not saved. Your lines are still here');
        return false;
      }
      say(`${added.length.toLocaleString('en-US')} reminders added`, { undo: () => takeBackAdded(new Set(added.map(({ id }) => id))) });
      return true;
    },
    [say, takeBackAdded]
  );

  const { editReminderTitle, updateReminderSchedule, addSubReminder, toggleSubReminder, editSubReminderTitle } = saved;
  /** What else can be done with one that is open. */
  const edit = useMemo(
    () => ({
      rename: editReminderTitle,
      schedule: updateReminderSchedule,
      /** Says it once, when the calendar closes. Every press in it counted already. */
      scheduledSince: changes.scheduledSince,
      addStep: addSubReminder,
      tickStep: toggleSubReminder,
      renameStep: editSubReminderTitle,
      removeStep: changes.removeStep,
      remove: changes.remove
    }),
    [changes, editReminderTitle, updateReminderSchedule, addSubReminder, toggleSubReminder, editSubReminderTitle]
  );

  return { now, all, isRead, order, tick: changes.tick, move, finish, add, addMany, takenBack, edit };
}

export type SharedReminders = ReturnType<typeof useHomeReminders>;
