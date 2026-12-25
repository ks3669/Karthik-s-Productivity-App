import { describe, expect, it } from 'vitest';
import { parseReminderDraft } from '../../domain/reminders/parseReminder';
import { cleanSpokenNoteText, parseSpokenReminder } from './voiceCleaner';

describe('Zero-cost voice transcription cleaners', () => {
  it('cleans spoken Note dictation with punctuation, newlines, and capitalization', () => {
    const out = cleanSpokenNoteText(
      'um hello team comma we need to ship tomorrow period new line bullet point check cloud logs question mark'
    );
    expect(out).toBe('Hello team, we need to ship tomorrow.\n- Check cloud logs?');
  });

  it('extracts clean title, date, time, and urgency from spoken Reminders', () => {
    const ref = new Date(2026, 11, 15);
    const parsed = parseSpokenReminder(
      'uh remind me to pay internet bill tomorrow at 5 p.m. urgent',
      ref
    );
    expect(parsed).toEqual({
      title: 'Pay internet bill',
      date: '2026-12-16',
      time: '17:00',
      tag: 'Urgent'
    });

    const todayParsed = parseSpokenReminder(
      'dont forget call mom today at 7:30 a.m.',
      ref
    );
    expect(todayParsed).toEqual({
      title: 'Call mom',
      date: '2026-12-15',
      time: '07:30',
      tag: 'Today'
    });
  });

  it('keeps the rhythm of something that comes again', () => {
    const tuesday = new Date(2026, 11, 15, 10, 0);
    expect(parseSpokenReminder('uh remind me to water the plants every Monday', tuesday)).toEqual({
      title: 'Water the plants',
      date: '2026-12-21',
      time: null,
      tag: 'General',
      repeat: 'weekly',
      weeklyDays: [1]
    });
    // At ten in the morning, seven o'clock is over for today.
    expect(parseSpokenReminder('take vitamins every day at 7 a.m.', tuesday)).toMatchObject({
      date: '2026-12-16', time: '07:00', repeat: 'daily'
    });
    expect(parseSpokenReminder('take vitamins every day at 7 p.m.', tuesday)).toMatchObject({
      date: '2026-12-15', time: '19:00', repeat: 'daily'
    });
    expect(parseSpokenReminder('Swim on Monday', tuesday)).toEqual({
      title: 'Swim', date: '2026-12-21', time: null, tag: 'General'
    });
  });

  it.each([
    'Take vitamins daily',
    'Stand up every weekday at 9am',
    'Clean the kitchen every week',
    'Pay the rent every month at 8pm',
    'Pay the rent monthly on Jan 31',
    'Renew the insurance yearly',
    'Water the plants every Sun'
  ])('understands "%s" like the line on the Reminders page', (words) => {
    const now = new Date(2026, 11, 15, 10, 0);
    const { title, schedule } = parseReminderDraft(words, now);
    const heard = parseSpokenReminder(words, now);
    expect(schedule?.repeat).not.toBe('none');
    expect(heard).toEqual({ title, tag: 'General', ...schedule });
  });

  it('hears the difference between a pause and a word', () => {
    const now = new Date(2026, 11, 15, 10, 0);
    expect(parseSpokenReminder('um take Mia to the ER er tomorrow', now)).toMatchObject({ title: 'Take Mia to the ER', date: '2026-12-16' });
    expect(parseSpokenReminder('ask Ben do you know where the keys are', now).title).toBe('Ask Ben do you know where the keys are');
    expect(parseSpokenReminder('you know call mom', now).title).toBe('Call mom');
    expect(cleanSpokenNoteText('the nurse in the ER said uh come back')).toBe('The nurse in the ER said come back');
  });
});
