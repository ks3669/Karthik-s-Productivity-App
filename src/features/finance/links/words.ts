import { nameToShare } from '../../../domain/finance/find';
import type { Cents, Day, Rhythm, Series } from '../../../domain/finance/types';
import { addDays, continueAfter } from '../../../domain/reminders/occurrence';
import { dayName, inSentence } from '../../../domain/reminders/inWords';
import { createEmptySchedule, parseIsoDate, toIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderSchedule } from '../../../domain/reminders/types';

const DOLLARS = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' });
/** "$1,450.00". Whether it went out or came in is said by the words around it. */
export const dollars = (amount: Cents): string => DOLLARS.format(Math.abs(amount) / 100);

/** How a reminder holds each rhythm. One that is missing here is never offered, rather than made wrong. */
const REPEATS: Partial<Record<Rhythm, Pick<ReminderSchedule, 'repeat' | 'customEvery' | 'customUnit'>>> = {
  weekly: { repeat: 'weekly' },
  'every two weeks': { repeat: 'custom', customEvery: 2, customUnit: 'weeks' },
  monthly: { repeat: 'monthly' },
  'every three months': { repeat: 'custom', customEvery: 3, customUnit: 'months' },
  yearly: { repeat: 'yearly' }
};

/**
 * When the reminder for this charge comes: on the day the next one is expected, and then in the same rhythm.
 * Nothing when a reminder cannot hold that.
 */
export function whenOf(series: Pick<Series, 'rhythm' | 'last' | 'next'>, today: Day): ReminderSchedule | null {
  const repeat = REPEATS[series.rhythm];
  const next = parseIsoDate(series.next);
  if (!repeat || toIsoDate(next) !== series.next) return null;
  const from = (date: Day): ReminderSchedule => ({ ...createEmptySchedule(), ...repeat, date });
  // Counted from the last charge, one on the 31st stays on the 31st, also when the next month is shorter.
  const counted = continueAfter(from(series.last), addDays(next, -1));
  // Today is also expected when a charge was due a day or two ago and the file ends before that. Then today is not its day.
  const first = counted && (counted.date === series.next || series.next === today) ? counted : from(series.next);
  // A statement is often older than a month. A reminder never begins on a day that is gone.
  return series.next >= today ? first : continueAfter(first, addDays(parseIsoDate(today), -1));
}

/** "next tomorrow", "next on Friday", "next on Jan 12". */
export function nextWords(day: Day, today: Day): string {
  const name = dayName(day, parseIsoDate(today));
  const said = inSentence(name);
  return said === name ? `next on ${name}` : `next ${said}`;
}

/**
 * What the reminder is called. It can go to the account of the person, so it takes `nameToShare` and never the name on
 * the page: without a known company that one is made of the words of the bank, and a number can be among them.
 */
export function reminderTitle(series: Series): string {
  const name = nameToShare(series);
  return /\bpayments?$/i.test(name) ? name : `${name} payment`;
}
