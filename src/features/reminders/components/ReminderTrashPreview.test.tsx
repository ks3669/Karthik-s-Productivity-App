// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { ReminderTrashPreview } from './ReminderTrashPreview';

/** Wednesday December 23, 2026, 9:40 in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);

let root: Root;
let box: HTMLElement;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  box = document.body.appendChild(document.createElement('div'));
  root = createRoot(box);
});

afterEach(() => {
  act(() => root.unmount());
  box.remove();
});

describe('a reminder in the Recycle Bin', () => {
  it('says when it was for in the same words as the list', () => {
    const said = (schedule: Partial<ReminderSchedule> | null) => {
      const item: ReminderItem = {
        id: 'rent', title: 'Pay rent', tag: 'General', completed: false, createdAt: 1, updatedAt: 1, subReminders: [],
        schedule: schedule && { date: null, time: null, repeat: 'none', ...schedule }
      };
      act(() => root.render(<ReminderTrashPreview item={item} now={NOW} />));
      return box.querySelector('.trash-meta')?.textContent;
    };
    expect(said({ date: '2026-12-22', time: '17:00' })).toBe('Yesterday, 5:00 PM');
    expect(said({ date: '2026-12-29', time: '18:00', repeat: 'weekly' })).toBe('Tuesday, 6:00 PM, weekly');
    expect(said({ repeat: 'daily', time: '08:00' })).toBe('daily, 8:00 AM');
    expect(said(null)).toBe('');
  });
});
