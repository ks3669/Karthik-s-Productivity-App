import type { OwnOrder } from '../../domain/reminders/ownOrder';
import type { ReadReminder } from '../../domain/reminders/readReminder';
import type { ReminderItem } from '../../domain/reminders/types';

/**
 * The reminders as Home sees them, and all it can do with them. Home does not know where they come
 * from: the app layer hands them in, see `src/app/HomeWithReminders.tsx`.
 */
export interface HomeReminders {
  /** The moment they are looked at. It moves on every minute, and when somebody comes back to the page. */
  now: Date;
  /** The saved ones, also what is done. None as long as there is only the example for somebody new. */
  all: ReminderItem[];
  /** False until they were read. Before that nothing may be said about the day: a full one would look empty. */
  isRead: boolean;
  /** The order somebody gave them by hand on the Reminders page. */
  order: OwnOrder;
  /** Ticks it, or takes the tick away again. */
  tick: (reminder: ReminderItem) => void;
  /** To another day (YYYY-MM-DD), with the time and the rhythm it has. */
  move: (reminder: ReminderItem, day: string) => void;
  /** The last of several things that belong together. The words are said behind the change, or alone without one. */
  finish: (words: string, change?: () => void) => void;
  /**
   * Saves the words as a reminder and says so. False when that did not work, so that they can stay. `read` is what
   * became of the words when somebody chose the day or the time.
   */
  add: (words: string, read?: ReadReminder) => Promise<boolean>;
  /** One reminder for each line, and one "Undo" for all of them. */
  addMany: (lines: readonly string[]) => Promise<boolean>;
  /** The typed words of a reminder that was just taken back with "Undo". */
  takenBack?: { words: string } | null;
}
