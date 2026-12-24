import { describe, expect, it } from 'vitest';
import type { UniversalNoteHit, UniversalReminderHit } from '../../core/search/searchEngine';
import { foundLines } from './foundLines';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);
const reminder = (more: Partial<UniversalReminderHit> = {}): UniversalReminderHit => ({
  id: 'r1', title: 'Call the plumber', tag: 'General', completed: false, scheduleLabel: 'Tomorrow · 3:00 PM', matchedTerms: ['call'], score: 1, ...more
});
const note = (more: Partial<UniversalNoteHit> = {}): UniversalNoteHit => ({
  id: 'n1', title: 'Garden', excerpt: 'Plant the bulbs', matchedTerms: ['bulbs'], updatedAt: 1, score: 1, ...more
});
const NOTHING = { reminders: [], notes: [] };
const add = (words: string) => {
  const { add: line, addFirst } = foundLines(words, NOTHING, NOW);
  return line && `${line.title} | ${line.side} | ${addFirst ? 'first' : 'last'}`;
};

describe('the lines below the white line', () => {
  it('say when a reminder is, and only what is not said yet', () => {
    const side = (more: Partial<UniversalReminderHit>) => foundLines('call', { reminders: [reminder(more)], notes: [] }, NOW).reminders[0].side;
    expect(side({})).toBe('Tomorrow, 3:00 PM');
    expect(side({ tag: 'Urgent' })).toBe('Tomorrow, 3:00 PM, Urgent');
    expect(side({ tag: 'Today', scheduleLabel: 'Today · 3:00 PM' })).toBe('Today, 3:00 PM');
    expect(side({ scheduleLabel: '' })).toBe('Any day');
    expect(side({ tag: 'Today', scheduleLabel: '' })).toBe('Today');
    expect(side({ tag: 'Urgent', scheduleLabel: '' })).toBe('Today, Urgent');
    expect(side({ scheduleLabel: '', completed: true })).toBe('Done');
  });

  it('keep whose note it is, and what only the owner can see', () => {
    const line = (more: Partial<UniversalNoteHit>) => foundLines('bulbs', { reminders: [], notes: [note(more)] }, NOW).notes[0];
    expect(line({})).toMatchObject({ id: 'note-n1', kind: 'note', title: 'Garden', side: '', below: 'Plant the bulbs', terms: ['bulbs'] });
    expect(line({ shared: true, sharedPeer: 'Pat' }).side).toBe('Shared · @Pat');
    expect(line({ shared: true }).side).toBe('Shared');
    expect(line({ privateOriginal: true })).toMatchObject({ side: 'Private original', sideHint: 'Only you can see this version' });
  });

  it('say once that something was found by its meaning', () => {
    const found = foundLines('teeth', {
      reminders: [reminder({ related: true, subMatch: 'Related by meaning' })],
      notes: [note({ related: true, excerpt: 'Related · Plant the bulbs' })]
    }, NOW);
    expect(found.reminders[0]).toMatchObject({ related: 'Related by meaning', below: '' });
    expect(found.notes[0]).toMatchObject({ related: 'Related', below: 'Plant the bulbs' });
  });

  it('offer to add the words with the day and time in them, in the words of Cmd+K', () => {
    expect(add('Call Sam Friday 3pm')).toBe('Remind me: Call Sam | Friday, 3:00 PM | first');
    expect(add('Buy stamps tomorrow')).toBe('Remind me: Buy stamps | Tomorrow | first');
    // Without a day it counts for today, and then finding comes first.
    expect(add('  Buy stamps ')).toBe('Remind me: Buy stamps | Today | last');
    expect(add('b')).toBeNull();
    expect(add('   ')).toBeNull();
  });

  it('offer to write a note, with the title that it gets', () => {
    const write = (words: string) => foundLines(words, NOTHING, NOW).write;
    expect(write('  call   the plumber ')).toEqual({ id: 'write', kind: 'write', title: 'Start a note: Call the plumber' });
    expect(write('iPhone case')!.title).toBe('Start a note: iPhone case');
    // Only a reminder takes the day out of the words.
    expect(write('Call Sam Friday 3pm')!.title).toBe('Start a note: Call Sam Friday 3pm');
    expect(write('b')).toBeNull();
  });

  it('put the offer behind something that has all of the words', () => {
    const first = (more: Partial<UniversalReminderHit>) => foundLines('Call Friday', { reminders: [reminder(more)], notes: [] }, NOW).addFirst;
    expect(first({})).toBe(false);
    expect(first({ partial: true })).toBe(true);
    expect(first({ related: true })).toBe(true);
  });
});
