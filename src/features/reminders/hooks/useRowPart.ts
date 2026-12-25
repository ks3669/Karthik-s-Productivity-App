import { useRef, useState } from 'react';
import { useCloseOutside } from '../../../core/ui/useCloseOutside';
import type { useHeldRows } from '../../../core/ui/useHeldRows';
import type { ReminderItem } from '../../../domain/reminders/types';
import { recordRowPart } from '../diary/rowPart';

/** What can be open below a row. */
export type RowPart = 'date' | 'category' | 'step';

/**
 * What is open below a row. Only one thing at a time, so that the list stays calm.
 *
 * While the calendar is open every press counts at once, and the row stays where it is. When it
 * closes, the row goes to its new place, and `onScheduled` says that once.
 */
export function useRowPart(
  { held, hold, letGo }: Pick<ReturnType<typeof useHeldRows<ReminderItem>>, 'held' | 'hold' | 'letGo'>,
  onScheduled: (before: ReminderItem) => void
) {
  const [opened, setOpened] = useState<{ id: string; part: RowPart } | null>(null);
  // One press can close one thing and open another, before the page is drawn again.
  const now = useRef(opened);
  const change = (next: typeof opened) => {
    now.current = next;
    setOpened(next);
    recordRowPart(next);
  };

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

  return { openPart: (id: string) => (opened?.id === id ? opened.part : null), toggle, close: () => close(), leave };
}
