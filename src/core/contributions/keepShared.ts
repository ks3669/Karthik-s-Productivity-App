import { createOriginalFinder } from '../../domain/notes/shareLinks';
import type { NoteItem } from '../../domain/notes/types';
import { escapeHtml } from '../security/sanitizeHtml';
import { recordKept } from '../diary/sharing';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { getActiveUserScopeId } from '../storage/scope';
import type { Notice } from './api';
import { sharedText } from './sharedText';

const readNotes = async (key: string) => {
  const value = await localStore.get<NoteItem[]>(key, []);
  return Array.isArray(value) ? value : [];
};
const plain = (lines: string[]) => lines.join('\n').trimEnd();

/** The owner's own note behind a shared text, unless it was deleted. */
export async function ownNote({ share, title, source }: Notice): Promise<NoteItem | undefined> {
  const [notes, trash] = await Promise.all([readNotes(STORAGE_KEYS.NOTES), readNotes(STORAGE_KEYS.NOTES_TRASH)]);
  const id = createOriginalFinder(notes, trash)({ id: share, title, source, owner: true });
  return notes.find((note) => note.id === id);
}

/** Whether the shared text holds something the owner's own note does not. */
export function addsSomething(lines: string[], own?: NoteItem): boolean {
  const text = plain(lines);
  return !!text.trim() && (!own || text !== plain(sharedText(own.html)));
}

/**
 * Saves a shared text as one of this account's own notes. The id comes from the
 * shared text, so trying again after a lost connection never makes a second one.
 */
export async function saveAsNote(uid: string, doc: string, title: string, lines: string[]): Promise<void> {
  const id = 'shared-' + doc;
  const notes = await readNotes(STORAGE_KEYS.NOTES);
  if (uid !== getActiveUserScopeId()) throw new Error('Account changed.');
  if (!notes.some((note) => note.id === id)) {
    const now = Date.now();
    const html = lines.map((line) => `<p>${escapeHtml(line)}</p>`).join('');
    const note = { id, title, html, createdAt: now, updatedAt: now };
    await localStore.change(STORAGE_KEYS.NOTES, { items: notes }, { items: [note, ...notes] });
    // A locked vault or full storage does not report a failed save.
    if (!(await readNotes(STORAGE_KEYS.NOTES)).some((note) => note.id === id))
      throw new Error('Could not save the note on this device. Nothing was deleted.');
    recordKept(id, title, html);
  }
  window.dispatchEvent(new CustomEvent('playground:notes-updated', { detail: { external: true } }));
}
