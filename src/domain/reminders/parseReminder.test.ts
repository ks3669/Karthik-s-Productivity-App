import { expect, it } from 'vitest';
import { cleanConversationalNoiseLine, cleanReminderTitle, detectDateAndTag } from './parseReminder';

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
