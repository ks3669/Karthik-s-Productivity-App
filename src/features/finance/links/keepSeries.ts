import { createScheduledRemindersBatch } from '../../../core/bridge/playgroundBridge';
import { changeReminder, removeReminder } from '../../../core/bridge/savedReminder';
import { markSeries } from '../../../domain/finance/find';
import type { FinanceData, SeriesMark } from '../../../domain/finance/types';
import { changeFinance } from '../store';
import { addedNow, type Offer } from './useOffers';
import { reminderTitle } from './words';

/** Back to what was decided before, or to nothing at all. */
const markedAs = (key: string, before: SeriesMark | undefined) => (now: FinanceData): FinanceData => ({
  ...now,
  series: [...now.series.filter((mark) => mark.key !== key), ...(before ? [before] : [])]
});

/**
 * Makes the reminder for a charge and keeps which one it is. Gives back how to undo both, or nothing when it could not
 * be saved: then neither is there. It holds a name without any number, the day and the rhythm, and nothing else of the statement.
 */
export async function addSeriesReminder({ series, when }: Offer): Promise<(() => void) | null> {
  // It begins as a reminder for that one day. If the second step fails, it is never one with a wrong rhythm.
  const [made] = await createScheduledRemindersBatch([
    { title: reminderTitle(series), date: when.date, time: null, tag: 'General' }
  ]).catch(() => []);
  if (!made) return null;
  const isWhole = await changeReminder(made.id, (one) => ({ ...one, category: 'finance', schedule: when })).catch(() => undefined);
  addedNow.add(series.key);
  const isKept = Boolean(isWhole) && (await changeFinance((now) => markSeries(now, series.key, { reminderId: made.id })).catch(() => false));
  if (!isKept) {
    addedNow.delete(series.key);
    await removeReminder(made.id).catch(() => undefined);
    return null;
  }
  return () => {
    addedNow.delete(series.key);
    void removeReminder(made.id);
    void changeFinance(markedAs(series.key, undefined));
  };
}

/** Never offers this charge again. Gives back how to undo that, or nothing when it could not be saved. */
export async function quietSeries(key: string, before: SeriesMark | undefined): Promise<(() => void) | null> {
  const isKept = await changeFinance((now) => markSeries(now, key, { quiet: true })).catch(() => false);
  return isKept ? () => void changeFinance(markedAs(key, before)) : null;
}
