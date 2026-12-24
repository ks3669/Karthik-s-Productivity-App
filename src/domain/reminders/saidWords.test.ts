import { describe, expect, it } from 'vitest';
import { applyPostponeToReminder } from './overdue';
import { addedWords, comesBackWords, moveOthersWords, movedTogetherWords, movedWords } from './saidWords';
import type { ReminderItem, ReminderSchedule, RepeatFrequency } from './types';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);

const reminder = (schedule: ReminderSchedule | null, extra: Partial<ReminderItem> = {}): ReminderItem => ({
  id: 'one',
  title: 'One',
  tag: 'General',
  completed: false,
  subReminders: [],
  schedule,
  ...extra
});
const on = (date: string | null, time: string | null = null, repeat: RepeatFrequency = 'none', more = {}): ReminderSchedule => ({
  date,
  time,
  repeat,
  ...more
});
const moved = (before: ReminderSchedule | null, after: ReminderSchedule | null) =>
  movedWords(reminder(before), reminder(after), NOW);

describe('after a reminder was moved', () => {
  it('names the new day when only the day is another one', () => {
    expect(moved(on('2026-12-22', '17:00'), on('2026-12-24', '17:00'))).toBe('Moved to tomorrow');
    expect(moved(null, on('2026-12-26'))).toBe('Moved to Saturday');
    expect(moved(on('2026-12-24', '10:00', 'daily'), on('2027-01-04', '10:00', 'daily'))).toBe('Moved to Jan 4');
  });

  it('does not mention a time that was over anyway', () => {
    expect(moved(on('2026-12-22', '08:00'), on('2026-12-23'))).toBe('Moved to today');
  });

  it('says everything when the time or the rhythm is new', () => {
    expect(moved(on('2026-12-24'), on('2026-12-24', '15:00'))).toBe('Set for tomorrow, 3:00 PM');
    expect(moved(null, on('2026-12-25', '10:00', 'weekly'))).toBe('Set for Friday, 10:00 AM, weekly');
    expect(moved(on('2026-12-24', '15:00'), on('2026-12-25'))).toBe('Set for Friday');
    expect(moved(on('2026-12-23', '17:00'), on('2026-12-23'))).toBe('Any time today is fine');
    expect(moved(on('2026-12-24', '17:00'), on('2026-12-24'))).toBe('Set for tomorrow');
    expect(moved(null, on(null, '15:00'))).toBe('Set for 3:00 PM');
  });

  it('says so when no day is left, and nothing when nothing changed', () => {
    expect(moved(on('2026-12-24', '15:00'), null)).toBe('Any day is fine now');
    expect(moved(on('2026-12-24', '15:00'), on('2026-12-24', '15:00'))).toBeNull();
    expect(moved(null, null)).toBeNull();
    expect(moved(on('2026-12-24', '', 'weekly', { weeklyDays: [] }), on('2026-12-24', null, 'weekly'))).toBeNull();
  });

  it('never promises a day on which it does not come', () => {
    const everyMonday = reminder(on('2026-12-21', null, 'weekly', { weeklyDays: [1] }));
    const tomorrow = applyPostponeToReminder(everyMonday, '2026-12-24', NOW);
    expect(movedWords(everyMonday, tomorrow, NOW)).toBe('Moved to Monday');
  });
});

describe('after several were moved together', () => {
  const late = (id: string, more = {}) => reminder(on('2026-12-21', '17:00'), { id, ...more });
  const toTomorrow = (item: ReminderItem) => applyPostponeToReminder(item, '2026-12-24', NOW);

  it('counts them', () => {
    expect(movedTogetherWords([late('a')].map(toTomorrow), NOW)).toBe('Moved to tomorrow');
    expect(movedTogetherWords(['a', 'b'].map((id) => toTomorrow(late(id))), NOW)).toBe('Both moved to tomorrow');
    expect(movedTogetherWords(['a', 'b', 'c'].map((id) => toTomorrow(late(id))), NOW)).toBe('All 3 moved to tomorrow');
  });

  it('leaves the day out when they do not all stand on the same one', () => {
    const everyMonday = late('m', { schedule: on('2026-12-21', null, 'weekly', { weeklyDays: [1] }) });
    expect(movedTogetherWords([late('a'), everyMonday].map(toTomorrow), NOW)).toBe('Both moved');
  });

  it('offers to take the other late ones along', () => {
    expect(moveOthersWords(1)).toBe('Move the other late one too');
    expect(moveOthersWords(4)).toBe('Move the other 4 late ones too');
  });
});

describe('after one was added', () => {
  it('says where to find it', () => {
    expect(addedWords(reminder(on('2026-12-24', '15:00')), NOW)).toBe('Added for tomorrow, 3:00 PM');
    expect(addedWords(reminder(on('2026-12-28', null, 'weekly', { weeklyDays: [1] })), NOW)).toBe('Added for Monday, weekly');
    expect(addedWords(reminder(null), NOW)).toBe('Added for any day');
    expect(addedWords(reminder(null, { tag: 'Urgent' }), NOW)).toBe('Added for today');
  });
});

describe('when a repeating one comes back', () => {
  const back = (schedule: ReminderSchedule | null) => comesBackWords(reminder(schedule), NOW.getTime(), NOW);

  it('names the next day, and nothing for one that does not repeat', () => {
    expect(back(on('2026-12-21', '08:00', 'daily'))).toBe('tomorrow');
    expect(back(on('2026-12-18', null, 'weekly', { weeklyDays: [5] }))).toBe('on Friday');
    expect(back(on('2026-12-01', null, 'monthly'))).toBe('on January 1');
    expect(back(on('2026-12-23'))).toBeNull();
    expect(back(null)).toBeNull();
  });
});
