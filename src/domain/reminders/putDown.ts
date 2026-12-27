import { withDay } from './choosing';
import { nowAndAhead, partOf, partsOfToday, timeInPart, type DayPartId } from './dayParts';
import { clockTime, dayName, inSentence } from './inWords';
import { CATEGORY_ORDER, categoryOf, groupByDay, inOneList, type ListedReminder } from './listGroups';
import { addDays } from './occurrence';
import { parseTimeMinutes } from './overdue';
import { categoryKey, dayKey, type OrderKey } from './ownOrder';
import { createEmptySchedule, toIsoDate } from './schedule';
import {
  REMINDER_CATEGORY_LABELS,
  type ReminderCategory,
  type ReminderItem,
  type ReminderSchedule
} from './types';

/**
 * A group of the list that something can be put into. "Later" has many days below one heading, and "now" is
 * all of today that does not have to wait for its hour.
 */
export type PlaceGroup =
  | 'today'
  | 'now'
  | 'anyDay'
  | 'later'
  | `category:${ReminderCategory | 'none'}`
  | `part:${DayPartId | 'anyTime'}`;

/** What a reminder is once it has been put down somewhere. */
export interface PutDown {
  /** Another day or time, or another category. Empty when only its place is new. */
  change: Partial<Pick<ReminderItem, 'schedule' | 'category'>>;
  /** The group whose order it goes into. Null where only the clock decides. */
  key: OrderKey | null;
  /** What it becomes there: "tomorrow", "Finance", "6 PM". Empty when that is nothing new. */
  words: string;
}

/** Why it cannot stand there. */
export interface Refused {
  refuses: string;
}

const DAY_PARTS: readonly DayPartId[] = ['morning', 'afternoon', 'evening', 'night'];

function standing(reminder: ReminderItem, now: Date): ListedReminder {
  const [item] = inOneList(groupByDay([reminder], now));
  if (!item) throw new Error('Only open reminders can be moved');
  return item;
}

/**
 * What becomes of a reminder that somebody carries into a group and puts down between `above` and
 * `below`, which are null at the ends of the group. It says what is really true then: "every weekday"
 * that is put on a Saturday stands on Monday, and so the answer is "Monday". It changes nothing.
 */
export function putDown(
  was: ListedReminder,
  { group, above, below }: { group: PlaceGroup; above: ListedReminder | null; below: ListedReminder | null },
  now: Date
): PutDown | Refused {
  const { reminder } = was;
  const today = toIsoDate(now);
  const isToday = was.group === 'today' && was.day === today;

  const stays = (key: OrderKey | null): PutDown => ({ change: {}, key, words: '' });
  const becomes = (schedule: ReminderSchedule, day: string, words?: string): PutDown => {
    const is = standing({ ...reminder, schedule }, now);
    const isThere = is.day === day && words !== undefined;
    return { change: { schedule }, key: dayKey(is), words: isThere ? words : inSentence(dayName(is.day ?? day, now)) };
  };
  const goesTo = (day: string) => becomes(withDay(reminder.schedule, day, now), day);

  if (group === 'today') return was.group === 'today' ? stays('today') : goesTo(today);

  if (group === 'now') return putNow();

  if (group === 'anyDay') {
    if (was.group === 'anyDay') return stays('anyDay');
    const isFree = standing({ ...reminder, schedule: null }, now).group === 'anyDay';
    if (isFree) return { change: { schedule: null }, key: 'anyDay', words: 'any day' };
    // Without a day these belong to today, and no place in the list can change that.
    return { refuses: reminder.tag === 'Urgent' ? 'Urgent ones without a day stay in Today' : 'It is marked for today' };
  }

  if (group === 'later') {
    const days = [above, below].flatMap((one) => (one?.group === 'later' && one.day ? [one.day] : []));
    const isBesideItsDay = was.group === 'later' && (days.length === 0 || days.includes(was.day!));
    return isBesideItsDay ? stays(dayKey(was)) : goesTo(days[0] ?? toIsoDate(addDays(now, 1)));
  }

  const part = DAY_PARTS.find((id) => group === `part:${id}`);
  if (part || group === 'part:anyTime') return putAtTime(part);

  function putNow(): PutDown | Refused {
    // What stands here already keeps its time. What would still have to wait for its hour gives that up.
    const isAhead = (item: ListedReminder) => nowAndAhead([item], now).ahead.some(({ items }) => items.length > 0);
    if (was.group === 'today') return isAhead(was) ? putAtTime(undefined) : stays('today');
    const itsDay = standing({ ...reminder, schedule: withDay(reminder.schedule, today, now) }, now);
    return isAhead(itsDay) ? putAtTime(undefined) : goesTo(today);
  }

  function putAtTime(part: DayPartId | undefined): PutDown | Refused {
    if (!part) {
      if (was.group === 'today' && !(isToday && was.minutes !== null)) return stays('today');
      const schedule = isToday ? reminder.schedule ?? createEmptySchedule() : withDay(reminder.schedule, today, now);
      return becomes({ ...schedule, time: null }, today, 'any time');
    }

    const itsPart = partsOfToday([was], now).parts.find(({ items }) => items.length > 0);
    if (itsPart?.id === part) return stays(null);
    // From another day it keeps its own hour, when that belongs to this part and is still to come.
    const itsHour = !isToday && was.minutes !== null && was.minutes > now.getHours() * 60 + now.getMinutes();
    const isItsPart = itsHour && partOf(was.minutes!) === part;
    const time = isItsPart ? reminder.schedule!.time : timeInPart(part, now);
    if (time === null) return { refuses: 'It is too late for that today' };
    // A rhythm that comes today anyway goes on as before, only at another time.
    const schedule = isToday && reminder.schedule && reminder.schedule.repeat !== 'none'
      ? reminder.schedule
      : withDay(reminder.schedule, today, now);
    const words = clockTime(parseTimeMinutes(time)!, { short: true });
    return { ...becomes({ ...schedule, time }, today, words), key: null };
  }

  const category = CATEGORY_ORDER.find((one) => categoryKey(one) === group) ?? null;
  if (category === categoryOf(reminder)) return stays(categoryKey(category));
  return {
    change: { category },
    key: categoryKey(category),
    words: category ? REMINDER_CATEGORY_LABELS[category] : 'No category'
  };
}
