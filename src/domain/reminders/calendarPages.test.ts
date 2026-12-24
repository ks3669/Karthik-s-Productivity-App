import { describe, expect, it } from 'vitest';
import {
  dayByKey,
  dayNumber,
  isOnPage,
  pageName,
  pageOf,
  pageWith,
  turnedPage,
  weeksOf,
  type CalendarPage
} from './calendarPages';

/** Wednesday December 23, 2026. */
const NOW = new Date(2026, 11, 23, 9, 40);

/** The pages that come one after the other when the same arrow is pressed again and again. */
const turns = (page: CalendarPage, step: 1 | -1, count: number, now = NOW) => {
  const pages: CalendarPage[] = [];
  for (let i = 0; i < count; i += 1) pages.push((page = turnedPage(page, step, now)));
  return pages;
};

describe('the pages of the calendar', () => {
  it('begin with this week and show six weeks from Sunday to Saturday', () => {
    const weeks = weeksOf(null, NOW);
    expect(weeks).toHaveLength(6);
    expect(weeks[0]).toEqual([20, 21, 22, 23, 24, 25, 26].map((day) => `2026-12-${day}`));
    expect(weeks[5][6]).toBe('2027-01-30');
  });

  it('show every day of a month on its own page, whatever weekday it begins with', () => {
    for (let month = 1; month <= 12; month += 1) {
      const page = `2027-${String(month).padStart(2, '0')}`;
      const last = new Date(2027, month, 0).getDate();
      expect(weeksOf(page, NOW).flat().filter((day) => day.startsWith(page))).toHaveLength(last);
    }
  });

  it('lose and double no day where the clock changes', () => {
    const days = weeksOf('2026-10', NOW).flat();
    expect(new Set(days).size).toBe(42);
    expect([...days].sort()).toEqual(days);
  });

  it('follow each other, with the first one in its place between the months', () => {
    expect(turns(null, 1, 3)).toEqual(['2027-01', '2027-02', '2027-03']);
    expect(turns('2027-02', -1, 5)).toEqual(['2027-01', null, '2026-12', '2026-11', '2026-10']);
    expect(turns('2026-11', 1, 3)).toEqual(['2026-12', null, '2027-01']);
  });

  it('never show the same weeks twice in a row', () => {
    // Tuesday December 1: the month begins with this week, so there is no other page for it.
    expect(turns('2027-01', -1, 2, new Date(2026, 11, 1))).toEqual([null, '2026-11']);
    expect(turns('2026-11', 1, 2, new Date(2026, 11, 1))).toEqual([null, '2027-01']);
    // Wednesday December 30: January begins with this week too.
    expect(turns(null, 1, 1, new Date(2026, 11, 30))).toEqual(['2027-02']);
    expect(turns('2027-02', -1, 2, new Date(2026, 11, 30))).toEqual([null, '2026-12']);
    expect(pageOf('2027-01', new Date(2026, 11, 30))).toBeNull();
  });

  it('are found by a day', () => {
    expect(pageWith('2027-01-30', NOW)).toBeNull();
    expect(pageWith('2027-01-31', NOW)).toBe('2027-01');
    expect(pageWith('2026-12-20', NOW)).toBeNull();
    expect(pageWith('2026-12-19', NOW)).toBe('2026-12');
    expect(isOnPage('2026-12-19', '2026-12', NOW)).toBe(true);
    expect(isOnPage('2026-12-19', null, NOW)).toBe(false);
  });

  it('say which months they show', () => {
    expect(pageName(null, NOW)).toBe('December and January');
    expect(pageName('2027-03', NOW)).toBe('March 2027');
    // The week begins in December, but those days are over.
    expect(pageName(null, new Date(2027, 0, 1))).toBe('January and February');
    expect(pageName(null, new Date(2026, 11, 28))).toBe('December to February');
    // February 2026 begins on a Sunday and has 28 days, so there is room for two weeks of March.
    expect(pageName(null, new Date(2026, 1, 1))).toBe('February and March');
  });

  it('name the month where one begins', () => {
    expect(['2026-12-31', '2027-01-01', '2027-01-02'].map(dayNumber)).toEqual(['31', 'Jan 1', '2']);
  });
});

describe('the keyboard', () => {
  it('goes by days, weeks, months and years', () => {
    expect(dayByKey('2026-12-31', 'ArrowRight')).toBe('2027-01-01');
    expect(dayByKey('2026-12-23', 'ArrowLeft')).toBe('2026-12-22');
    expect(dayByKey('2026-12-23', 'ArrowDown')).toBe('2026-12-30');
    expect(dayByKey('2026-12-23', 'ArrowUp')).toBe('2026-12-16');
    expect(dayByKey('2026-12-23', 'Home')).toBe('2026-12-20');
    expect(dayByKey('2026-12-23', 'End')).toBe('2026-12-26');
    expect(dayByKey('2026-12-23', 'PageUp')).toBe('2026-11-23');
    expect(dayByKey('2026-12-23', 'PageDown', true)).toBe('2027-12-23');
    expect(dayByKey('2026-12-23', 'a')).toBeNull();
  });

  it('stays in the month it goes to when that is shorter', () => {
    expect(dayByKey('2027-01-31', 'PageDown')).toBe('2027-02-28');
    expect(dayByKey('2028-02-29', 'PageDown', true)).toBe('2029-02-28');
  });
});
