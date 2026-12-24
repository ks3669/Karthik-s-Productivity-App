import { groupByDay, inOneList, type ListedReminder } from '../../../domain/reminders/listGroups';
import { afterMove, dayKey, type OwnOrder } from '../../../domain/reminders/ownOrder';
import type { PutDown } from '../../../domain/reminders/putDown';
import { putOnDay } from '../../../domain/reminders/putOnDay';
import { parseIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderItem } from '../../../domain/reminders/types';
import { fillDays, turnOf, withoutDay } from '../components/calendarModel';
import type { CarryPlace, InHand } from './useCarry';

/** Where something would stand in the calendar, and how it looks there then. */
export interface CalendarPlace extends CarryPlace {
  /** The reminder itself. */
  id: string;
  /** YYYY-MM-DD, or null for "Any day". */
  day: string | null;
  /** All that stands there once it is put down, in its order. Nothing where it cannot stand. */
  items: ListedReminder[];
  /** What it is once it stands here. Null when it cannot. */
  becomes: PutDown | null;
  above: string | null;
  below: string | null;
}

/** What is in the hand stays on the page, hidden in its old place. A finger must not lose what it has pressed. */
export interface Held {
  item: ListedReminder;
  /** The number of its day on the page, or -1 for "Any day". It stays there when the week turns. */
  slot: number;
  /** Its place among the others of that day. */
  at: number;
}

export interface CalendarNow {
  reminders: readonly ReminderItem[];
  ownOrder: OwnOrder;
  now: Date;
}

/** Takes one out and puts it where another one stands, exactly as `reorderActiveReminders` does. */
function putWhere(reminders: ReminderItem[], id: string, targetId: string): ReminderItem[] {
  const to = reminders.findIndex((one) => one.id === targetId);
  const others = reminders.filter((one) => one.id !== id);
  others.splice(to, 0, ...reminders.filter((one) => one.id === id));
  return others;
}

/**
 * What it means to put one turn of a reminder on a day. `ids` are the others that stand there, and it goes
 * between the first `at` of them and the rest. The day is worked out as it will be then, so the gap is where
 * the reminder really lands, also where the clock decides that and not the hand.
 */
export function placeOnDay(
  turn: Pick<ListedReminder, 'reminder' | 'day'>,
  day: string | null,
  { ids, at }: { ids: readonly string[]; at: number },
  { reminders, ownOrder, now }: CalendarNow
): CalendarPlace {
  const { id } = turn.reminder;
  const name = day ?? 'anyDay';
  const beside: { above: string | null; below: string | null } = { above: null, below: null };
  const becomes = putOnDay(turn, day, now);
  if ('refuses' in becomes) {
    return { key: `not ${name}`, id, day, items: [], becomes: null, ...beside, refuses: becomes.refuses };
  }

  const { change, key } = becomes;
  let then = reminders.map((one) => (one.id === id ? { ...one, ...change } : one));
  let own = ownOrder;
  if (key) {
    // A later turn of a rhythm is not one of this group. It has its place on the day it comes next.
    const group = new Set(
      inOneList(groupByDay(then, now)).filter((item) => dayKey(item) === key).map(({ reminder }) => reminder.id)
    );
    beside.above = ids.slice(0, at).filter((one) => group.has(one)).at(-1) ?? null;
    beside.below = ids.slice(at).find((one) => group.has(one)) ?? null;
    const moved = afterMove(ownOrder, then, id, { key, ...beside }, now);
    own = moved.own;
    if (moved.savedTarget) then = putWhere(then, id, moved.savedTarget);
  }
  const items = day === null ? withoutDay(then, own) : fillDays([parseIsoDate(day)], then, now, own)[0].items;
  return { key: `${name}: ${items.map(({ reminder }) => reminder.id).join()}`, id, day, items, becomes, ...beside };
}

/**
 * What stands on a day while something is carried: all that will be there, with a gap for the one in the
 * hand, or else all that stays. Of a rhythm only the turn that was taken is gone from its day.
 */
export function whileCarried(
  day: string | null,
  items: readonly ListedReminder[],
  inHand: InHand<CalendarPlace> | null
): { items: readonly ListedReminder[]; gap?: string } {
  if (!inHand) return { items };
  const { id, place } = inHand;
  if (place?.becomes && place.day === day) return { items: place.items, gap: place.id };
  return { items: items.filter((item) => turnOf(item) !== id) };
}
