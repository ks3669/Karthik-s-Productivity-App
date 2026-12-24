import { isOpenReminder, planDay } from './dayPlan';
import { addDays, nextOccurrenceAfter, startOfDay } from './occurrence';
import { parseTimeMinutes } from './overdue';
import { toIsoDate } from './schedule';
import type { ReminderCategory, ReminderItem } from './types';

/**
 * Where every open reminder stands on the Reminders page. Nothing here reads the clock or
 * changes what it is given: the same reminders at the same moment always stand the same way.
 */

/** The three parts of the list: what is for today, what has no day, and what comes later. */
export type ListGroup = 'today' | 'anyDay' | 'later';

/** One open reminder in its place. */
export interface ListedReminder {
  reminder: ReminderItem;
  group: ListGroup;
  /**
   * The day it stands for, as YYYY-MM-DD: when it is due, for a late one when it was due, for a
   * repeating one the next day it comes. Null under "Any day".
   */
  day: string | null;
  /** Minutes after midnight (540 is 9:00 AM), or null when it has no time. */
  minutes: number | null;
  /** True once its time has passed. */
  late: boolean;
}

export interface ListGroups {
  /** Late ones first, the oldest on top. Then by the clock, and last what has no time. */
  today: ListedReminder[];
  /** What looks important first, then what has waited longest. */
  anyDay: ListedReminder[];
  /** Day by day, each day by the clock. */
  later: ListedReminder[];
}

/** The order the groups of categories stand in. What has no category comes after them. */
export const CATEGORY_ORDER: readonly ReminderCategory[] = [
  'work',
  'finance',
  'home',
  'health',
  'errands',
  'travel',
  'study'
];

export interface CategoryGroup {
  /** Null for the reminders without a category. */
  category: ReminderCategory | null;
  items: ListedReminder[];
}

const MINUTES_IN_DAY = 24 * 60;

/** Words that usually mean it matters. They are only read here, on the device. */
const IMPORTANT_WORDS =
  /\b(passports?|visas?|tax(es)?|insurance|licen[cs]es?|permits?|deadlines?|exams?|doctors?|hospital|medicines?|prescriptions?|contracts?|lease|loans?|mortgage)\b|\b(pay|parking)\b.*\bfines?\b/i;

/** A guess from the words of a title, to be offered as a guess and never as a fact. */
export function looksImportant(reminder: ReminderItem): boolean {
  return IMPORTANT_WORDS.test(reminder.title);
}

/** Earlier first. What has no time comes after the timed ones of its day. */
function byDayThenTime(a: ListedReminder, b: ListedReminder): number {
  if (a.day !== b.day) return (a.day ?? '') < (b.day ?? '') ? -1 : 1;
  return (a.minutes ?? MINUTES_IN_DAY) - (b.minutes ?? MINUTES_IN_DAY);
}

/**
 * Puts every open reminder into exactly one group. What is late or due today comes from
 * `planDay`, so this page and Home can never disagree. A damaged entry hides no other one: when
 * its day cannot be read it stands under "Any day", where it is seen.
 *
 * The order of the saved list is the order a person gave by dragging. It decides wherever the
 * clock has nothing to say. New reminders are put at the front of that list, so what has waited
 * longest is at its end, and "Any day" is read from there.
 */
export function groupByDay(reminders: unknown, now: Date): ListGroups {
  const open = (Array.isArray(reminders) ? reminders : []).filter(isOpenReminder);
  const plan = planDay(open, now);
  const today = [...plan.earlier, ...plan.today].map(
    (task): ListedReminder => ({ ...task, group: 'today' })
  );

  const placed = new Set(today.map((item) => item.reminder));
  const anyDay: ListedReminder[] = [];
  const later: ListedReminder[] = [];
  for (const reminder of open) {
    if (placed.has(reminder)) continue;
    const next = nextOccurrenceAfter(reminder.schedule, startOfDay(now));
    const item = { reminder, minutes: parseTimeMinutes(reminder.schedule?.time), late: false };
    if (next) later.push({ ...item, group: 'later', day: toIsoDate(next) });
    else anyDay.push({ ...item, group: 'anyDay', day: null });
  }

  anyDay.reverse();
  anyDay.sort((a, b) => Number(looksImportant(b.reminder)) - Number(looksImportant(a.reminder)));
  later.sort(byDayThenTime);
  return { today, anyDay, later };
}

/** One line after the other without headings, for a search or a filter. */
export function inOneList({ today, anyDay, later }: ListGroups): ListedReminder[] {
  return [...today, ...anyDay, ...later];
}

/** Its category, or null when it has none that the app knows. */
export function categoryOf(reminder: ReminderItem): ReminderCategory | null {
  return CATEGORY_ORDER.find((category) => category === reminder.category) ?? null;
}

/**
 * The same reminders by category, in the order they came in. Every category is there, also the
 * empty ones, so their numbers can be shown. A category the app does not know counts as none.
 */
export function groupByCategory(listed: readonly ListedReminder[]): CategoryGroup[] {
  return [...CATEGORY_ORDER, null].map((category) => ({
    category,
    items: listed.filter((item) => categoryOf(item.reminder) === category)
  }));
}

/**
 * Shares groups out over two pages, as equal in length as they can be without changing the order
 * or cutting a group in two. A heading takes as much room as two lines.
 */
export function onTwoPages<Group extends { items: readonly unknown[] }>(groups: readonly Group[]): [Group[], Group[]] {
  const lengthOf = (some: readonly Group[]) => some.reduce((sum, { items }) => sum + items.length + 2, 0);
  const all = lengthOf(groups);
  let best = groups.length;
  for (let cut = groups.length; cut > 0; cut -= 1) {
    const uneven = (at: number) => Math.abs(all - 2 * lengthOf(groups.slice(0, at)));
    if (uneven(cut) < uneven(best)) best = cut;
  }
  return [groups.slice(0, best), groups.slice(best)];
}

/**
 * True when only the person's own order decides which of the two stands first. Then one can be
 * dragged to the place of the other. Everywhere else the clock would put it back.
 */
export function canTradePlaces(a: ListedReminder, b: ListedReminder): boolean {
  if (a.group !== b.group) return false;
  if (a.group === 'anyDay') return looksImportant(a.reminder) === looksImportant(b.reminder);
  return a.day === b.day && a.minutes === b.minutes;
}

/**
 * What comes later is folded behind the next week or so, because it comes up again by itself.
 * Urgent ones are never folded away, and neither are the ones in `keep`, which somebody just moved.
 */
export function foldLater(
  later: readonly ListedReminder[],
  now: Date,
  { roomy = false, keep = new Set() }: { roomy?: boolean; keep?: ReadonlySet<string> } = {}
): { shown: ListedReminder[]; folded: ListedReminder[] } {
  const inOneWeek = toIsoDate(addDays(startOfDay(now), 7));
  const soon = later.filter((item) => item.day !== null && item.day <= inOneWeek).length;
  const room = Math.max(Math.min(soon, roomy ? 14 : 8), Math.min(later.length, 5));
  // A line that says "2 more" would take as much room as the two.
  if (later.length - room <= 2) return { shown: [...later], folded: [] };

  const stays = ({ reminder }: ListedReminder, index: number) =>
    index < room || reminder.tag === 'Urgent' || keep.has(reminder.id);
  return {
    shown: later.filter(stays),
    folded: later.filter((item, index) => !stays(item, index))
  };
}
