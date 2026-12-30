import { expect, it } from 'vitest';
import { cleanConversationalNoiseLine, parseReminderDraft } from './parseReminder';
import { readReminder } from './readReminder';

it('extracts local dates across a year boundary without changing the reference date', () => {
  const reference = new Date(2026, 11, 31, 20);
  const line = 'Urgent: submit report tomorrow at 12 am';
  expect(readReminder(line, reference)).toEqual({
    title: 'Submit report', date: '2027-01-01', time: '00:00', tag: 'Urgent'
  });
  expect(reference.getDate()).toBe(31);
});

it('ignores page markers and leaves unscheduled text undated', () => {
  expect(cleanConversationalNoiseLine('Page 2 of 9')).toBe('');
  expect(readReminder('Read proposal', new Date())).toEqual({
    title: 'Read proposal', date: null, time: null, tag: 'General'
  });
});

it('parses natural typed reminder and strips date/time cleanly', () => {
  const ref = new Date(2026, 11, 22, 10, 0); // Tue Dec 22, 2026 10:00 AM
  const res = parseReminderDraft('Call dentist tomorrow 8pm', ref);
  expect(res.title).toBe('Call dentist');
  expect(res.rawTitle).toBe('Call dentist tomorrow 8pm');
  expect(res.didStrip).toBe(true);
  expect(res.schedule).toEqual({
    date: '2026-12-23',
    time: '20:00',
    repeat: 'none'
  });
});

it('strips tonight, relative durations, weekdays, part-of-day, and repeat phrases', () => {
  const ref = new Date(2026, 11, 22, 10, 0); // Tue Dec 22, 2026
  expect(parseReminderDraft('Pay rent every month', ref)).toMatchObject({
    title: 'Pay rent',
    schedule: { repeat: 'monthly' }
  });
  expect(parseReminderDraft('Standup every Monday 9am', ref)).toMatchObject({
    title: 'Standup',
    schedule: { date: '2026-12-28', time: '09:00', repeat: 'weekly', weeklyDays: [1] }
  });
  expect(parseReminderDraft('Pick up parcel in 2 days', ref)).toMatchObject({
    title: 'Pick up parcel',
    schedule: { date: '2026-12-24', time: null, repeat: 'none' }
  });
  expect(parseReminderDraft('Charge laptop tonight', ref)).toMatchObject({
    title: 'Charge laptop',
    schedule: { date: '2026-12-22', time: '19:00', repeat: 'none' }
  });
  expect(parseReminderDraft('Clean garage this weekend', ref)).toMatchObject({
    title: 'Clean garage',
    schedule: { date: '2026-12-26', repeat: 'none' }
  });
  expect(parseReminderDraft('Submit draft next Friday morning', ref)).toMatchObject({
    title: 'Submit draft',
    schedule: { time: '09:00', repeat: 'none' }
  });
  expect(parseReminderDraft('Take vitamins daily', ref).schedule).toEqual({ date: null, time: null, repeat: 'daily' });
});

it('never strips a reminder down to an empty title', () => {
  const ref = new Date(2026, 11, 22, 10, 0);
  const res = parseReminderDraft('tomorrow 8pm', ref);
  expect(res.title).toBe('tomorrow 8pm');
  expect(res.didStrip).toBe(false);
  expect(res.schedule).toEqual({
    date: '2026-12-23',
    time: '20:00',
    repeat: 'none'
  });
});

it('keeps the day of the week when something comes every week', () => {
  expect(readReminder('Water the plants every Monday', new Date(2026, 11, 26, 9))).toMatchObject({
    title: 'Water the plants', repeat: 'weekly', weeklyDays: [1]
  });
});

it('takes the day it was begun on, unless the words name another one', () => {
  const ref = new Date(2026, 11, 22, 10, 0); // Tue Dec 22, 2026
  const on = (words: string) => parseReminderDraft(words, ref, '2027-01-04').schedule;
  expect(on('Buy milk')).toMatchObject({ date: '2027-01-04', time: null, repeat: 'none' });
  // Eight in the morning is over today, but not on that day.
  expect(on('Swim 8am')).toMatchObject({ date: '2027-01-04', time: '08:00' });
  expect(on('Take vitamins daily')).toMatchObject({ date: '2027-01-04', repeat: 'daily' });
  expect(on('Call Sam tomorrow')).toMatchObject({ date: '2026-12-23' });
  expect(on('')).toBeNull();
});
