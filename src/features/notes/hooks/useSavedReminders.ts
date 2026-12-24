import { useEffect, useState } from 'react';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import type { ReminderItem } from '../../../domain/reminders/types';

/** All reminders as they are saved, read again whenever one changes. Nothing until they were read once. */
export function useSavedReminders(): ReminderItem[] | undefined {
  const [reminders, setReminders] = useState<ReminderItem[]>();

  useEffect(() => {
    let mounted = true;
    const load = () => {
      localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []).then((all) => {
        if (mounted) setReminders(Array.isArray(all) ? all : []);
      });
    };
    load();
    window.addEventListener('playground:reminders-updated', load);
    window.addEventListener('playground:storage-scope-changed', load);
    return () => {
      mounted = false;
      window.removeEventListener('playground:reminders-updated', load);
      window.removeEventListener('playground:storage-scope-changed', load);
    };
  }, []);

  return reminders;
}
