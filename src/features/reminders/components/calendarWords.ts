import { repeats } from '../../../domain/reminders/choosing';
import { clockTime, repeatWords, whenInFull } from '../../../domain/reminders/inWords';
import type { ListedReminder } from '../../../domain/reminders/listGroups';
import { addDays, startOfDay } from '../../../domain/reminders/occurrence';
import type { CalendarDay, CalendarView } from './calendarModel';

/**
 * What the calendar says. Its days and months have the names of the language the browser is set to.
 * `language` is only for the tests.
 */

/** "Dec 20 to 26", "Dec 27 to Jan 2". The year is said beside it. */
export function weekTitle(first: Date, last: Date, language?: string): string {
  const format = new Intl.DateTimeFormat(language, { month: 'short', day: 'numeric' });
  // As a range the browser would name both years around New Year, and that is too long for a heading.
  const title =
    first.getFullYear() === last.getFullYear()
      ? format.formatRange(first, last)
      : `${format.format(first)} – ${format.format(last)}`;
  return format.resolvedOptions().locale.startsWith('en') ? title.replace(/\s*–\s*/, ' to ') : title;
}

/** "December". The year is said beside it, and quieter. */
export const monthName = (month: Date, language?: string) => month.toLocaleDateString(language, { month: 'long' });

/** "Wed", or "W" where a phone has only room for that. */
export const weekdayName = (date: Date, language?: string, weekday: 'short' | 'narrow' = 'short') =>
  date.toLocaleDateString(language, { weekday });

/** What a day is called on its card, and what stands below that: "Tomorrow" and "Thursday", "January 8" and "Friday". */
export function dayNames(date: Date, now: Date, language?: string): { name: string; about: string } {
  const away = (['Yesterday', 'Today', 'Tomorrow'] as const).find(
    (_, at) => addDays(startOfDay(now), at - 1).getTime() === date.getTime()
  );
  const year = date.getFullYear() === now.getFullYear() ? undefined : 'numeric';
  return {
    name: away ?? date.toLocaleDateString(language, { month: 'long', day: 'numeric', year }),
    about: date.toLocaleDateString(language, { weekday: 'long' })
  };
}

/** "Wednesday, December 23", or "Wed, Dec 23" where there is little room. Another year is said too. */
export function dayTitle(date: Date, now: Date, { short = false } = {}, language?: string): string {
  const length = short ? 'short' : 'long';
  const year = date.getFullYear() === now.getFullYear() ? undefined : 'numeric';
  return date.toLocaleDateString(language, { weekday: length, month: length, day: 'numeric', year });
}

export const howMany = (count: number) => `${count} ${count === 1 ? 'task' : 'tasks'}`;

/** What a screen reader hears: "Today Wed · Dec 23, 2 tasks", in a month "Wednesday, December 23, 2 tasks, 1 done". */
export function dayLabel(
  { date, isToday, items }: CalendarDay,
  view: CalendarView,
  now: Date,
  done = 0,
  language?: string
): string {
  const count = [howMany(items.length), done > 0 && `${done} done`].filter(Boolean).join(', ');
  if (view === 'month') {
    return `${date.toLocaleDateString(language, { weekday: 'long', month: 'long', day: 'numeric' })}, ${count}`;
  }
  const weekday = weekdayName(date, language);
  const day = date.toLocaleDateString(language, { month: 'short', day: 'numeric' });
  const isTomorrow = date.getTime() === addDays(startOfDay(now), 1).getTime();
  const near = isToday ? 'Today' : isTomorrow ? 'Tomorrow' : null;
  return `${near ? `${near} ${weekday} · ${day}` : `${weekday} ${day}`}, ${count}`;
}

/** What stands in front of the title: "3 PM". A late one without a time says that it is late. */
export function timeInDay({ minutes, late }: ListedReminder): string {
  return minutes !== null ? clockTime(minutes, { short: true }) : late ? 'late' : '';
}

/**
 * What the mouse says about one: how often it comes, since when it is late, that it was moved often.
 * Only what cannot be seen there already, or every step of the mouse would open a hint.
 */
export function hintFor(item: ListedReminder, now: Date, { isCut = false } = {}): string | undefined {
  const { title, schedule, postponeCount = 0 } = item.reminder;
  const often = repeats(schedule) ? `Comes ${repeatWords(schedule)}` : '';
  const time = isCut && !item.late && item.minutes !== null ? clockTime(item.minutes) : '';
  const about = [
    [time, item.late ? whenInFull(item, now) : often].filter(Boolean).join('. '),
    postponeCount >= 2 ? `Moved ${postponeCount} times so far` : ''
  ];
  return [isCut ? title : '', about.filter(Boolean).join('. ')].filter(Boolean).join(' · ') || undefined;
}
