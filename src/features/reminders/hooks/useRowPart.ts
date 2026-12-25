import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { getActiveUserScopeId } from '../../../core/storage/scope';
import { useCloseOutside } from '../../../core/ui/useCloseOutside';
import type { useHeldRows } from '../../../core/ui/useHeldRows';
import type { ReminderItem } from '../../../domain/reminders/types';

/** What can be open below a row. */
export type RowPart = 'date' | 'category' | 'step';

/** The words in the field for a new step, as long as it is open. */
export interface StepWords {
  words: () => string;
  write: (words: string) => void;
}

const NOTHING = { words: '', by: null };

/**
 * What is open below a row. Only one thing at a time, so that the list stays calm.
 *
 * While the calendar is open every press counts at once, and the row stays where it is. When it
 * closes, the row goes to its new place, and `onScheduled` says that once.
 *
 * Words in the field for a step are never thrown away by closing it. Whatever closes it counts like Enter:
 * a press beside it, another row, a tick, dragging, another page. Only Escape in the field means "no".
 */
export function useRowPart(
  { held, hold, letGo }: Pick<ReturnType<typeof useHeldRows<ReminderItem>>, 'held' | 'hold' | 'letGo'>,
  onScheduled: (before: ReminderItem) => void,
  onStep: (id: string, words: string) => void
) {
  const [opened, setOpened] = useState<{ id: string; part: RowPart } | null>(null);
  // One press can close one thing and open another, before the page is drawn again.
  const now = useRef(opened);
  // What is typed lives here and not in its field, because the row can be drawn anew in another place.
  const typed = useRef<{ words: string; by: string | null }>(NOTHING);
  const [step] = useState<StepWords>(() => ({
    words: () => typed.current.words,
    write: (words) => {
      typed.current = { words, by: getActiveUserScopeId() };
    }
  }));

  /** The one way in which anything opens or closes here. The step is added first, so it goes along with its reminder. */
  const change = (next: typeof opened) => {
    const was = now.current;
    const { words, by } = typed.current;
    now.current = next;
    typed.current = NOTHING;
    setOpened(next);
    // After signing out the words belong to nobody here any more.
    if (was?.part === 'step' && words.trim() && by === getActiveUserScopeId()) onStep(was.id, words);
  };

  const latest = useRef(change);
  useLayoutEffect(() => {
    latest.current = change;
  });
  useEffect(() => {
    const leavePage = () => latest.current(null);
    // Before the storage sends what is new, which it does in this moment as well.
    window.addEventListener('pagehide', leavePage, true);
    return () => {
      window.removeEventListener('pagehide', leavePage, true);
      leavePage();
    };
  }, []);

  const close = ({ isQuiet = false } = {}) => {
    const was = now.current;
    if (!was) return;
    change(null);
    if (was.part !== 'date') return;
    const before = held.get(was.id);
    letGo(was.id);
    if (before && !isQuiet) onScheduled(before);
  };
  const toggle = (reminder: ReminderItem, part: RowPart) => {
    const wasOpen = now.current?.id === reminder.id && now.current.part === part;
    close();
    if (wasOpen) return;
    if (part === 'date') hold(reminder);
    change({ id: reminder.id, part });
  };
  /**
   * For a row that goes away: nothing has to be said about its day any more. With `ms` it stays for
   * so long where it stands now, also when its calendar has given it another day already.
   */
  const leave = (reminder: ReminderItem, ms = 0) => {
    const asItStands = held.get(reminder.id) ?? reminder;
    if (now.current?.id === reminder.id) change(null);
    if (ms > 0) hold(asItStands, ms);
    else letGo(reminder.id);
  };

  useCloseOutside(opened !== null, (part) => part.dataset.reminderId === now.current?.id, close);

  return { openPart: (id: string) => (opened?.id === id ? opened.part : null), step, toggle, close: () => close(), leave };
}
