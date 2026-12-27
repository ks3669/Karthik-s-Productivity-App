import type { DayPart, DayPartId } from './dayParts';

/** What can be folded to one line: a part of today that is still to come, and all that comes later. */
export type FoldId = DayPartId | 'later';

/** What stands open below each other. The rest is folded, and one press opens it. */
export interface DayInRoom {
  open: ReadonlySet<FoldId>;
  /** How many of the reminders without a day are in sight. */
  anyDay: number;
}

/** So many of them are always in sight, or somebody forgets that they still have to give them a day. */
const LEAST_ANY_DAY = 3;
/** Whoever has so few has nothing to fold away. */
const FEW = 6;
/** How much room a heading and a folded line take, counted in rows. */
const HEADING = 1.25;
const FOLDED = 1.2;

/** A line that says "2 more" would take as much room as the two. */
export const anyDayInSight = (all: number, most: number) => (all - most <= 2 ? all : most);

/**
 * What fits into the window stands open: first the parts of today in their order, then what has no day, then
 * what comes later. `room` is counted in rows. Only the numbers matter here, never what a reminder says.
 */
export function fitDay(
  { here, ahead, anyDay, later }: { here: number; ahead: readonly DayPart[]; anyDay: number; later: number },
  room: number
): DayInRoom {
  const open = new Set<FoldId>();
  const parts = [...ahead.map(({ id, items }) => ({ id: id as FoldId, count: items.length })), { id: 'later' as const, count: later }];
  if (here + anyDay + parts.reduce((sum, { count }) => sum + count, 0) <= FEW) {
    return { open: new Set(parts.map(({ id }) => id)), anyDay };
  }

  const least = anyDayInSight(anyDay, LEAST_ANY_DAY);
  const isFolded = least < anyDay;
  let left = room - HEADING - here - (anyDay > 0 ? HEADING + least + Number(isFolded) : 0);
  left -= FOLDED * parts.filter(({ count }) => count > 0).length;

  const tryToOpen = ({ id, count }: { id: FoldId; count: number }) => {
    const more = HEADING + count - FOLDED;
    if (count > 0 && more > left) return false;
    open.add(id);
    if (count > 0) left -= more;
    return true;
  };
  // What comes after a part that has no room stays folded too, or the day would have holes.
  parts.slice(0, -1).every(tryToOpen);

  const more = Math.max(0, Math.min(anyDay - least, Math.floor(left)));
  const inSight = anyDayInSight(anyDay, least + more);
  left -= inSight - least;
  tryToOpen(parts.at(-1)!);
  return { open, anyDay: inSight };
}
