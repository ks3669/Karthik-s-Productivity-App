import { useEffect, useState } from 'react';
import { extractUncheckedChecklistTasks } from '../../core/bridge/playgroundBridge';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { getLocalStorageJson } from '../../core/storage/scope';
import type { NoteItem } from '../../domain/notes/types';

/** The note somebody most likely wants to go on with. */
export interface LastNote {
  id: string;
  name: string;
  /** What is still to be ticked in it, the first of it. */
  next?: string;
}

/** So many notes back something that is still to be ticked counts more than what was changed last. */
const LOOK_BACK = 3;

const changedAt = (note: NoteItem) => Number(note.updatedAt) || 0;
const tidy = (text: string | null) => (text ?? '').replace(/\s+/g, ' ').trim();

/** Very old notes have lines of another kind for what is to be ticked. */
function firstToTick(html: string, body: HTMLElement): string | undefined {
  const old = [...body.querySelectorAll('.note-check-row')].filter((line) => !line.querySelector('input[checked]'));
  return old.map((line) => tidy(line.textContent)).find(Boolean) ?? extractUncheckedChecklistTasks(html)[0];
}

/**
 * The newest of the last three notes with something left to tick, or else the one that was changed
 * last. Empty notes do not count, and a damaged entry hides no other one. It is all read on the device.
 */
export function noteToGoOnWith(notes: unknown): LastNote | null {
  const newest = (Array.isArray(notes) ? notes : [])
    .filter((note): note is NoteItem => typeof note?.id === 'string')
    .sort((a, b) => changedAt(b) - changedAt(a));
  let last: LastNote | null = null;
  let seen = 0;
  for (const note of newest) {
    const html = String(note.html ?? '');
    const { body } = new DOMParser().parseFromString(html, 'text/html');
    const title = tidy(String(note.title ?? ''));
    if (!title && !tidy(body.textContent)) continue;
    const name = title || 'Untitled Note';
    const next = firstToTick(html, body);
    if (next) return { id: note.id, name, next };
    last ??= { id: note.id, name };
    seen += 1;
    if (seen === LOOK_BACK) break;
  }
  return last;
}

/** A note was changed somewhere else, or all of the account is to be read again. */
const NEWS = ['playground:notes-updated', 'playground:storage-scope-changed'];

export function useLastNote(): LastNote | null {
  const [note, setNote] = useState(() => noteToGoOnWith(getLocalStorageJson<unknown>(STORAGE_KEYS.NOTES, null)));
  useEffect(() => {
    let isHere = true;
    const show = (notes: unknown) => {
      if (isHere) setNote(noteToGoOnWith(notes));
    };
    const read = () => void localStore.get<unknown>(STORAGE_KEYS.NOTES, null).then(show, () => show(null));
    read();
    NEWS.forEach((news) => window.addEventListener(news, read));
    return () => {
      isHere = false;
      NEWS.forEach((news) => window.removeEventListener(news, read));
    };
  }, []);
  return note;
}
