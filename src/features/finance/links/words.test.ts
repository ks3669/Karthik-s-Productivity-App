import { expect, it } from 'vitest';
import type { Rhythm } from '../../../domain/finance/types';
import { nextOccurrenceAfter } from '../../../domain/reminders/occurrence';
import { parseIsoDate, toIsoDate } from '../../../domain/reminders/schedule';
import { dollars, nextWords, reminderTitle, whenOf } from './words';

const titleOf = (name: string) => reminderTitle({
  key: name.toUpperCase(), name, rhythm: 'monthly', amount: -1549, varies: false, rowIds: [], last: '2026-12-12', next: '2027-01-12', sure: true
});

/** The first four days on which the reminder really comes, asked the way the app asks. */
function days(rhythm: Rhythm, last: string, next: string, today = '2026-12-31'): string[] {
  const when = whenOf({ rhythm, last, next }, today);
  if (!when?.date) return [];
  const all = [when.date];
  while (all.length < 4) all.push(toIsoDate(nextOccurrenceAfter(when, parseIsoDate(all.at(-1)!))!));
  return all;
}

it('holds every rhythm as it is', () => {
  expect(days('weekly', '2026-12-28', '2027-01-04')).toEqual(['2027-01-04', '2027-01-11', '2027-01-18', '2027-01-25']);
  expect(days('every two weeks', '2026-12-24', '2027-01-07')).toEqual(['2027-01-07', '2027-01-21', '2027-02-04', '2027-02-18']);
  expect(days('monthly', '2026-12-12', '2027-01-12')).toEqual(['2027-01-12', '2027-02-12', '2027-03-12', '2027-04-12']);
  expect(days('every three months', '2026-11-05', '2027-02-05')).toEqual(['2027-02-05', '2027-05-05', '2027-08-05', '2027-11-05']);
  expect(days('yearly', '2026-03-09', '2027-03-09')).toEqual(['2027-03-09', '2028-03-09', '2029-03-09', '2030-03-09']);
});

it('keeps the 31st when the next month is shorter', () => {
  expect(days('monthly', '2027-01-31', '2027-02-28', '2027-02-01')).toEqual(['2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31']);
});

it('believes the expected day when it is not the one the calendar would give', () => {
  // The last one came two days late, over a weekend.
  expect(days('monthly', '2026-12-03', '2027-01-01')[0]).toBe('2027-01-01');
});

it('keeps the 1st for a rent that was due yesterday and is not in the file yet', () => {
  expect(days('monthly', '2026-12-01', '2027-01-02', '2027-01-02')).toEqual(['2027-02-01', '2027-03-01', '2027-04-01', '2027-05-01']);
  expect(days('monthly', '2026-12-02', '2027-01-02', '2027-01-02')[0]).toBe('2027-01-02');
});

it('never begins on a day that is gone, and keeps the rhythm', () => {
  expect(days('monthly', '2026-09-12', '2026-10-12')).toEqual(['2027-01-12', '2027-02-12', '2027-03-12', '2027-04-12']);
  expect(days('every two weeks', '2026-11-26', '2026-12-10')[0]).toBe('2027-01-07');
  expect(days('monthly', '2026-11-30', '2026-12-31', '2026-12-30')[0]).toBe('2026-12-31');
});

it('offers nothing for a rhythm or a day it does not know', () => {
  expect(whenOf({ rhythm: 'every blue moon' as Rhythm, last: '2026-12-01', next: '2027-01-01' }, '2026-12-31')).toBeNull();
  for (const next of ['', 'soon', '2027-02-31']) expect(whenOf({ rhythm: 'monthly', last: '2026-12-01', next }, '2026-12-31')).toBeNull();
});

it('says money, days and names plainly', () => {
  expect([dollars(-1549), dollars(-145000), dollars(5)]).toEqual(['$15.49', '$1,450.00', '$0.05']);
  expect(nextWords('2027-01-12', '2026-12-31')).toBe('next on Jan 12');
  expect(nextWords('2026-12-31', '2026-12-31')).toBe('next today');
  expect(nextWords('2027-01-01', '2026-12-31')).toBe('next tomorrow');
  expect(nextWords('2027-01-04', '2026-12-31')).toBe('next on Monday');
  expect(nextWords('2027-11-05', '2026-12-31')).toBe('next on Nov 5, 2027');
  expect([titleOf('Netflix'), titleOf('Verizon Wireless Payments')]).toEqual(['Netflix payment', 'Verizon Wireless Payments']);
});
