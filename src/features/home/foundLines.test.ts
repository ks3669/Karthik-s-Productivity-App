import { describe, expect, it } from 'vitest';
import type { UniversalNoteHit, UniversalReminderHit } from '../../core/search/searchEngine';
import { SEED_NOTES_10 } from '../../domain/notes/seedNotes';
import { createEmptySchedule } from '../../domain/reminders/schedule';
import type { ReminderItem, ReminderSchedule } from '../../domain/reminders/types';
import { foundLines, needsDone } from './foundLines';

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
  const { add: line, addFirst } = foundLines(words, NOTHING, NOW, []);
  return line && `${line.title} | ${line.side} | ${addFirst ? 'first' : 'last'}`;
};

describe('the lines below the white line', () => {
  it('say when a reminder is, and only what is not said yet', () => {
    const side = (more: Partial<UniversalReminderHit>) => foundLines('call', { reminders: [reminder(more)], notes: [] }, NOW, []).reminders[0].side;
    expect(side({})).toBe('Tomorrow, 3:00 PM');
    expect(side({ tag: 'Urgent' })).toBe('Tomorrow, 3:00 PM, Urgent');
    expect(side({ tag: 'Today', scheduleLabel: 'Today · 3:00 PM' })).toBe('Today, 3:00 PM');
    expect(side({ scheduleLabel: '' })).toBe('Any day');
    expect(side({ tag: 'Today', scheduleLabel: '' })).toBe('Today');
    expect(side({ tag: 'Urgent', scheduleLabel: '' })).toBe('Today, Urgent');
    expect(side({ scheduleLabel: '', completed: true })).toBe('Done');
  });

  it('say the day like a person, and of one that repeats when it is due and not when it began', () => {
    const side = (date: string | null, time: string | null, repeat: ReminderSchedule['repeat'] = 'none', completed = false) => {
      const schedule = { ...createEmptySchedule(), date, time, repeat };
      const saved: ReminderItem = { id: 'r1', title: 'Call the plumber', tag: 'General', completed, subReminders: [], schedule };
      const hit = reminder({ completed, scheduleLabel: 'Dec 1 · as the search says it' });
      return foundLines('call', { reminders: [hit], notes: [] }, NOW, [{ ...saved, id: 'other', schedule: null }, saved]).reminders[0].side;
    };
    expect(side('2026-12-22', '17:00')).toBe('Yesterday, 5:00 PM');
    expect(side('2026-12-25', '10:00')).toBe('Friday, 10:00 AM');
    expect(side('2026-12-01', '08:00', 'daily')).toBe('Today, 8:00 AM, daily');
    expect(side('2026-11-02', '10:00', 'weekly')).toBe('Dec 21, 10:00 AM, weekly');
    expect(side(null, '16:00')).toBe('4:00 PM');
    expect(side(null, null)).toBe('Any day');
    expect(side('2026-12-22', '17:00', 'none', true)).toBe('Yesterday, 5:00 PM');
    expect(side(null, null, 'none', true)).toBe('Done');
  });

  it('leave "Done" to be said only where it is not written', () => {
    const says = (scheduleLabel: string, completed = true) =>
      needsDone(foundLines('call', { reminders: [reminder({ scheduleLabel, completed })], notes: [] }, NOW, []).reminders[0]);
    expect([says('Dec 22 · 5:00 PM'), says(''), says('Dec 22 · 5:00 PM', false)]).toEqual([true, false, false]);
  });

  it('keep whose note it is, and what only the owner can see', () => {
    const line = (more: Partial<UniversalNoteHit>) => foundLines('bulbs', { reminders: [], notes: [note(more)] }, NOW, []).notes[0];
    expect(line({})).toMatchObject({ id: 'note-n1', kind: 'note', title: 'Garden', side: '', below: 'Plant the bulbs', terms: ['bulbs'] });
    expect(line({ shared: true, sharedPeer: 'Pat' }).side).toBe('Shared · @Pat');
    expect(line({ shared: true }).side).toBe('Shared');
    expect(line({ privateOriginal: true })).toMatchObject({ side: 'Private original', sideHint: 'Only you can see this version' });
  });

  it('call a step a step, as everywhere else', () => {
    const below = (subMatch: string) => foundLines('sprint', { reminders: [reminder({ subMatch })], notes: [] }, NOW, []).reminders[0].below;
    expect(below('Sub-task: Run a sprint')).toBe('Step: Run a sprint');
    expect(below('From note: Sub-task: a name')).toBe('From note: Sub-task: a name');
  });

  it('say once that something was found by its meaning', () => {
    const found = foundLines('teeth', {
      reminders: [reminder({ related: true, subMatch: 'Related by meaning' })],
      notes: [note({ related: true, excerpt: 'Related · Plant the bulbs' })]
    }, NOW, []);
    expect(found.reminders[0]).toMatchObject({ related: 'Related by meaning', below: '' });
    expect(found.notes[0]).toMatchObject({ related: 'Related', below: 'Plant the bulbs' });
  });

  it('offer to add the words with the day and time in them, in the words of Cmd+K', () => {
    expect(add('Call Sam Friday 3pm')).toBe('Remind me: Call Sam | Friday, 3:00 PM | first');
    expect(add('Buy stamps tomorrow')).toBe('Remind me: Buy stamps | Tomorrow | first');
    expect(add('Water the plants every Monday')).toBe('Remind me: Water the plants | Monday, weekly | first');
    // Without a day it counts for today.
    expect(add('  Buy stamps ')).toBe('Remind me: Buy stamps | Today | first');
    expect(add('b')).toBeNull();
    expect(add('   ')).toBeNull();
  });

  it('offer to write a note, with the title that it gets', () => {
    const write = (words: string) => foundLines(words, NOTHING, NOW, []).write;
    expect(write('  call   the plumber ')).toEqual({ id: 'write', kind: 'write', title: 'Start a note: Call the plumber' });
    expect(write('iPhone case')!.title).toBe('Start a note: iPhone case');
    // Only a reminder takes the day out of the words.
    expect(write('Call Sam Friday 3pm')!.title).toBe('Start a note: Call Sam Friday 3pm');
    expect(write('b')).toBeNull();
  });

  it('put the offer behind something that has all of the words', () => {
    const first = (more: Partial<UniversalReminderHit>) => foundLines('Call Friday', { reminders: [reminder(more)], notes: [] }, NOW, []).addFirst;
    expect(first({})).toBe(false);
    expect(first({ partial: true })).toBe(true);
    expect(first({ related: true })).toBe(true);
  });

  it('put it first without a day too, unless something has these words', () => {
    const enter = (reminders: Partial<UniversalReminderHit>[], notes: Partial<UniversalNoteHit>[]) => {
      const found = foundLines('Buy milk', { reminders: reminders.map(reminder), notes: notes.map(note) }, NOW, []);
      expect(found.addFirst).toBe(!found.meant);
      return found.meant ?? 'add';
    };
    expect(enter([{ partial: true }], [{ partial: true }])).toBe('add');
    // Without any mark the words are only like the typed ones: "by a mile" for "buy milk".
    expect(enter([], [{}])).toBe('add');
    // This one comes a moment later, so it must not change what Enter does.
    expect(enter([{ related: true }], [{ related: true }])).toBe('add');

    expect(enter([{ exact: true }], [])).toBe('reminder-r1');
    expect(enter([{ typo: true }], [])).toBe('reminder-r1');
    expect(enter([{ partial: true }], [{ related: true }, { id: 'n2', exact: true }])).toBe('note-n2');
  });

  it('know the examples, which have nearly every word somewhere', () => {
    const { id, title } = SEED_NOTES_10.find((example) => example.title.startsWith('Jazz Guitar'))!;
    const found = (words: string) => foundLines(words, { reminders: [], notes: [note({ id, title, exact: true })] }, NOW, []);
    for (const words of ['Call mom', 'Call mom tomorrow', 'Practice guitar']) {
      expect(found(words), words).toMatchObject({ addFirst: true, meant: undefined });
    }
    for (const words of ['jazz', 'Jazz guitar', 'jazz gitar']) {
      expect(found(words), words).toMatchObject({ addFirst: false, meant: `note-${id}` });
    }
  });
});
