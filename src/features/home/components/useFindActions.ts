import { useContext, useEffect, useRef } from 'react';
import { askForDay, setPendingHighlightTarget, startNote } from '../../../core/bridge/playgroundBridge';
import { SharedWorkspace } from '../../../core/contributions/workspace';
import type { UniversalNoteHit } from '../../../core/search/searchEngine';
import { useSay } from '../../../core/ui/useSay';
import type { Share } from '../../../core/contributions/api';
import type { ReadReminder } from '../../../domain/reminders/readReminder';
import type { FoundLine } from '../foundLines';
import { isTouched, type FindRestProps } from './FindBar';

interface Found {
  /** The typed words, without the spaces around them. */
  words: string;
  isList: boolean;
  notes: UniversalNoteHit[];
  sharedById: ReadonlyMap<string, Share>;
}

/** All that can become of the words in the line. What was used leaves it. What could not be saved stays. */
export function useFindActions(
  { query, line, field, onNavigate, onAdd, onAddMany }: Pick<FindRestProps, 'query' | 'line' | 'field' | 'onNavigate' | 'onAdd' | 'onAddMany'>,
  { words, isList, notes, sharedById }: Found
) {
  const { read, write } = line;
  const say = useSay();
  const sharedWorkspace = useContext(SharedWorkspace);
  const answered = useRef(false);
  useEffect(() => {
    answered.current = false;
  }, [query]);

  /** What was used leaves the line, wherever somebody is by now. What was typed on meanwhile is the beginning of the next one. */
  const takeOut = () => {
    const there = read();
    const isAll = there.trim() === words;
    if (isAll) write('');
    else if (there.startsWith(query)) write(there.slice(query.length).trimStart());
    return isAll;
  };
  /** A double press, or Enter held down, does it once. */
  const once = async (save: () => Promise<boolean>) => {
    if (answered.current) return;
    answered.current = true;
    if (!(await save())) answered.current = false;
  };
  const adding = (save: () => Promise<boolean>) => once(async () => {
    if (!(await save()) || !takeOut()) return false;
    if (isTouched() && document.activeElement instanceof HTMLElement) document.activeElement.blur();
    // A button of a question is gone with it. The keyboard goes back to the line.
    else field.current?.focus({ preventScroll: true });
    return true;
  });

  return {
    add: (as?: ReadReminder) => adding(() => (as ? onAdd(words, as) : onAdd(words))),
    addAll: (tasks: string[]) => adding(() => onAddMany(tasks)),

    /** The note opens on its page, ready to write in. */
    saveNote: () => once(async () => {
      if (await startNote(isList ? query : words).then(Boolean, () => false)) {
        takeOut();
        // Somebody who went to another page meanwhile is not called back.
        if (field.current) onNavigate('notes');
        return true;
      }
      say(isList ? 'That was not saved. Your lines are still here' : 'That was not saved. Your words are still here');
      return false;
    }),

    openDay: (day: string) => {
      write('');
      askForDay(day);
      onNavigate('calendar');
    },

    open: ({ id: whole, kind }: FoundLine) => once(async () => {
      const id = whole.slice(kind.length + 1);
      write('');
      if (kind === 'reminder') {
        setPendingHighlightTarget('reminder', id);
        onNavigate('reminder');
        return true;
      }
      const share = sharedById.get(id);
      const isOriginal = notes.find((note) => note.id === id)?.privateOriginal;
      if (share && sharedWorkspace) sharedWorkspace.openNote(share);
      else if (isOriginal && sharedWorkspace?.openOriginal) sharedWorkspace.openOriginal(id);
      else {
        setPendingHighlightTarget('notes', id);
        onNavigate('notes');
      }
      return true;
    })
  };
}
