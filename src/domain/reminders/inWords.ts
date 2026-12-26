import { groupByDay, inOneList, type ListedReminder } from './listGroups';
import { addDays, startOfDay } from './occurrence';
import { formatShortCompletedDate, parseTimeMinutes } from './overdue';
import {
  MONTH_NAMES,
  SHORT_WEEKDAYS,
  createEmptySchedule,
  formatShortDate,
  formatTime12h,
  hasActiveSchedule,
  parseIsoDate,
  toIsoDate
} from './schedule';
import type { ReminderItem, ReminderSchedule } from './types';

/**
 * Days, times and repeats in plain words, the way a person would say them: "since yesterday",
 * "Friday, 10:00 AM", "every Monday". Days are given as YYYY-MM-DD, as they are saved.
 */

const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** What the heading above a line says already, so the line does not say it again. */
export type SaidAbove = 'today' | 'partOfToday' | 'anyDay' | 'thisDay';

const together = (...parts: Array<string | false>) => parts.filter(Boolean).join(', ');

/** The year is only worth saying for a day that is more than half a year away. */
function needsYear(date: Date, now: Date): boolean {
  const farAway = Math.abs(date.getTime() - now.getTime()) > 183 * 24 * 60 * 60 * 1000;
  return farAway && date.getFullYear() !== now.getFullYear();
}

/** "Today", "Tomorrow", "Yesterday", the weekday for the rest of the next seven days, else "Dec 29". */
export function dayName(day: string, now: Date): string {
  const inDays = (count: number) => toIsoDate(addDays(startOfDay(now), count));
  if (day === inDays(0)) return 'Today';
  if (day === inDays(1)) return 'Tomorrow';
  if (day === inDays(-1)) return 'Yesterday';
  const date = parseIsoDate(day);
  if (day > inDays(1) && day < inDays(7)) return WEEKDAYS[date.getDay()] ?? day;
  return formatShortDate(date, needsYear(date, now) ? now.getFullYear() : date.getFullYear());
}

/** The same words inside a sentence: "today", but still "Friday" and "Dec 29". */
export function inSentence(words: string): string {
  return /^(Today|Tomorrow|Yesterday|Any|Since|Done)\b/.test(words)
    ? words.charAt(0).toLowerCase() + words.slice(1)
    : words;
}

/** For a sentence like "It comes back …": "tomorrow", "on Friday", "on December 30". */
export function onDay(day: string, now: Date): string {
  const name = dayName(day, now);
  if (inSentence(name) !== name) return inSentence(name);
  if (WEEKDAYS.includes(name)) return `on ${name}`;
  const date = parseIsoDate(day);
  const year = needsYear(date, now) ? `, ${date.getFullYear()}` : '';
  return `on ${MONTH_NAMES[date.getMonth()]} ${date.getDate()}${year}`;
}

/** The day as a heading: "Wednesday, December 23", or "Wed, Dec 23" where there is little room. */
export function dayTitle(day: string, now: Date, { short = false } = {}): string {
  const date = parseIsoDate(day);
  const year = needsYear(date, now) ? `, ${date.getFullYear()}` : '';
  if (short) return `${SHORT_WEEKDAYS[date.getDay()]}, ${formatShortDate(date, date.getFullYear())}${year}`;
  return `${WEEKDAYS[date.getDay()]}, ${MONTH_NAMES[date.getMonth()]} ${date.getDate()}${year}`;
}

/** Minutes after midnight as "3:00 PM", or as "3 PM" where every letter counts. */
export function clockTime(minutes: number, { short = false } = {}): string {
  const time = formatTime12h(`${Math.floor(minutes / 60)}:${minutes % 60}`);
  return short ? time.replace(':00', '') : time;
}

/** The weekdays a weekly repeat falls on. Without chosen ones it is the weekday it began on. */
function repeatDays(schedule: ReminderSchedule): number[] {
  const chosen = Array.isArray(schedule.weeklyDays) ? schedule.weeklyDays : [];
  if (chosen.length > 0) return [0, 1, 2, 3, 4, 5, 6].filter((weekday) => chosen.includes(weekday));
  return schedule.date ? [parseIsoDate(schedule.date).getDay()].filter((weekday) => weekday >= 0) : [];
}

/**
 * How often it comes: "daily", "on weekdays", "every Mon, Wed", "monthly", "every 3 weeks". One
 * that comes once a week is "weekly" next to its day, and "every Monday" where no day is said.
 */
export function repeatWords(schedule: ReminderSchedule | null | undefined, dayIsSaid = false): string {
  switch (schedule?.repeat) {
    case 'daily':
    case 'monthly':
    case 'yearly':
      return schedule.repeat;
    case 'weekdays':
      return 'on weekdays';
    case 'weekly': {
      const days = repeatDays(schedule);
      if (days.length === 7) return 'daily';
      if (days.length > 1) return `every ${days.map((weekday) => SHORT_WEEKDAYS[weekday]).join(', ')}`;
      return dayIsSaid || days[0] === undefined ? 'weekly' : `every ${WEEKDAYS[days[0]]}`;
    }
    case 'custom': {
      // What is missing counts as "every 1 day", as it does where the days are worked out.
      const every = Math.max(1, schedule.customEvery || 1);
      const unit = schedule.customUnit || 'days';
      if (every > 1) return `every ${every} ${unit}`;
      return { days: 'daily', weeks: 'weekly', months: 'monthly', years: 'yearly' }[unit] ?? '';
    }
    default:
      return '';
  }
}

/**
 * When, right behind the words of a line, like the end of the sentence: "since yesterday",
 * "tomorrow, 10:00 AM, weekly". What the heading above says already is left out. So is the time of a
 * late one from an earlier day. Where there is room for it, as in the list, `whenInFull` says it.
 */
export function whenInLine(item: ListedReminder, now: Date, above?: SaidAbove): string {
  const time = item.minutes === null ? '' : clockTime(item.minutes);
  const often = repeatWords(item.reminder.schedule, true);
  if (item.day === null) return together(above !== 'anyDay' && 'any day', time, often);
  const day = inSentence(dayName(item.day, now));
  if (item.late) return together(`since ${day === 'today' && time ? time : day}`, often);
  const saysAnyTime = above === 'today' || above === 'thisDay';
  return together(!above && day, time || (saysAnyTime && 'any time'), often);
}

/** Everything about when, for a card, a hint or a late row: "Since yesterday, 5:00 PM", "Friday, 10:00 AM, weekly". */
export function whenInFull(item: ListedReminder, now: Date): string {
  const time = item.minutes !== null && clockTime(item.minutes);
  const often = repeatWords(item.reminder.schedule, true);
  if (item.day === null) return together('Any day', time, often);
  const day = dayName(item.day, now);
  if (!item.late) return together(day, time, often);
  return `Since ${together((day !== 'Today' || !time) && inSentence(day), time, often)}`;
}

/** A date and time that somebody just chose or typed: "Tomorrow, 5:00 PM", "every Monday, 9:00 AM". */
export function scheduleWords(schedule: ReminderSchedule | null | undefined, now: Date): string {
  if (!schedule || !hasActiveSchedule(schedule)) return '';
  const minutes = parseTimeMinutes(schedule.time);
  const time = minutes !== null && clockTime(minutes);
  if (schedule.date) return together(dayName(schedule.date, now), time, repeatWords(schedule, true));
  return together(repeatWords(schedule), time);
}

/**
 * What the button to add says behind "Add": "for tomorrow, 5 PM", "every Monday, 9 AM". Nothing when no day
 * and no time was understood. Every letter counts on a button, so a full hour is said without its minutes.
 */
export function addWhen(schedule: ReminderSchedule | null | undefined, now: Date): string {
  const words = inSentence(scheduleWords(schedule, now)).replace(/:00(?= [AP]M)/, '');
  return words && (schedule?.date || /^\d/.test(words)) ? `for ${words}` : words;
}

/**
 * One that a search found, done or not: "Yesterday, 5:00 PM". One that repeats has the day it is due,
 * and not the one on which it began.
 */
export function whenFound(reminder: ReminderItem, now: Date): string {
  const [listed] = inOneList(groupByDay([reminder], now));
  const { schedule } = reminder;
  return scheduleWords(listed?.day ? { ...createEmptySchedule(), ...schedule, date: listed.day } : schedule, now);
}

/** "done today", "done yesterday", "done Dec 19", or nothing when that was never saved. */
export function doneWords(reminder: ReminderItem, now: Date): string {
  return reminder.completedAt ? inSentence(formatShortCompletedDate(reminder.completedAt, now)) : '';
}
