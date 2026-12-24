import { useEffect, useState } from 'react';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { getActiveUserScopeId } from '../../core/storage/scope';

/**
 * The saved reminders, to choose from. They are only looked at: nothing on the timer page changes them.
 * They are read again every time somebody opens the choice, and when the app says that they changed.
 */
export function useSavedReminders(isOpen: boolean): unknown {
  const [saved, setSaved] = useState<{ owner: string | null; all: unknown }>();

  useEffect(() => {
    let asked = 0;
    const read = () => {
      const mine = ++asked;
      const owner = getActiveUserScopeId();
      // Another account is here. What belongs to the last one goes at once, not when the new list is read.
      setSaved((last) => (last?.owner === owner ? last : undefined));
      localStore.get<unknown>(STORAGE_KEYS.REMINDERS, null).then(
        // A slow answer must not take the place of a newer one.
        (all) => mine === asked && setSaved({ owner, all }),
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
  }, [isOpen]);

  // What was read for one account is never shown to the next.
  return saved?.owner === getActiveUserScopeId() ? saved?.all : null;
}
