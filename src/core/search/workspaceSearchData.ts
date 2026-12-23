import { SEED_NOTES_10 } from '../../domain/notes/seedNotes';
import { createOriginalFinder } from '../../domain/notes/shareLinks';
import type { NoteItem, TrashedNoteItem } from '../../domain/notes/types';
import { DEFAULT_REMINDERS } from '../../domain/reminders/defaultReminders';
import type { ReminderItem } from '../../domain/reminders/types';
import type { Share } from '../contributions/api';
import {
  readSharedNoteCache,
  readSharedNoteCacheSync,
  sharedEntriesToSearchNotes
} from '../contributions/sharedSearchCache';
import { STORAGE_KEYS } from '../storage/keys';
import { isVisibleTrashItem } from '../storage/syncMerge';
import type { CachedSharedNote } from '../contributions/sharedSearchCache';
import { localStore } from '../storage/localStore';
import type { SearchNote } from './noteCopies';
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
  notes: SearchNote[];
  reminders: ReminderItem[];
  sharedById: Map<string, Share>;
}

function visibleTrash(raw: unknown): NoteItem[] {
  return Array.isArray(raw) ? (raw as TrashedNoteItem[]).filter(isVisibleTrashItem) : [];
}

function withSharedCopies(notes: NoteItem[], trash: NoteItem[], entries: CachedSharedNote[]) {
  const shared = sharedEntriesToSearchNotes(entries, createOriginalFinder(notes, trash));
  return { notes: [...notes, ...shared.notes], sharedById: shared.shareById };
}

export function readInitialWorkspaceSearchDataSync(): WorkspaceSearchData {
  const rawNotes = getLocalStorageJson<unknown>(STORAGE_KEYS.NOTES, []);
  const localNotes = resolveGuestSeedNotes(Array.isArray(rawNotes) ? (rawNotes as NoteItem[]) : []);
  const trash = visibleTrash(getLocalStorageJson<unknown>(STORAGE_KEYS.NOTES_TRASH, []));

  const rawReminders = getLocalStorageJson<unknown>(STORAGE_KEYS.REMINDERS, null);
  const reminders = Array.isArray(rawReminders)
    ? (rawReminders as ReminderItem[])
    : DEFAULT_REMINDERS;

  return {
    ...withSharedCopies(localNotes, trash, readSharedNoteCacheSync()),
    reminders
  };
}

export async function loadWorkspaceSearchData(): Promise<WorkspaceSearchData> {
  const [loadedNotes, loadedReminders, sharedEntries, loadedTrash] = await Promise.all([
    localStore.get<NoteItem[]>(STORAGE_KEYS.NOTES, []),
    localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, DEFAULT_REMINDERS),
    readSharedNoteCache(),
    localStore.get<TrashedNoteItem[]>(STORAGE_KEYS.NOTES_TRASH, [])
  ]);

  const localNotes = resolveGuestSeedNotes(Array.isArray(loadedNotes) ? loadedNotes : []);

  return {
    ...withSharedCopies(localNotes, visibleTrash(loadedTrash), sharedEntries),
    reminders: Array.isArray(loadedReminders) ? loadedReminders : DEFAULT_REMINDERS
  };
}
