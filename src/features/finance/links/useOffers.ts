import { useSavedReminders } from '../../../core/bridge/useSavedReminders';
import { onAccountLeft } from '../../../core/storage/scope';
import type { Day, Series, SeriesMark } from '../../../domain/finance/types';
import type { ReminderSchedule } from '../../../domain/reminders/types';
import { whenOf } from './words';

export interface Offer {
  series: Series;
  when: ReminderSchedule & { date: string };
  /** The reminder that was made for it and is still there. */
  reminderId?: string;
}

/** Those that got their reminder while the page is open. They keep their place, so nothing moves under the finger. */
export const addedNow = new Set<string>();
onAccountLeft(() => addedNow.clear());

/** Without a reminder, or with one from just now. The others need no look any more. */
export const isFresh = ({ series, reminderId }: Offer): boolean => !reminderId || addedNow.has(series.key);

/** The reminder that is kept for a charge. One that was deleted since then counts as none. */
export function useSeriesReminder(): (mark: SeriesMark | undefined) => string | undefined {
  const reminders = useSavedReminders();
  return (mark) => {
    const id = mark?.reminderId;
    // Until the list was read, the mark is believed. Otherwise a second reminder could be made in that moment.
    return id && (!reminders || reminders.some((one) => one.id === id)) ? id : undefined;
  };
}

/** The charges that come back and can become a reminder. */
export function useOffers(series: readonly Series[], marks: readonly SeriesMark[], today: Day): Offer[] {
  const reminderOf = useSeriesReminder();
  const markOf = new Map(marks.map((mark) => [mark.key, mark]));
  return series.flatMap((one): Offer[] => {
    const mark = markOf.get(one.key);
    if (!one.sure || one.amount >= 0 || mark?.quiet) return [];
    const when = whenOf(one, today);
    return when?.date ? [{ series: one, when: { ...when, date: when.date }, reminderId: reminderOf(mark) }] : [];
  });
}

/** Whether there is something to see, for the page: without it, it needs no heading. */
export const useHasOffers = (series: readonly Series[], marks: readonly SeriesMark[], today: Day): boolean =>
  useOffers(series, marks, today).some(isFresh);
