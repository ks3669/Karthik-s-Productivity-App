import {
  categoryOf,
  groupByDay,
  inOneList,
  type ListedReminder,
  type ListGroups
} from './listGroups';
import type { ReminderCategory, ReminderItem } from './types';

/*
 * The order somebody gave their reminders by dragging. It is the order of the saved list, the same on
 * every device, and it decides wherever the clock has nothing to say. Somebody can also put one where
 * the clock would never put it. Then that group has a list of its ids as well, and this list wins.
 */

/** A group that can have an order of its own. */
export type OrderKey = 'today' | 'anyDay' | `day:${string}` | `category:${ReminderCategory | 'none'}`;

/** The ids of each group that somebody put in order against the clock. */
export type OwnOrder = Readonly<Partial<Record<OrderKey, readonly string[]>>>;

/** The group it stands in when the list goes by day. */
export function dayKey({ group, day }: ListedReminder): OrderKey {
  return group === 'later' ? `day:${day}` : group;
}

/** The group it stands in when the list goes by category. */
export function categoryKey(category: ReminderCategory | null): OrderKey {
  return `category:${category ?? 'none'}`;
}

/**
 * `items` come in the order of the clock and go out in the order of `ids`. What is new, and so not in
 * `ids`, stands in front of the one that comes next by the clock. In a day of the calendar the clock
 * still counts: there what has a time keeps the order of the times, and only the others can be moved.
 */
export function inOwnOrder<Item extends { reminder: { id: string }; minutes: number | null }>(
  items: readonly Item[],
  ids: readonly string[] | undefined,
  { clockCounts = false } = {}
): Item[] {
  if (!ids) return [...items];
  const places = new Map(ids.map((id, index) => [id, index]));
  const placeOf = ({ reminder }: Item) => places.get(reminder.id) ?? -1;

  const newBefore = new Map<Item, Item[]>();
  let isNew: Item[] = [];
  for (const item of items) {
    if (placeOf(item) < 0) {
      isNew.push(item);
    } else {
      newBefore.set(item, isNew);
      isNew = [];
    }
  }
  const known = [...newBefore.keys()].sort((a, b) => placeOf(a) - placeOf(b));
  const ordered = [...known.flatMap((item) => [...newBefore.get(item)!, item]), ...isNew];
  if (!clockCounts) return ordered;

  const timed = items.filter((item) => item.minutes !== null);
  let next = 0;
  return ordered.map((item) => (item.minutes === null ? item : timed[next++] ?? item));
}

/** The groups by day as somebody put them in order. What comes later still goes day by day. */
export function daysInOwnOrder(groups: ListGroups, own: OwnOrder): ListGroups {
  const days = new Map<OrderKey, ListedReminder[]>();
  for (const item of groups.later) {
    const sameDay = days.get(dayKey(item));
    if (sameDay) sameDay.push(item);
    else days.set(dayKey(item), [item]);
  }
  return {
    today: inOwnOrder(groups.today, own.today),
    anyDay: inOwnOrder(groups.anyDay, own.anyDay),
    later: [...days].flatMap(([key, items]) => inOwnOrder(items, own[key]))
  };
}

/** Everything that stands in one group, by the clock. */
const membersOf = (groups: ListGroups, key: OrderKey) =>
  inOneList(groups).filter((item) => dayKey(item) === key || categoryKey(categoryOf(item.reminder)) === key);

const isAgainstClock = (groups: ListGroups, key: OrderKey, ids: readonly string[] | undefined) => {
  const byClock = membersOf(groups, key);
  return inOwnOrder(byClock, ids).some((item, index) => item !== byClock[index]);
};

/** True when somebody's own order shows anything in another place than the clock would. */
export function hasOwnOrder(groups: ListGroups, own: OwnOrder): boolean {
  return (Object.keys(own) as OrderKey[]).some((key) => isAgainstClock(groups, key, own[key]));
}

/** Takes one out and puts it where another one stands, exactly as `reorderActiveReminders` does. */
export function putWhere(reminders: readonly ReminderItem[], id: string, targetId: string): ReminderItem[] {
  const next = [...reminders];
  const from = next.findIndex((one) => one.id === id);
  const to = next.findIndex((one) => one.id === targetId);
  if (from >= 0 && to >= 0) next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

/** True when the clock has nothing to say between the two, so that the order of the saved list decides. */
const isLevel = (a: ListedReminder, b: ListedReminder) =>
  a.day === b.day && (a.day === null || a.minutes === b.minutes);

/** A place in a group: right behind `above`, or where that one is not in the group, in front of `below`. */
export interface PlaceInGroup {
  key: OrderKey;
  above: string | null;
  below: string | null;
}

/**
 * What changes when `id` is put into a place of its group: the own order, and whose place it takes in
 * the saved list `reminders`. That is the same one as on the screen, except when it would then stand on
 * the wrong side of those the clock leaves in the order of the saved list. When the saved list alone
 * puts the group in the wanted order, the group needs no list of its own, so what is moved on another
 * device is seen here as well.
 */
export function afterMove(
  own: OwnOrder,
  reminders: readonly ReminderItem[],
  id: string,
  { key, above, below }: PlaceInGroup,
  now: Date
): { own: OwnOrder; savedTarget: string | null } {
  const idOf = ({ reminder }: ListedReminder) => reminder.id;
  const standing = inOwnOrder(membersOf(groupByDay(reminders, now), key), own[key]);
  const moved = standing.find((item) => idOf(item) === id);
  const wanted = standing.filter((item) => item !== moved);
  const position = (beside: string | null) => wanted.findIndex((item) => idOf(item) === beside);
  const behind = position(above);
  const before = position(below);
  // Between two that are not here it stands where the clock has put it.
  if (!moved || (behind < 0 && before < 0)) return { own, savedTarget: null };

  const place = behind < 0 ? before : behind + 1;
  wanted.splice(place, 0, moved);
  const level = wanted.filter((item) => isLevel(item, moved)).map(idOf);
  const itsLevel = level.indexOf(id);
  const savedTarget = [standing[place]?.reminder.id, level[itsLevel - 1], level[itsLevel + 1]].find(
    (target) =>
      target !== undefined &&
      putWhere(reminders, id, target)
        .filter((one) => level.includes(one.id))
        .every((one, index) => one.id === level[index])
  );

  const saved = groupByDay(savedTarget === undefined ? reminders : putWhere(reminders, id, savedTarget), now);
  const ids = wanted.map(idOf);
  const { [key]: _, ...others } = own;
  return {
    own: isAgainstClock(saved, key, ids) ? { ...others, [key]: ids } : others,
    savedTarget: savedTarget === undefined || savedTarget === id ? null : savedTarget
  };
}

/**
 * The own order on a new day. What was put in order for tomorrow still stands like that when tomorrow
 * is today, and days that are over are forgotten.
 */
export function ownOrderOn(own: OwnOrder, today: string): OwnOrder {
  const itsOwn = own[`day:${today}`];
  const stays = Object.entries(own).filter(([key]) => !key.startsWith('day:') || key > `day:${today}`);
  return { ...Object.fromEntries(stays), ...(itsOwn && { today: itsOwn }) };
}

/* Finding an old place again when something is taken back, also when a neighbour is gone by then. */

/** Where `id` belongs among `others`, so that it stands by the neighbours it had in `before`. */
export function placeAmong(id: string, before: readonly string[], others: readonly string[]): number {
  const places = new Map(others.map((other, index) => [other, index]));
  const was = before.indexOf(id);
  for (let i = was - 1; i >= 0; i -= 1) {
    const previous = before[i];
    if (previous === undefined) continue;
    const above = places.get(previous);
    if (above !== undefined) return above + 1;
  }
  for (const next of before.slice(was + 1)) {
    const below = places.get(next);
    if (below !== undefined) return below;
  }
  return others.length;
}

/**
 * `reorderActiveReminders(id, target)` puts one where `target` stands. This is the target that
 * brings `id` back to its old place, or null when it is there already.
 */
export function wayBack(id: string, before: readonly string[], now: readonly string[]): string | null {
  if (!now.includes(id) || !before.includes(id)) return null;
  const target = now[placeAmong(id, before, now.filter((other) => other !== id))];
  return target === id ? null : target ?? null;
}
