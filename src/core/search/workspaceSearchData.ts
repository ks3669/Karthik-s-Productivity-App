import { SEED_NOTES_10 } from '../../domain/notes/seedNotes';
import type { NoteItem } from '../../domain/notes/types';
import { DEFAULT_REMINDERS } from '../../domain/reminders/defaultReminders';
import type { ReminderItem } from '../../domain/reminders/types';
import type { Share } from '../contributions/api';
import {
  readSharedNoteCache,
  readSharedNoteCacheSync,
  sharedEntriesToSearchNotes
} from '../contributions/sharedSearchCache';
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

export interface WorkspaceSearchData {
  notes: NoteItem[];
  reminders: ReminderItem[];
  sharedById: Map<string, Share>;
}

export function readInitialWorkspaceSearchDataSync(): WorkspaceSearchData {
  const rawNotes = getLocalStorageJson<unknown>(STORAGE_KEYS.NOTES, []);
  const localNotes = resolveGuestSeedNotes(Array.isArray(rawNotes) ? (rawNotes as NoteItem[]) : []);
  const shared = sharedEntriesToSearchNotes(readSharedNoteCacheSync());

  const rawReminders = getLocalStorageJson<unknown>(STORAGE_KEYS.REMINDERS, null);
  const reminders = Array.isArray(rawReminders)
    ? (rawReminders as ReminderItem[])
    : DEFAULT_REMINDERS;

  return {
    notes: [...localNotes, ...shared.notes],
    reminders,
    sharedById: shared.shareById
  };
}

export async function loadWorkspaceSearchData(): Promise<WorkspaceSearchData> {
  const [loadedNotes, loadedReminders, sharedEntries] = await Promise.all([
    localStore.get<NoteItem[]>(STORAGE_KEYS.NOTES, []),
    localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, DEFAULT_REMINDERS),
    readSharedNoteCache()
  ]);

  const localNotes = resolveGuestSeedNotes(Array.isArray(loadedNotes) ? loadedNotes : []);
  const shared = sharedEntriesToSearchNotes(sharedEntries);

  return {
    notes: [...localNotes, ...shared.notes],
    reminders: Array.isArray(loadedReminders) ? loadedReminders : DEFAULT_REMINDERS,
    sharedById: shared.shareById
  };
}
