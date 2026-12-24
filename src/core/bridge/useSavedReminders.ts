import { useEffect, useState } from 'react';
import type { ReminderItem } from '../../domain/reminders/types';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { getActiveUserScopeId } from '../storage/scope';

/** Saved data can be damaged. Only what may be a reminder is handed on. */
const onlyReminders = (all: unknown): ReminderItem[] =>
  Array.isArray(all) ? all.filter((one) => one !== null && typeof one === 'object') : [];

/**
 * The saved reminders, for a part of the app that does not have the list. They are only looked at here;
 * what changes one is in `savedReminder.ts`. They are read when somebody needs them, and from then on
 * every time the app says that they changed. Nothing until they were read once.
 */
export function useSavedReminders(isNeeded = true): ReminderItem[] | undefined {
  const [saved, setSaved] = useState<{ owner: string | null; all: ReminderItem[] }>();

  useEffect(() => {
    if (!isNeeded) return;
    let asked = 0;
    const read = () => {
      const mine = ++asked;
      const owner = getActiveUserScopeId();
      // Another account is here. What belongs to the last one goes at once, not when the new list is read.
      setSaved((last) => (last?.owner === owner ? last : undefined));
      localStore.get<unknown>(STORAGE_KEYS.REMINDERS, null).then(
        // A slow answer must not take the place of a newer one.
        (all) => mine === asked && setSaved({ owner, all: onlyReminders(all) }),
        () => {}
      );
    };
    read();
    window.addEventListener('playground:reminders-updated', read);
    window.addEventListener('playground:storage-scope-changed', read);
    return () => {
      asked = -1;
      window.removeEventListener('playground:reminders-updated', read);
      window.removeEventListener('playground:storage-scope-changed', read);
    };
  }, [isNeeded]);

  // What was read for one account is never shown to the next.
  return saved?.owner === getActiveUserScopeId() ? saved?.all : undefined;
}
