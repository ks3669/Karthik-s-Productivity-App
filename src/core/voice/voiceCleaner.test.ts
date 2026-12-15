import { describe, expect, it } from 'vitest';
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
});
