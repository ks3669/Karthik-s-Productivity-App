import { describe, expect, it } from 'vitest';
import type { ListedReminder } from '../../../domain/reminders/listGroups';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import type { CalendarDay } from './calendarModel';
import { dayLabel, dayNames, dayTitle, hintFor, monthName, timeInDay, weekTitle, weekdayName } from './calendarWords';

/** Wednesday December 23, 2026, 9:40. */
const NOW = new Date(2026, 11, 23, 9, 40);
const US = 'en-US';
const day = (month: number, date: number, year = 2026) => new Date(year, month - 1, date);

function listed(
  { day: itsDay = '2026-12-24', minutes = null, late = false }: Partial<ListedReminder> = {},
  schedule: Partial<ReminderSchedule> = {},
  more: Partial<ReminderItem> = {}
): ListedReminder {
  const reminder: ReminderItem = {
    id: 'a',
    title: 'Water the plants',
    tag: 'General',
    completed: false,
    subReminders: [],
    schedule: { date: itsDay, time: null, repeat: 'none', ...schedule },
    ...more
  };
  return { reminder, group: 'later', day: itsDay, minutes, late };
}

describe('the name of a week', () => {
  it('says its first and last day in a few letters', () => {
    expect(weekTitle(day(12, 20), day(12, 26), US)).toBe('Dec 20 to 26');
    expect(weekTitle(day(11, 29), day(12, 5), US)).toBe('Nov 29 to Dec 5');
    // Around New Year it still says no year. That stands beside it.
    expect(weekTitle(day(12, 27), day(1, 2, 2027), US)).toBe('Dec 27 to Jan 2');
  });

  it('follows the language of the browser', () => {
    expect(weekTitle(day(12, 20), day(12, 26), 'en-GB')).toBe('20 to 26 Dec');
    expect(weekTitle(day(12, 20), day(12, 26), 'de')).toMatch(/^20\.\s?–\s?26\. Dez/);
    expect(weekTitle(day(12, 27), day(1, 2, 2027), 'de')).toMatch(/^27\. Dez\.? – 2\. Jan/);
    expect(monthName(day(12, 1), 'de')).toBe('Dezember');
    expect(dayNames(day(1, 8, 2027), NOW, 'de')).toEqual({ name: '8. Januar 2027', about: 'Freitag' });
    expect(weekdayName(day(12, 23), 'de')).toMatch(/^Mi/);
    expect(dayTitle(day(12, 23), NOW, {}, 'de')).toBe('Mittwoch, 23. Dezember');
  });
});

describe('the name of a day', () => {
  it('is the day in full, or short on a phone, and says another year', () => {
    expect(monthName(day(12, 1), US)).toBe('December');
    expect([weekdayName(day(12, 23), US), weekdayName(day(12, 23), US, 'narrow')]).toEqual(['Wed', 'W']);
    expect(dayTitle(day(12, 23), NOW, {}, US)).toBe('Wednesday, December 23');
    expect(dayTitle(day(12, 23), NOW, { short: true }, US)).toBe('Wed, Dec 23');
    expect(dayTitle(day(1, 1, 2027), NOW, {}, US)).toBe('Friday, January 1, 2027');
  });

  it('is what a screen reader hears, with the number of tasks', () => {
    const withItems = (date: Date, count: number, isToday = false): CalendarDay => ({
      iso: '',
      date,
      isToday,
      isOver: false,
      items: Array(count).fill(listed())
    });
    const inWeek = (one: CalendarDay, now = NOW) => dayLabel(one, 'week', now, 0, US);
    expect(inWeek(withItems(day(12, 23), 4, true))).toBe('Today Wed · Dec 23, 4 tasks');
    expect(inWeek(withItems(day(12, 24), 1))).toBe('Tomorrow Thu · Dec 24, 1 task');
    expect(inWeek(withItems(day(12, 25), 0))).toBe('Fri Dec 25, 0 tasks');
    expect(dayLabel(withItems(day(12, 24), 2), 'month', NOW, 0, US)).toBe('Thursday, December 24, 2 tasks');
    expect(dayLabel(withItems(day(12, 24), 2), 'month', NOW, 1, US)).toBe('Thursday, December 24, 2 tasks, 1 done');
    // On the last day of a month, tomorrow is in the next one.
    const newYear = withItems(day(1, 1, 2027), 1);
    expect(inWeek(newYear, new Date(2026, 11, 31, 23, 0))).toBe('Tomorrow Fri · Jan 1, 1 task');
  });
});

describe('the card of a day', () => {
  it('says how near it is, and else which day it is', () => {
    const names = (date: Date) => Object.values(dayNames(date, NOW, US));
    expect(names(day(12, 22))).toEqual(['Yesterday', 'Tuesday']);
    expect(names(day(12, 23))).toEqual(['Today', 'Wednesday']);
    expect(names(day(12, 24))).toEqual(['Tomorrow', 'Thursday']);
    expect(names(day(12, 30))).toEqual(['December 30', 'Wednesday']);
    expect(names(day(1, 1, 2027))).toEqual(['January 1, 2027', 'Friday']);
  });
});

describe('the words of one reminder', () => {
  it('says the time in a few letters, and that it is late where there is no time to say it with', () => {
    expect(timeInDay(listed({ minutes: 480 }))).toBe('8 AM');
    expect(timeInDay(listed({ minutes: 930 }))).toBe('3:30 PM');
    expect(timeInDay(listed({ minutes: 1020, late: true }))).toBe('5 PM');
    expect(timeInDay(listed({ late: true }))).toBe('late');
    expect(timeInDay(listed())).toBe('');
  });

  it('gives a hint only where there is more to say than can be seen', () => {
    const daily = { repeat: 'daily' } as const;
    expect(hintFor(listed(), NOW)).toBeUndefined();
    expect(hintFor(listed({ minutes: 480 }), NOW)).toBeUndefined();
    expect(hintFor(listed({ minutes: 480 }, daily), NOW)).toBe('Comes daily');
    expect(hintFor(listed({}, { repeat: 'weekly', weeklyDays: [1, 4] }), NOW)).toBe('Comes every Mon, Thu');
    // Moved once can happen to anybody.
    expect(hintFor(listed({}, {}, { postponeCount: 1 }), NOW)).toBeUndefined();
    expect(hintFor(listed({}, {}, { postponeCount: 3 }), NOW)).toBe('Moved 3 times so far');
  });

  it('says since when it is late, and how often it was moved', () => {
    const invoice = listed({ day: '2026-12-22', minutes: 1020, late: true }, { time: '17:00' }, { postponeCount: 2 });
    expect(hintFor(invoice, NOW)).toBe('Since yesterday, 5:00 PM. Moved 2 times so far');
    const plants = listed({ day: '2026-12-23', minutes: 480, late: true }, { time: '08:00', repeat: 'daily' });
    expect(hintFor(plants, NOW)).toBe('Since 8:00 AM, daily');
  });

  it('begins with the whole title where there is only room for its beginning', () => {
    const isCut = { isCut: true };
    expect(hintFor(listed(), NOW, isCut)).toBe('Water the plants');
    expect(hintFor(listed({ minutes: 480 }, { repeat: 'daily' }), NOW, isCut)).toBe(
      'Water the plants · 8:00 AM. Comes daily'
    );
    expect(hintFor(listed({ day: '2026-12-22', late: true }), NOW, isCut)).toBe('Water the plants · Since yesterday');
  });
});
