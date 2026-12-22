import { expect, it } from 'vitest';
import {
  cleanConversationalNoiseLine,
  cleanReminderTitle,
  detectDateAndTag,
  detectRepeat,
  parseReminderDraft
} from './parseReminder';

it('extracts local dates across a year boundary without changing the reference date', () => {
  const reference = new Date(2026, 11, 31, 20);
  const line = 'Urgent: submit report tomorrow at 12 am';
  expect(detectDateAndTag(line, reference)).toEqual({
    date: '2027-01-01', time: '00:00', tag: 'Urgent'
  });
  expect(cleanReminderTitle(line)).toBe('Submit report');
  expect(reference.getDate()).toBe(31);
});

it('ignores page markers and leaves unscheduled text undated', () => {
  expect(cleanConversationalNoiseLine('Page 2 of 9')).toBe('');
  expect(detectDateAndTag('Read proposal', new Date())).toEqual({
    date: null, time: null, tag: 'General'
  });
});

it('parses natural typed reminder and strips date/time cleanly', () => {
  const ref = new Date(2026, 11, 22, 10, 0); // Tue Dec 22, 2026 10:00 AM
  const res = parseReminderDraft('Call Jayasri akka tomorrow 8pm', ref);
  expect(res.title).toBe('Call Jayasri akka');
  expect(res.rawTitle).toBe('Call Jayasri akka tomorrow 8pm');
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
  expect(detectRepeat('Take vitamins daily')).toEqual({ repeat: 'daily' });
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
