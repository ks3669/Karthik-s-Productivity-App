// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { setActiveUserScopeId } from '../storage/scope';
import { LONGEST_TITLE } from '../../domain/reminders/title';
import type { ReminderItem } from '../../domain/reminders/types';
import {
  checklistWithoutReminders,
  createReminderFromText,
  extractUncheckedChecklistTasks,
  openReminders,
  syncNoteChecklistToReminders,
  toggleLinkedReminderById
} from './playgroundBridge';

describe('Bidirectional Note <-> Reminder links & checklist sync', () => {
  beforeEach(() => {
    window.localStorage.clear();
    setActiveUserScopeId(null);
  });

  it('extracts only unchecked TipTap taskItem entries and deduplicates cleanly', () => {
    const html =
      '<ul data-type="taskList">' +
      '<li data-type="taskItem" data-checked="true"><p>Already done item</p></li>' +
      '<li data-type="taskItem" data-checked="false"><p>Call dentist tomorrow 10am urgent</p></li>' +
      '<li data-type="taskItem" data-checked="false"><p>Call dentist tomorrow 10am urgent</p></li>' +
      '<li data-type="taskItem" data-checked="false"><p>Review PR notes</p></li>' +
      '</ul>';

    expect(extractUncheckedChecklistTasks(html)).toEqual([
      'Call dentist tomorrow 10am urgent',
      'Review PR notes'
    ]);
  });

  it('offers only the tasks of a note that have no reminder yet', async () => {
    const html =
      '<ul data-type="taskList">' +
      ['Pack', 'Book train', 'Buy sunscreen', 'Water plants']
        .map((task) => `<li data-type="taskItem" data-checked="false"><p>${task}</p></li>`)
        .join('') +
      '</ul>';
    const reminders = [
      // Open, made somewhere else: it would be the same reminder twice.
      { title: 'pack', completed: false },
      // Finished, made from this note: it is done, so it is not offered again.
      { title: 'Book train', completed: true, sourceNoteId: 'trip' },
      // Finished, made from another note: this one is a new task.
      { title: 'Buy sunscreen', completed: true, sourceNoteId: 'last-trip' }
    ];
    expect(checklistWithoutReminders('trip', html, reminders).map((item) => item.title)).toEqual([
      'Buy sunscreen',
      'Water plants'
    ]);
  });

  it('finds the open reminder a line has already, the one of this note first', () => {
    const reminder = (id: string, title: string, more: Partial<ReminderItem> = {}): ReminderItem =>
      ({ id, title, tag: 'Today', completed: false, subReminders: [], ...more });
    const find = openReminders('trip', [
      reminder('elsewhere', 'book train'),
      reminder('ours', 'Book train', { sourceNoteId: 'trip' }),
      reminder('ours too', 'Book train', { sourceNoteId: 'trip' }),
      reminder('done', 'Pack', { completed: true, sourceNoteId: 'trip' })
    ]);
    // The day and the time in the words are not a part of its title.
    expect(find('Book train tomorrow 10am')?.id).toBe('ours');
    expect(find('Pack')).toBeUndefined();
    expect(find('Buy sunscreen')).toBeUndefined();
  });

  it('finds the reminder of a line that is longer than a title can be', async () => {
    const line = `${'a'.repeat(LONGEST_TITLE - 1)} and more`;
    const html = `<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>${line}</p></li></ul>`;
    await createReminderFromText(line, { noteId: 'trip' });
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.REMINDERS) || '[]') as ReminderItem[];
    expect(openReminders('trip', saved)(line)?.id).toBe(saved[0].id);
    expect(checklistWithoutReminders('trip', html, saved)).toEqual([]);
  });

  it('creates linked reminders from note text & checklists and toggles completion back', async () => {
    const created = await createReminderFromText('Pay rent urgent', {
      noteId: 'note_finance',
      noteTitle: 'Monthly Budget'
    });
    expect(created).toMatchObject({ title: 'Pay rent', tag: 'Urgent', completed: false, sourceNoteId: 'note_finance' });

    const html =
      '<ul data-type="taskList">' +
      '<li data-type="taskItem" data-checked="false"><p>Email accountant</p></li>' +
      '</ul>';
    const syncRes = await syncNoteChecklistToReminders('note_finance', 'Monthly Budget', html);
    expect(syncRes).toEqual({ added: 1, total: 1 });

    // Running again skips existing uncompleted titles
    const repeatSync = await syncNoteChecklistToReminders('note_finance', 'Monthly Budget', html);
    expect(repeatSync).toEqual({ added: 0, total: 1 });

    const stored = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.REMINDERS) || '[]'
    ) as ReminderItem[];
    expect(stored).toHaveLength(2);
    expect(stored.every((r) => r.sourceNoteId === 'note_finance' && r.sourceNoteTitle === 'Monthly Budget')).toBe(
      true
    );

    await toggleLinkedReminderById(stored[0].id);
    const afterToggle = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.REMINDERS) || '[]'
    ) as ReminderItem[];
    expect(afterToggle[0].completed).toBe(true);
    expect(typeof afterToggle[0].completedAt).toBe('number');
    expect(typeof afterToggle[0].updatedAt).toBe('number');

    await toggleLinkedReminderById(stored[0].id);
    const afterUntoggle = JSON.parse(
      window.localStorage.getItem(STORAGE_KEYS.REMINDERS) || '[]'
    ) as ReminderItem[];
    expect(afterUntoggle[0].completed).toBe(false);
    expect(afterUntoggle[0].completedAt).toBeNull();
  });

  it('gives back exactly the reminder it made, and nothing when there is none', async () => {
    const saved = () => localStore.get<ReminderItem[]>(STORAGE_KEYS.REMINDERS, []);
    const change = localStore.change;
    const spy = vi.spyOn(localStore, 'change').mockImplementationOnce(async (...mine) => {
      await change(...mine);
      // Another tab saves one in the same moment.
      const items = await saved();
      await change(STORAGE_KEYS.REMINDERS, { items }, { items: [{ ...items[0], id: 'theirs', title: 'Buy tea' }, ...items] });
    });
    const made = await createReminderFromText('Buy stamps');
    expect((await saved()).map(({ title }) => title)).toEqual(['Buy tea', 'Buy stamps']);
    expect(made).toEqual((await saved())[1]);

    expect(await createReminderFromText('  \n ')).toBeUndefined();
    // The storage keeps nothing and does not complain, as with a locked vault.
    spy.mockResolvedValueOnce(undefined);
    expect(await createReminderFromText('Buy soil')).toBeUndefined();
    spy.mockRejectedValueOnce(new Error('no room'));
    await expect(createReminderFromText('Buy soil')).rejects.toThrow('no room');
    expect(await saved()).toHaveLength(2);
    spy.mockRestore();
  });

  it('saves how often it comes, from a line and from a checklist', async () => {
    const saved = () =>
      (JSON.parse(window.localStorage.getItem(STORAGE_KEYS.REMINDERS) || '[]') as ReminderItem[])
        .map(({ title, schedule }) => ({ title, schedule }));

    await createReminderFromText('Water the plants every Monday at 9am');
    expect(saved()).toEqual([
      { title: 'Water the plants', schedule: expect.objectContaining({ time: '09:00', repeat: 'weekly', weeklyDays: [1] }) }
    ]);
    const [{ schedule }] = saved();
    expect(new Date(`${schedule?.date}T12:00`).getDay()).toBe(1);

    const item = (words: string) => `<li data-type="taskItem" data-checked="false"><p>${words}</p></li>`;
    await syncNoteChecklistToReminders(
      'note_habits',
      'Habits',
      `<ul data-type="taskList">${item('Take vitamins daily')}${item('Fix the shelf')}</ul>`
    );
    expect(saved().slice(0, 2)).toEqual([
      { title: 'Take vitamins', schedule: expect.objectContaining({ repeat: 'daily', weeklyDays: [] }) },
      { title: 'Fix the shelf', schedule: null }
    ]);
  });

  it('makes reminders of a checklist without losing a word of it', async () => {
    const long = `Ask the landlord about the heating ${'and the window '.repeat(12)}in the small room`;
    const lines = ['Ask the ER nurse about the bill', 'Er schreibt um acht', '7 eggs', 'Xmas presents for Mia', 'Is it done?', long];
    const item = (words: string) => `<li data-type="taskItem" data-checked="false"><p>${words}</p></li>`;
    const html = `<ul data-type="taskList">${[...lines, '2 tickets for Ben tomorrow'].map(item).join('')}</ul>`;
    expect(await syncNoteChecklistToReminders('trip', 'Trip', html)).toEqual({ added: 7, total: 7 });
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.REMINDERS) || '[]') as ReminderItem[];
    expect(saved.map(({ title }) => title)).toEqual([...lines, '2 tickets for Ben']);

    // The bell behind a line finds the reminder that was made of it.
    for (const line of lines) expect(openReminders('trip', saved)(line)?.title).toBe(line);
    expect(checklistWithoutReminders('trip', html, saved)).toEqual([]);
  });

  it('adds the typed words from Home and Cmd+K as they are', async () => {
    for (const words of ['Do you know where the keys are', 'Read https://www.youtube.com/watch?v=abc123', '50% off', `${'Water the plants, '.repeat(20)}all`]) {
      expect(await createReminderFromText(words)).toMatchObject({ title: words });
    }
  });

  it('shows with three dots that a line was longer than a title can be', async () => {
    const made = await createReminderFromText('word '.repeat(200));
    expect(made!.title).toHaveLength(500);
    expect(made!.title).toMatch(/word…$/);
  });

  it('does not cut an emoji in half, neither in the title nor in the name of the note', async () => {
    const title = 'a'.repeat(LONGEST_TITLE - 2);
    const noteTitle = 'n'.repeat(119);
    const made = await createReminderFromText(`${title}🥛 and more`, { noteId: 'trip', noteTitle: `${noteTitle}🥛 and more` });
    expect(made).toMatchObject({ title: `${title}…`, sourceNoteTitle: noteTitle });
  });
});
