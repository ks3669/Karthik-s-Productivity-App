// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import { STORAGE_KEYS } from '../storage/keys';
import { setActiveUserScopeId } from '../storage/scope';
import type { ReminderItem } from '../../domain/reminders/types';
import {
  createReminderFromText,
  extractUncheckedChecklistTasks,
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

  it('creates linked reminders from note text & checklists and toggles completion back', async () => {
    const created = await createReminderFromText('Pay rent urgent', {
      noteId: 'note_finance',
      noteTitle: 'Monthly Budget'
    });
    expect(created).toBe(true);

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
});
