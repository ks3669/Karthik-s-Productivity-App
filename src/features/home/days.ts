import { planDay, type PlannedTask } from '../../domain/reminders/dayPlan';
import { clockTime, dayName, inSentence } from '../../domain/reminders/inWords';
import { groupByDay, type ListedReminder } from '../../domain/reminders/listGroups';
import { daysInOwnOrder, inOwnOrder, type OwnOrder } from '../../domain/reminders/ownOrder';
import { toIsoDate } from '../../domain/reminders/schedule';
import type { ReminderItem } from '../../domain/reminders/types';

/** So many of those left from earlier days are named, the newest ones. The others are counted. */
const FROM_BEFORE = 3;
/** So many are named for one day. */
const PER_DAY = 8;
/** What has no day fills Today up to this many lines. One of them is always named. */
const WITH_ANY_DAY = 6;

/** A line under "Today" or "Tomorrow": one reminder, or in few words how many more there are. */
export interface DayLine {
  key: string;
  words: string;
  /** Without one the line leads to the whole list. */
  reminder?: ReminderItem;
  /** "3:00 PM", "since yesterday", "any day". Empty when there is nothing to say. */
  when?: string;
  isLate?: boolean;
}

export interface HomeDays {
  today: DayLine[];
  tomorrow: DayLine[];
  /** One sentence about today, when the lines and the start card do not say it already. */
  said: string | null;
}

/** A reminder where `planDay` or `groupByDay` have put it. */
type Placed = Pick<ListedReminder, 'reminder' | 'day' | 'minutes' | 'late'>;

const titleOf = ({ reminder }: Placed) => reminder.title.trim() || 'Untitled';

/** The first or the last `max`. What is in `keep` is never cut, it takes the place next to the cut. */
function cut(tasks: PlannedTask[], max: number, from: 'start' | 'end', keep: readonly (PlannedTask | undefined)[]) {
  if (tasks.length <= max) return tasks;
  const others = tasks.filter((task) => !keep.includes(task));
  const room = Math.max(0, max - (tasks.length - others.length));
  const gone = new Set(from === 'start' ? others.slice(room) : others.slice(0, others.length - room));
  return tasks.filter((task) => !gone.has(task));
}

/** In the fewest words. The heading says the day, and how often it comes is said on the Reminders page. */
function whenOf({ day, minutes, late }: Placed, now: Date): string {
  const time = minutes === null ? '' : clockTime(minutes);
  if (day === null) return time ? `any day, ${time}` : 'any day';
  if (!late) return time;
  return `since ${day === toIsoDate(now) ? time : inSentence(dayName(day, now))}`;
}

function wasDoneToday(reminder: unknown, now: Date): boolean {
  const { completed, completedAt } = (reminder ?? {}) as Partial<ReminderItem>;
  return Boolean(completed && completedAt) && toIsoDate(new Date(completedAt!)) === toIsoDate(now);
}

/** Damaged data can hold an id twice, and two lines of a list may not share a key. */
function withOwnKeys(lines: DayLine[]): DayLine[] {
  const used = new Set<string>();
  return lines.map((line) => {
    let { key } = line;
    while (used.has(key)) key += '+';
    used.add(key);
    return { ...line, key };
  });
}

/**
 * The two days on Home. Late ones come first, then the clock decides, or the order somebody gave by hand.
 * The one on the start card is not listed again. It only reads what it is given: `planDay` and
 * `groupByDay` decide what is late and for today, so that Home and the Reminders page never disagree.
 */
export function homeDays(
  reminders: unknown,
  now: Date,
  { onCard = null, order = {} }: { onCard?: ReminderItem | null; order?: OwnOrder } = {}
): HomeDays {
  const plan = planDay(reminders, now);
  const groups = daysInOwnOrder(groupByDay(reminders, now), order);
  const isElsewhere = ({ reminder }: Placed) => reminder === onCard;

  const urgent = [...plan.earlier, ...plan.today].find(({ reminder }) => reminder.tag === 'Urgent');
  const next = plan.nextUp ?? plan.today.find((task) => !task.late);
  const named = new Set(
    [
      ...cut(plan.earlier, FROM_BEFORE, 'end', [urgent]),
      ...cut(plan.today, PER_DAY, 'start', [urgent, next])
    ].map(({ reminder }) => reminder)
  );

  const lineOf = (item: Placed): DayLine => ({
    key: item.reminder.id,
    words: titleOf(item),
    reminder: item.reminder,
    when: whenOf(item, now),
    isLate: item.late
  });
  const more = (count: number, where: string): DayLine[] =>
    count > 0 ? [{ key: `more ${where}`, words: `${count} more ${where}` }] : [];
  const unnamed = (tasks: PlannedTask[]) =>
    tasks.filter((task) => !named.has(task.reminder) && !isElsewhere(task)).length;

  const listed = groups.today.filter((item) => named.has(item.reminder) && !isElsewhere(item));
  const lines = listed.map(lineOf);
  const afterThoseFromBefore = listed.map((item) => item.day! < toIsoDate(now)).lastIndexOf(true) + 1;
  lines.splice(afterThoseFromBefore, 0, ...more(unnamed(plan.earlier), 'from before'));
  lines.push(...more(unnamed(plan.today), 'today'));

  const anyDay = groups.anyDay.filter((item) => !isElsewhere(item));
  const room = Math.max(1, WITH_ANY_DAY - lines.length);
  // A line that says "1 more" would take as much room as that one.
  const some = anyDay.length <= room + 1 ? anyDay : anyDay.slice(0, room);
  lines.push(...some.map(lineOf), ...more(anyDay.length - some.length, 'for any day'));

  const ahead = cut(plan.tomorrow, PER_DAY, 'start', []);
  const tomorrow = [
    ...inOwnOrder(ahead, order[`day:${ahead[0]?.day}`]).map(lineOf),
    ...more(plan.tomorrow.length - ahead.length, 'tomorrow')
  ];

  const sayAbout = (): string | null => {
    if (plan.earlier.length + plan.today.length === 0) {
      const isDone = Array.isArray(reminders) && reminders.some((reminder) => wasDoneToday(reminder, now));
      return isDone ? 'Everything for today is done.' : 'Nothing planned for today.';
    }
    const [first] = lines;
    if (!first) return 'Nothing else for today.';
    if (!next) return 'Nothing else coming up.';
    if (isElsewhere(next) || next.reminder === first.reminder) return null;
    // The time stands first: a long title is cut at its end.
    return `${next.minutes === null ? 'Any time today' : `Next at ${clockTime(next.minutes)}`}: ${titleOf(next)}`;
  };

  return {
    today: withOwnKeys(lines),
    tomorrow: tomorrow.length > 0 ? withOwnKeys(tomorrow) : [{ key: 'nothing', words: 'Nothing planned yet.' }],
    said: sayAbout()
  };
}
