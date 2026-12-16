import { SEED_NOTES_10 } from '../../features/notes/data/seedNotes';
import type { NoteItem } from '../../features/notes/types';
import { DEFAULT_REMINDERS } from '../../features/reminders/data/defaultReminders';
import type { ReminderItem } from '../../features/reminders/types';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import {
  getActiveUserScopeId,
  getLocalStorageJson,
  getScopedStorageKey
} from '../storage/scope';

function resolveGuestSeedNotes(loadedNotes: NoteItem[]): NoteItem[] {
  if (loadedNotes.length > 0 || getActiveUserScopeId()) {
    return loadedNotes;
  }
  try {
    const seedKey = getScopedStorageKey(STORAGE_KEYS.NOTES_SEED_VERSION);
    if (window.localStorage.getItem(seedKey) === 'done') {
      return loadedNotes;
    }
    return SEED_NOTES_10;
  } catch {
    return loadedNotes;
  }
}

export function readInitialWorkspaceSearchDataSync(): {
  notes: NoteItem[];
  reminders: ReminderItem[];
} {
  const rawNotes = getLocalStorageJson<unknown>(STORAGE_KEYS.NOTES, []);
  const notes = resolveGuestSeedNotes(Array.isArray(rawNotes) ? (rawNotes as NoteItem[]) : []);

  const rawReminders = getLocalStorageJson<unknown>(STORAGE_KEYS.REMINDERS, null);
  const reminders = Array.isArray(rawReminders)
    ? (rawReminders as ReminderItem[])
    : DEFAULT_REMINDERS;

  return { notes, reminders };
}

export async function loadWorkspaceSearchData(): Promise<{
  notes: NoteItem[];
  reminders: ReminderItem[];
}> {
  const [loadedNotes, loadedReminders] = await Promise.all([
    localStore.get<NoteItem[]>(STORAGE_KEYS.NOTES, []),
    localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, DEFAULT_REMINDERS)
  ]);

  return {
    notes: resolveGuestSeedNotes(Array.isArray(loadedNotes) ? loadedNotes : []),
    reminders: Array.isArray(loadedReminders) ? loadedReminders : DEFAULT_REMINDERS
  };
}
