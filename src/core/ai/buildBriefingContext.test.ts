// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../storage/keys';
import { toIsoDate } from '../../domain/reminders/schedule';
import { buildBriefingInput } from './buildBriefingContext';

describe('buildBriefingInput', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    window.localStorage.clear();
  });

  it('separates today, tomorrow, and unscheduled Urgent/General counts plus TipTap & legacy note checklists', async () => {
    const now = new Date();
    const todayIso = toIsoDate(now);
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowIso = toIsoDate(tomorrow);

    window.localStorage.setItem(
      STORAGE_KEYS.REMINDERS,
      JSON.stringify([
        {
          id: 'r1',
          title: 'Morning standup',
          tag: 'Today',
          completed: false,
          schedule: { date: todayIso, time: '09:00', repeat: 'none' },
          subReminders: [{ id: 's1', title: 'Update board', completed: false }]
        },
        {
          id: 'r2',
          title: 'Urgent call',
          tag: 'Urgent',
          completed: false,
          subReminders: []
        },
        {
          id: 'r3',
          title: 'Submit tax form',
          tag: 'General',
          completed: false,
          schedule: { date: tomorrowIso, time: '14:30', repeat: 'none' },
          subReminders: []
        },
        {
          id: 'r4',
          title: 'Backlog read',
          tag: 'General',
          completed: false,
          subReminders: []
        }
      ])
    );

    window.localStorage.setItem(
      STORAGE_KEYS.NOTES,
      JSON.stringify([
        {
          id: 'n1',
          title: 'Sprint Plan',
          updatedAt: Date.now(),
          html:
            '<ul data-type="taskList">' +
            '<li data-type="taskItem" data-checked="false"><p>Ship TipTap editor</p></li>' +
            '<li data-type="taskItem" data-checked="true"><p>Done item</p></li>' +
            '</ul>' +
            '<div class="note-check-row"><input type="checkbox"><span class="note-check-text">Legacy open item</span></div>'
        }
      ])
    );

    const { payload, dateKey, localFallback } = await buildBriefingInput();

    expect(dateKey).toBe(todayIso);
    expect(localFallback.dateKey).toBe(todayIso);
    expect(payload.dueToday.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(payload.dueTomorrow.map((r) => r.id)).toEqual(['r3']);
    expect(payload.unscheduledActiveCount).toBe(1);
    expect(payload.notes[0]?.openChecks).toEqual([
      'Legacy open item',
      'Ship TipTap editor'
    ]);

    const notePoint = localFallback.todayPoints.find((p) => p.targetView === 'notes');
    expect(notePoint?.label).toBe('Sprint Plan');

    // Prose edits do not change which checklist entries appear.
    const existingNotes = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.NOTES) || '[]');
    existingNotes[0].html += '<p>Extra paragraph typed while brainstorming</p>';
    window.localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(existingNotes));
    const afterProseEdit = await buildBriefingInput();
    expect(afterProseEdit.payload.notes[0].openChecks).toEqual(payload.notes[0].openChecks);

    // Focus progress is calculated locally.
    window.localStorage.setItem(
      STORAGE_KEYS.POMODORO_STATE,
      JSON.stringify({ durations: { focus: 25 }, completedFocusSessions: 2 })
    );
    const afterPomodoro = await buildBriefingInput();
    expect(
      afterPomodoro.localFallback.todayPoints.some((p) => p.label.includes('50m focused'))
    ).toBe(true);

    // New checklist items appear on refresh.
    existingNotes[0].html +=
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>New check</p></li></ul>';
    window.localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(existingNotes));
    const afterTaskEdit = await buildBriefingInput();
    expect(afterTaskEdit.payload.notes[0].openChecks).toContain('New check');
  });
});
