import { dueOn, planDay, type PlannedTask } from '../../domain/reminders/dayPlan';
import { clockTime, dayName, inSentence } from '../../domain/reminders/inWords';
import { categoryOf, groupByDay, type ListedReminder } from '../../domain/reminders/listGroups';
import { addDays, startOfDay } from '../../domain/reminders/occurrence';
import { daysInOwnOrder, inOwnOrder, type OwnOrder } from '../../domain/reminders/ownOrder';
import { toIsoDate } from '../../domain/reminders/schedule';
import type { ReminderCategory, ReminderItem } from '../../domain/reminders/types';

/** So many of those left from earlier days are named, the newest ones. The others are counted. */
const FROM_BEFORE = 3;
/** So many are named for one day. */
const PER_DAY = 8;
/** What has no day fills Today up to this many lines. One of them is always named. */
const WITH_ANY_DAY = 6;
/** So many days after today stand in the row of days. */
const DAYS_AHEAD = 6;

/** A line under a day: one reminder, or in few words how many more there are. */
export interface DayLine {
  key: string;
  words: string;
  /** Without one the line leads to the whole list. */
  reminder?: ReminderItem;
  /** "3:00 PM", "since yesterday", "any day". Empty when there is nothing to say. */
  when?: string;
  isLate?: boolean;
}

/** One of the next days. */
export interface DayAhead {
  /** As YYYY-MM-DD. */
  day: string;
  /** What is due then, each by its category. Null for one that has none. */
  kinds: Array<ReminderCategory | null>;
  lines: DayLine[];
}

export interface HomeDays {
  today: DayLine[];
  /** Tomorrow and the days after it. */
  ahead: DayAhead[];
}

/** Today from far away: what the picture on Home says and shows of it. */
export interface DayAtAGlance {
  /** One sentence. */
  said: string;
  /** How much of today is done, from 0 to 1. The boat is as far as this. */
  done: number;
  /** Nothing is open that is for today or for any day. */
  isFree: boolean;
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

const NUMBERS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];

/** Says how the day looks, as a friend would: how much there is and when the next thing is, and never "overdue". */
export function dayAtAGlance(reminders: unknown, now: Date): DayAtAGlance {
  const { earlier, today, nextUp, undatedCount } = planDay(reminders, now);
  const left = earlier.length + today.length;
  const done = (Array.isArray(reminders) ? reminders : []).filter((reminder) => wasDoneToday(reminder, now)).length;

  const say = (): string => {
    if (left === 0) return done > 0 ? 'Everything for today is done.' : 'Nothing planned for today.';
    const things = NUMBERS[left] && `${NUMBERS[left]} ${left === 1 ? 'thing' : 'things'}`;
    if (!things) return 'A full day. One thing at a time.';
    if (today.length === 0) return `${things} left from before.`;
    if (nextUp?.minutes == null) return `${things} today.`;
    return `${things} today, ${left === 1 ? '' : 'the next '}at ${clockTime(nextUp.minutes)}.`;
  };
  return { said: say(), done: done / Math.max(1, done + left), isFree: left + undatedCount === 0 };
}

/**
 * The days on Home. Late ones come first, then the clock decides, or the order somebody gave by hand.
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

  const dayAhead = (_: unknown, at: number): DayAhead => {
    const date = addDays(startOfDay(now), at + 1);
    const day = toIsoDate(date);
    const due = dueOn(reminders, date);
    const some = inOwnOrder(cut(due, PER_DAY, 'start', []), order[`day:${day}`]).map(lineOf);
    const rest = more(due.length - some.length, at === 0 ? 'tomorrow' : 'on this day');
    return {
      day,
      kinds: due.map(({ reminder }) => categoryOf(reminder)),
      lines: due.length > 0 ? withOwnKeys([...some, ...rest]) : [{ key: 'nothing', words: 'Nothing planned yet.' }]
    };
  };

  return { today: withOwnKeys(lines), ahead: Array.from({ length: DAYS_AHEAD }, dayAhead) };
}
