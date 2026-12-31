import { afterEach, describe, expect, it, vi } from 'vitest';
import { createWorkspaceSearch, type UniversalNoteHit, type UniversalReminderHit } from '../../core/search/searchEngine';
import { SEED_NOTES_10 } from '../../domain/notes/seedNotes';
import { createEmptySchedule } from '../../domain/reminders/schedule';
import type { ReminderItem, ReminderSchedule } from '../../domain/reminders/types';
import { readReminder } from '../../domain/reminders/readReminder';
import { dayLines, foundLines, needsDone } from './foundLines';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);
const reminder = (more: Partial<UniversalReminderHit> = {}): UniversalReminderHit => ({
  id: 'r1', title: 'Call the plumber', tag: 'General', completed: false, scheduleLabel: 'Tomorrow · 3:00 PM', matchedTerms: ['call'], score: 1, ...more
});
const note = (more: Partial<UniversalNoteHit> = {}): UniversalNoteHit => ({
  id: 'n1', title: 'Garden', excerpt: 'Plant the bulbs', matchedTerms: ['bulbs'], updatedAt: 1, score: 1, ...more
});
const NOTHING: { reminders: UniversalReminderHit[]; notes: UniversalNoteHit[] } = { reminders: [], notes: [] };
const add = (words: string) => {
  const { first } = foundLines(words, NOTHING, NOW, []);
  return first && `${first.title} | ${first.side}`;
};
/** The line of the one thing that was found. It can be the first one or stand below it. */
const lineOf = (words: string, found: Partial<typeof NOTHING>, saved: ReminderItem[] = []) => {
  const { first, reminders, notes } = foundLines(words, { ...NOTHING, ...found }, NOW, saved);
  return [first!, ...reminders, ...notes].find(({ kind }) => kind !== 'add')!;
};

describe('the lines below the white line', () => {
  it('say when a reminder is, and only what is not said yet', () => {
    const side = (more: Partial<UniversalReminderHit>) => lineOf('call', { reminders: [reminder(more)] }).side;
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
      return lineOf('call', { reminders: [hit] }, [{ ...saved, id: 'other', schedule: null }, saved]).side;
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
      needsDone(lineOf('call', { reminders: [reminder({ scheduleLabel, completed })] }));
    expect([says('Dec 22 · 5:00 PM'), says(''), says('Dec 22 · 5:00 PM', false)]).toEqual([true, false, false]);
  });

  it('keep whose note it is, and what only the owner can see', () => {
    const line = (more: Partial<UniversalNoteHit>) => lineOf('bulbs', { notes: [note(more)] });
    expect(line({})).toMatchObject({ id: 'note-n1', kind: 'note', title: 'Garden', side: '', below: 'Plant the bulbs', terms: ['bulbs'] });
    expect(line({ shared: true, sharedPeer: 'Pat' }).side).toBe('Shared · @Pat');
    expect(line({ shared: true }).side).toBe('Shared');
    expect(line({ privateOriginal: true })).toMatchObject({ side: 'Private original', sideHint: 'Only you can see this version' });
  });

  it('call a step a step, as everywhere else', () => {
    const below = (subMatch: string) => lineOf('sprint', { reminders: [reminder({ subMatch })] }).below;
    expect(below('Sub-task: Run a sprint')).toBe('Step: Run a sprint');
    expect(below('From note: Sub-task: a name')).toBe('From note: Sub-task: a name');
  });

  it('begin at most about three words before the first found word', () => {
    const below = (excerpt: string, ...matchedTerms: string[]) => lineOf('museum', { notes: [note({ excerpt, matchedTerms })] }).below;
    const trip = '…sunset from the hill. If the weather turns bad we go to the museum with Anna, and to the lake';
    expect(below(trip, 'museum')).toBe('…bad we go to the museum with Anna, and to the lake');
    expect(below(trip, 'lake', 'museum')).toBe('…bad we go to the museum with Anna, and to the lake');
    // Near the start, or without the word, the text stays as it is.
    expect(below('Meet at the museum on Friday', 'museum')).toBe('Meet at the museum on Friday');
    expect(below('Museum tickets', 'museum')).toBe('Museum tickets');
    expect(below(trip, 'dentist')).toBe(trip);
    expect(below(trip)).toBe(trip);
    // A part of a longer word, and a word whose first letter has two dots, are found but not marked.
    expect(below('We watch the children play football', 'ball')).toBe('…children play football');
    expect(below('Anna wants to talk about the new Übung', 'übung')).toBe('…about the new Übung');
    // One very long word before it.
    expect(below(`See ${'a'.repeat(40)} museum`, 'museum')).toBe('…museum');
    expect(below(`See ${'a'.repeat(40)}/museum`, 'museum')).toBe(`…${'a'.repeat(18)}/museum`);

    const step = (subMatch: string) => lineOf('museum', { reminders: [reminder({ subMatch, matchedTerms: ['museum'] })] }).below;
    expect(step('Sub-task: Ask Anna whether she has seen the museum')).toBe('Step: …she has seen the museum');
    expect(step('From note: What we do on the day of the museum')).toBe('From note: …on the day of the museum');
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
    expect(add('Call Sam Friday 3pm')).toBe('Call Sam | Friday, 3:00 PM');
    expect(add('Buy stamps tomorrow')).toBe('Buy stamps | Tomorrow');
    expect(add('Water the plants every Monday')).toBe('Water the plants | Monday, weekly');
    // Without a day it counts for today.
    expect(add('  Buy stamps ')).toBe('Buy stamps | Today');
    expect(add('b')).toBeNull();
    expect(add('   ')).toBeNull();
  });

  it('offer to add it on the day that somebody pressed instead', () => {
    const read = { ...readReminder('Call Sam Friday 3pm', NOW), date: '2026-12-26' };
    expect(foundLines('Call Sam Friday 3pm', NOTHING, NOW, [], read).first).toMatchObject({ title: 'Call Sam', side: 'Saturday, 3:00 PM' });
  });

  it('offer to write it as a note, always in the same words', () => {
    const write = (words: string) => foundLines(words, NOTHING, NOW, []).offers.at(-1);
    expect(write('  call   the plumber ')).toEqual({ id: 'write', kind: 'write', title: 'Write it as a note' });
    expect(write('Call Sam Friday 3pm')!.title).toBe('Write it as a note');
    expect(write('b')).toBeUndefined();
  });

  it('lead to a day in the calendar, and show the first things of it with their time', () => {
    const on = (id: string, time: string | null, more: Partial<ReminderItem> = {}): ReminderItem => ({
      id, title: id, tag: 'General', completed: false, subReminders: [], schedule: { ...createEmptySchedule(), date: '2026-12-25', time }, ...more
    });
    const lines = (saved: ReminderItem[]) => dayLines('2026-12-25', saved).map(({ kind, title, side }) => `${kind} ${title} | ${side}`);
    expect(lines([])).toEqual(['day Open this day | nothing yet']);
    expect(lines([on('Lunch', '12:30')])).toEqual(['day Open this day | 1 thing', 'reminder Lunch | 12:30 PM']);
    const many = ['a', 'b', 'c', 'd', 'e'].map((id, at) => on(id, `1${at}:00`));
    expect(lines([on('Tidy up', null), ...many])).toHaveLength(5);
    expect(lines([on('Tidy up', null)])[1]).toBe('reminder Tidy up | any time');
  });
});

describe('the first line, which is what Enter does', () => {
  /** All lines from the top to the bottom. */
  const lines = (words: string, found: { reminders?: Partial<UniversalReminderHit>[]; notes?: Partial<UniversalNoteHit>[] }) => {
    const { first, reminders, notes, offers } = foundLines(
      words, { reminders: (found.reminders ?? []).map(reminder), notes: (found.notes ?? []).map(note) }, NOW, []
    );
    return [...(first ? [first] : []), ...reminders, ...notes, ...offers].map(({ kind, title }) => (kind === 'add' ? `Add: ${title}` : title));
  };
  const opens = (words: string, title: string) => {
    const [asReminder] = lines(words, { reminders: [{ title, exact: true }] }), [asNote] = lines(words, { notes: [{ title, exact: true }] });
    expect(asNote, 'The same for both').toBe(asReminder);
    return asNote === title;
  };

  afterEach(() => void vi.useRealTimers());

  it('opens what is called that: every typed word begins a word of its title', () => {
    for (const words of ['milk', 'Buy milk', 'bread milk', 'bu mi', 'MILK!', 'buy, milk & bread']) expect(opens(words, 'Buy milk and bread'), words).toBe(true);
    for (const words of ['Buy milk tomorrow', 'Buy milk for Sam', 'read', 'ilk', 'mlik', 'milks']) expect(opens(words, 'Buy milk and bread'), words).toBe(false);
    expect(opens('Call Tim', 'Call Tom')).toBe(false);
    expect(opens('mom’s soup', "Mom's soup recipe")).toBe(true);
    expect(opens('wi-fi', 'Wi-Fi password')).toBe(true);
    expect(opens('??', 'Really??')).toBe(false);
    // A vowel sign belongs to its letter. Without it these two would begin the same.
    expect(opens('दूध', 'दाल धनिया')).toBe(false);
    expect(opens('दूध', 'दूध लाना')).toBe(true);
  });

  it('adds when the words only stand somewhere else, when it is done, or when it only fits by its meaning', () => {
    const added = 'Add: Buy milk';
    expect(lines('Buy milk', { reminders: [{ title: 'Go shopping', subMatch: 'Sub-task: Buy milk', exact: true }] })[0]).toBe(added);
    expect(lines('Buy milk', { notes: [{ title: 'Monday', excerpt: 'Buy milk', exact: true }] })[0]).toBe(added);
    // To buy it again is a new task. The done one still stands below.
    expect(lines('Buy milk', { reminders: [{ title: 'Buy milk', completed: true, exact: true }] })).toEqual([added, 'Buy milk', 'Write it as a note']);
    expect(lines('Buy milk', { reminders: [{ title: 'Buy milk', related: true }], notes: [{ title: 'Buy milk', related: true }] })[0]).toBe(added);
  });

  it('knows the examples, which have nearly every word somewhere', () => {
    const { title } = SEED_NOTES_10.find((example) => example.title.startsWith('Jazz Guitar'))!;
    for (const words of ['Call mom', 'Call mom tomorrow', 'Practice guitar', 'jazz gitar']) expect(opens(words, title), words).toBe(false);
    for (const words of ['jazz', 'Jazz guitar']) expect(opens(words, title), words).toBe(true);
  });

  it('stands above everything else, which keeps its order', () => {
    const reminders = [{ id: 'r1', title: 'Call about the recipe', partial: true }, { id: 'r2', title: 'Soup for Sam', partial: true }];
    const notes = [{ id: 'n1', title: 'Tea', exact: true }, { id: 'n2', title: 'Soup recipe', exact: true }, { id: 'n3', title: 'Recipe: lentil soup', exact: true }];
    expect(lines('soup recipe', { reminders, notes })).toEqual([
      'Soup recipe', 'Call about the recipe', 'Soup for Sam', 'Tea', 'Recipe: lentil soup', 'Add: Soup recipe', 'Write it as a note'
    ]);
    expect(lines('soup recipe', { reminders, notes: notes.slice(0, 1) })).toEqual([
      'Add: Soup recipe', 'Call about the recipe', 'Soup for Sam', 'Tea', 'Write it as a note'
    ]);
    // Of several that are called that, it is the one the search has first.
    expect(lines('soup', { reminders: reminders.map(({ id, title }) => ({ id, title, exact: true })), notes })[0]).toBe('Soup for Sam');
    // One letter is nothing to add.
    expect(lines('s', { reminders })).toEqual(['Soup for Sam', 'Call about the recipe']);
    expect(lines('x', {})).toEqual([]);
  });

  it('stays the same when the answers by meaning come in later', () => {
    // The search says "Tomorrow" by the clock.
    vi.useFakeTimers({ toFake: ['Date'], now: NOW });
    const own = (id: string, title: string, schedule: ReminderSchedule | null = null): ReminderItem =>
      ({ id, title, tag: 'General', completed: false, subReminders: [], schedule });
    const reminders = [
      own('tom', 'Call Tom', { ...createEmptySchedule(), date: '2026-12-24', time: '10:00' }),
      own('long', "Mom's soup for the whole family on Sunday evening, with fresh bread"), own('short', 'Mom’s soup'), own('milk', 'Buy milk')
    ];
    const notes = [{ id: 'space', title: 'Rocket plans', html: '<p>To the moon</p>', updatedAt: 1 }];
    const search = createWorkspaceSearch(notes, reminders);
    const later = [
      ...reminders.map(({ id }) => ({ kind: 'reminder' as const, itemId: id, title: '', score: 0.9 })),
      { kind: 'note' as const, itemId: 'space', title: '', score: 0.95 }
    ];
    for (const words of ['Call Tim tomorrow', 'milk', "mom's soup", 'space travel']) {
      const atOnce = search(words, 5), more = search.enrich(atOnce, later, 5, true);
      expect(more, words).not.toEqual(atOnce);
      expect(foundLines(words, more, NOW, reminders).first, words).toEqual(foundLines(words, atOnce, NOW, reminders).first);
    }
  });

  it('offers only the note for what is too long for a reminder', () => {
    const long = 'Everything about the heating. '.repeat(17).trim();
    expect(long.length).toBeGreaterThan(500);
    const { first, offers } = foundLines(long, { reminders: [], notes: [] }, new Date(), []);
    expect([first, ...offers].map((line) => line?.kind)).toEqual(['write']);
    const shorter = foundLines(long.slice(0, 500), { reminders: [], notes: [] }, new Date(), []);
    expect([shorter.first, ...shorter.offers].map((line) => line?.kind)).toEqual(['add', 'write']);
  });
});

it('keeps a title-only related note readable without a matching excerpt', () => {
  const hit = note({ excerpt: '', matchedTerms: [], related: true });
  expect(lineOf('garden', { notes: [hit] })).toMatchObject({
    kind: 'note', title: 'Garden', below: '', related: 'Related by meaning'
  });
});
