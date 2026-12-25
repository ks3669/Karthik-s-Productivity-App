import { useMemo, useSyncExternalStore } from 'react';
import { onAccountLeft } from '../../../core/storage/scope';
import { groupByDay } from '../../../domain/reminders/listGroups';
import { hasOwnOrder, ownOrderOn, type OwnOrder } from '../../../domain/reminders/ownOrder';
import { toIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderItem } from '../../../domain/reminders/types';

const NONE: OwnOrder = {};
let given = NONE;
const listeners = new Set<() => void>();

const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const giveOrder = (next: OwnOrder) => {
  given = next;
  listeners.forEach((listener) => listener());
};
// The next account has other reminders.
onAccountLeft(() => giveOrder(NONE));

/**
 * The order somebody gave the groups by hand. It is kept in memory only, so nothing is saved: it stays
 * while the app is open, also after a visit to another page, and is gone when the app is opened afresh.
 */
export function useOwnOrder(reminders: ReminderItem[], now: Date) {
  const current = useSyncExternalStore(listen, () => given);
  const today = toIsoDate(now);
  const ownOrder = useMemo(() => ownOrderOn(current, today), [current, today]);
  const isInOwnOrder = useMemo(
    () => Object.keys(ownOrder).length > 0 && hasOwnOrder(groupByDay(reminders, now), ownOrder),
    [reminders, now, ownOrder]
  );
  return {
    ownOrder,
    giveOrder,
    /** Something stands in another place than the clock would put it. */
    isInOwnOrder
  };
}
