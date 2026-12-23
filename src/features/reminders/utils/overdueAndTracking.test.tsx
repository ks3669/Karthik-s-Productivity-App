// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { useReminders } from '../hooks/useReminders';
import {
  applyPostponeToReminder,
  formatShortCompletedDate,
  getOverdueReminders,
  isReminderOverdue,
  isSchedulePostponed,
  resolveOverdueTargetDate
} from '../../../domain/reminders/overdue';
import { evaluateDuplicateReminder } from '../../../domain/reminders/dedupe';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { OverdueTriageBar } from '../components/OverdueTriageBar';

function makeReminder(overrides: Partial<ReminderItem> = {}): ReminderItem {
  return {
    id: overrides.id ?? 'r1',
    title: overrides.title ?? 'Test reminder',
    tag: overrides.tag ?? 'General',
    completed: overrides.completed ?? false,
    schedule: overrides.schedule ?? null,
    subReminders: overrides.subReminders ?? [],
    ...overrides
  };
}

async function mount(node: React.ReactElement) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  const container = document.createElement('div');
  const root = createRoot(container);
  await act(async () => root.render(node));
  return {
    container,
    unmount: async () => {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    }
  };
}

describe('overdue detection & resolution (domain/reminders/overdue)', () => {
  const now = new Date(2026, 11, 21, 14, 30); // Mon Dec 21, 2026 at 2:30 PM

  it('detects past dates and past times today, while ignoring completed/unscheduled/future items', () => {
    const pastDay = makeReminder({
      id: 'past-day',
      schedule: { date: '2026-12-20', time: '20:00', repeat: 'none' }
    });
    const pastToday = makeReminder({
      id: 'past-today',
      schedule: { date: '2026-12-21', time: '09:00', repeat: 'none' }
    });
    const laterToday = makeReminder({
      id: 'later-today',
      schedule: { date: '2026-12-21', time: '18:00', repeat: 'none' }
    });
    const allDayToday = makeReminder({
      id: 'all-day-today',
      schedule: { date: '2026-12-21', time: null, repeat: 'none' }
    });
    const completedPast = makeReminder({
      id: 'completed-past',
      completed: true,
      schedule: { date: '2026-12-19', time: null, repeat: 'none' }
    });
    const unscheduled = makeReminder({ id: 'unsched', schedule: null });
    const malformed = makeReminder({
      id: 'malformed',
      schedule: { date: 'bad-date', time: '99:99', repeat: 'none' }
    });

    expect(isReminderOverdue(pastDay, now)).toBe(true);
    expect(isReminderOverdue(pastToday, now)).toBe(true);
    expect(isReminderOverdue(laterToday, now)).toBe(false);
    expect(isReminderOverdue(allDayToday, now)).toBe(false);
    expect(isReminderOverdue(completedPast, now)).toBe(false);
    expect(isReminderOverdue(unscheduled, now)).toBe(false);
    expect(isReminderOverdue(malformed, now)).toBe(false);

    const overdue = getOverdueReminders(
      [pastDay, pastToday, laterToday, allDayToday, completedPast, unscheduled, malformed],
      now
    );
    expect(overdue.map((r) => r.id)).toEqual(['past-day', 'past-today']);
  });

  it('resolves Today, Tomorrow, and This Weekend across Mon/Sat/Sun', () => {
    const mon = new Date(2026, 11, 21, 10, 0);
    expect(resolveOverdueTargetDate('today', mon)).toBe('2026-12-21');
    expect(resolveOverdueTargetDate('tomorrow', mon)).toBe('2026-12-22');
    expect(resolveOverdueTargetDate('weekend', mon)).toBe('2026-12-26');

    const sat = new Date(2026, 11, 26, 10, 0);
    expect(resolveOverdueTargetDate('weekend', sat)).toBe('2026-12-27');

    const sun = new Date(2026, 11, 27, 10, 0);
    expect(resolveOverdueTargetDate('weekend', sun)).toBe('2027-01-02');
  });

  it('increments postponeCount, clears passed time when moving to Today, and preserves metadata', () => {
    const rem = makeReminder({
      category: 'finance',
      postponeCount: 1,
      schedule: { date: '2026-12-20', time: '09:00', repeat: 'monthly' }
    });

    const movedToday = applyPostponeToReminder(rem, '2026-12-21', now);
    expect(movedToday.schedule).toEqual({ date: '2026-12-21', time: null, repeat: 'monthly' });
    expect(movedToday.postponeCount).toBe(2);
    expect(movedToday.lastPostponedAt).toBe(now.getTime());
    expect(movedToday.category).toBe('finance');
    expect(isReminderOverdue(movedToday, now)).toBe(false);

    const movedTomorrow = applyPostponeToReminder(rem, '2026-12-22', now);
    expect(movedTomorrow.schedule).toEqual({ date: '2026-12-22', time: '09:00', repeat: 'monthly' });
    expect(movedTomorrow.postponeCount).toBe(2);
  });

  it('counts manual schedule change as postponed only when date moves strictly later', () => {
    const base = { date: '2026-12-21', time: '09:00', repeat: 'none' as const };
    expect(isSchedulePostponed(base, { ...base, date: '2026-12-22' })).toBe(true);
    expect(isSchedulePostponed(base, { ...base, date: '2026-12-21', time: '14:00' })).toBe(false);
    expect(isSchedulePostponed(base, { ...base, date: '2026-12-20' })).toBe(false);
    expect(isSchedulePostponed(null, base)).toBe(false);
  });

  it('formats completed timestamps cleanly', () => {
    expect(formatShortCompletedDate(now.getTime(), now)).toBe('Done today');
    const yest = new Date(2026, 11, 20, 18, 0).getTime();
    expect(formatShortCompletedDate(yest, now)).toBe('Done yesterday');
    const older = new Date(2026, 10, 5, 12, 0).getTime();
    expect(formatShortCompletedDate(older, now)).toMatch(/^Done Nov 5$/);
  });
});

describe('OverdueTriageBar', () => {
  it('stays hidden when there are no overdue items and no undo notice', async () => {
    const view = await mount(<OverdueTriageBar overdueCount={0} onMoveAll={vi.fn()} />);
    try {
      expect(view.container.innerHTML).toBe('');
    } finally {
      await view.unmount();
    }
  });

  it('renders calm count and triggers Today, Tomorrow, and This Weekend actions', async () => {
    const onMoveAll = vi.fn();
    const view = await mount(<OverdueTriageBar overdueCount={3} onMoveAll={onMoveAll} />);
    try {
      expect(view.container.textContent).toContain('3 overdue reminders');
      const buttons = Array.from(view.container.querySelectorAll('button'));
      await act(async () => {
        buttons.find((b) => b.textContent === 'Today')?.click();
        buttons.find((b) => b.textContent === 'Tomorrow')?.click();
        buttons.find((b) => b.textContent === 'This Weekend')?.click();
      });
      expect(onMoveAll.mock.calls).toEqual([['today'], ['tomorrow'], ['weekend']]);
    } finally {
      await view.unmount();
    }
  });

  it('offers "Do it now" before the buttons that postpone, only when it has something to start', async () => {
    const onDoNow = vi.fn();
    const onMoveAll = vi.fn();
    const view = await mount(<OverdueTriageBar overdueCount={2} onMoveAll={onMoveAll} onDoNow={onDoNow} />);
    try {
      const labels = Array.from(view.container.querySelectorAll('button')).map((b) => b.textContent);
      expect(labels).toEqual(['Do it now', 'Today', 'Tomorrow', 'This Weekend']);
      await act(async () => {
        view.container.querySelector('button')?.click();
      });
      expect(onDoNow).toHaveBeenCalledTimes(1);
      expect(onMoveAll).not.toHaveBeenCalled();
    } finally {
      await view.unmount();
    }

    // Without a way to start one, the bar is as it was.
    const plain = await mount(<OverdueTriageBar overdueCount={2} onMoveAll={onMoveAll} />);
    try {
      expect(plain.container.textContent).not.toContain('Do it now');
    } finally {
      await plain.unmount();
    }

    // Nothing is late any more: only the notice about the move is left.
    const moved = await mount(
      <OverdueTriageBar
        overdueCount={0}
        onMoveAll={onMoveAll}
        onDoNow={onDoNow}
        undoNotice={{ count: 2, targetLabel: 'Tomorrow' }}
        onUndo={vi.fn()}
      />
    );
    try {
      expect(moved.container.textContent).not.toContain('Do it now');
    } finally {
      await moved.unmount();
    }
  });

  it('shows Undo notice after bulk rescheduling and calls undo/dismiss cleanly', async () => {
    const onUndo = vi.fn();
    const onDismissUndo = vi.fn();
    const view = await mount(
      <OverdueTriageBar
        overdueCount={0}
        onMoveAll={vi.fn()}
        undoNotice={{ count: 3, targetLabel: 'Tomorrow' }}
        onUndo={onUndo}
        onDismissUndo={onDismissUndo}
      />
    );
    try {
      expect(view.container.textContent).toContain('Moved 3 overdue reminders to Tomorrow');
      await act(async () => {
        Array.from(view.container.querySelectorAll('button'))
          .find((b) => b.textContent === 'Undo')
          ?.click();
        (
          view.container.querySelector('button[aria-label="Dismiss reschedule notice"]') as HTMLButtonElement | null
        )?.click();
      });
      expect(onUndo).toHaveBeenCalledTimes(1);
      expect(onDismissUndo).toHaveBeenCalledTimes(1);
    } finally {
      await view.unmount();
    }
  });
});

describe('useReminders updatedAt sync-merge safety', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('bumps updatedAt on title edit, sub-reminder mutations, and recurring advance', async () => {
    const initial: ReminderItem[] = [
      makeReminder({
        id: 'rem-sync',
        title: 'Weekly review',
        updatedAt: 100,
        schedule: { date: '2026-12-21', time: '09:00', repeat: 'daily' },
        subReminders: [{ id: 'sub-1', title: 'Check inbox', completed: false }]
      })
    ];
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(initial));

    let api!: ReturnType<typeof useReminders>;
    function Harness() {
      api = useReminders();
      return null;
    }

    const view = await mount(<Harness />);
    try {
      let prevTs = 100;
      const assertBumped = (label: string) => {
        const cur = api.reminders.find((r) => r.id === 'rem-sync')!;
        expect(cur.updatedAt, label).toBeGreaterThan(prevTs);
        prevTs = cur.updatedAt!;
      };

      const step = async (fn: () => void, label: string) => {
        await new Promise((r) => setTimeout(r, 2));
        await act(async () => fn());
        assertBumped(label);
      };

      await step(() => api.editReminderTitle('rem-sync', 'Updated review'), 'editReminderTitle');
      await step(() => api.addSubReminder('rem-sync', 'Plan tomorrow'), 'addSubReminder');
      await step(() => api.toggleSubReminder('rem-sync', 'sub-1'), 'toggleSubReminder');
      await step(
        () => api.editSubReminderTitle('rem-sync', 'sub-1', 'Inbox zero'),
        'editSubReminderTitle'
      );
      await step(() => api.deleteSubReminder('rem-sync', 'sub-1'), 'deleteSubReminder');
      await step(() => api.advanceRecurringReminder('rem-sync'), 'advanceRecurringReminder');
    } finally {
      await view.unmount();
    }
  });
});

describe('the Next button on a finished repeating reminder', () => {
  // Wednesday December 23, 2026, a quarter past ten. Only the date is faked: timers run as usual.
  const NOW = new Date(2026, 11, 23, 10, 15);
  const earlierToday = new Date(2026, 11, 23, 9, 30).getTime();
  const threeDaysAgo = new Date(2026, 11, 20, 8, 30).getTime();

  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(NOW);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Saves one reminder, presses Next on it through the real hook, and gives back what it became. */
  async function pressNext(saved: ReminderItem) {
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify([saved]));

    let api!: ReturnType<typeof useReminders>;
    function Harness() {
      api = useReminders();
      return null;
    }

    const view = await mount(<Harness />);
    try {
      await act(async () => api.advanceRecurringReminder(saved.id));
      return api.reminders.find((r) => r.id === saved.id)!;
    } finally {
      await view.unmount();
    }
  }

  const finished = (schedule: ReminderItem['schedule'], completedAt: number | null): ReminderItem =>
    makeReminder({
      id: 'repeat',
      completed: true,
      completedAt,
      updatedAt: 100,
      schedule,
      subReminders: [{ id: 'sub-1', title: 'Check inbox', completed: true }]
    });

  it('re-opens the reminder on its next day, with its sub-tasks unticked', async () => {
    const after = await pressNext(finished({ date: '2026-12-23', time: '09:00', repeat: 'daily' }, earlierToday));

    expect(after.completed).toBe(false);
    expect(after.schedule).toEqual({ date: '2026-12-24', time: '09:00', repeat: 'daily' });
    expect(after.subReminders).toEqual([{ id: 'sub-1', title: 'Check inbox', completed: false }]);
    expect(after.updatedAt).toBeGreaterThan(100);
  });

  it('catches up in one press when the reminder fell behind, and uses the saved tick time', async () => {
    const behind = { date: '2026-12-01', time: '09:00', repeat: 'daily' } as const;
    // Ticked three days ago: today's turn has not been done, so it comes back for today.
    expect((await pressNext(finished(behind, threeDaysAgo))).schedule?.date).toBe('2026-12-23');
    // Ticked today: today's turn is done, so it moves on to tomorrow.
    expect((await pressNext(finished(behind, earlierToday))).schedule?.date).toBe('2026-12-24');
    // No tick time was saved: today's turn is not dropped.
    expect((await pressNext(finished(behind, null))).schedule?.date).toBe('2026-12-23');
  });

  it("keeps tonight's turn when last night's reminder was ticked this morning", async () => {
    const evenings = { date: '2026-12-22', time: '21:00', repeat: 'daily' } as const;
    const thisMorning = new Date(2026, 11, 23, 8, 0).getTime();
    const lastNight = new Date(2026, 11, 22, 21, 10).getTime();
    // Ticked at 8:00 for last night's turn: tonight at 21:00 is still to come.
    expect((await pressNext(finished(evenings, thisMorning))).schedule?.date).toBe('2026-12-23');
    expect((await pressNext(finished(evenings, lastNight))).schedule?.date).toBe('2026-12-23');
    // The same reminder with no time of day: a tick made today is for today.
    const anyTime = { date: '2026-12-22', time: null, repeat: 'daily' } as const;
    expect((await pressNext(finished(anyTime, thisMorning))).schedule?.date).toBe('2026-12-24');
  });

  it('keeps "the 31st" through a shorter month, in what is really saved', async () => {
    // Done early, so the saved date is still to come.
    const february = await pressNext(finished({ date: '2027-01-31', time: null, repeat: 'monthly' }, earlierToday));
    expect(february.schedule).toEqual({
      date: '2027-02-28',
      time: null,
      repeat: 'monthly',
      monthDay: { day: 31, date: '2027-02-28' }
    });

    // What the hook wrote to storage is what the next press reads back.
    const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.REMINDERS) ?? '[]') as ReminderItem[];
    expect(saved[0].schedule?.monthDay).toEqual({ day: 31, date: '2027-02-28' });

    const march = await pressNext({ ...saved[0], completed: true, completedAt: earlierToday });
    expect(march.schedule?.date).toBe('2027-03-31');
    expect(march.schedule && 'monthDay' in march.schedule).toBe(false);
  });

  it('leaves the reminder finished when there is no next day to move to', async () => {
    // Every 101 years: the next day is further off than the search for one looks.
    const schedule = {
      date: '2026-01-28',
      time: null,
      repeat: 'custom',
      customEvery: 101,
      customUnit: 'years'
    } as const;
    const after = await pressNext(finished(schedule, 500));

    // Before, it came back unticked on the very day it had been finished for.
    expect(after.completed).toBe(true);
    expect(after.completedAt).toBe(500);
    expect(after.schedule).toEqual(schedule);
    expect(after.subReminders).toEqual([{ id: 'sub-1', title: 'Check inbox', completed: true }]);
    expect(after.updatedAt).toBe(100);
  });
});

describe('typing a reminder a second time, after "Next" kept its day of the month', () => {
  const KEPT = { day: 31, date: '2027-02-28' };
  // "The 31st", which "Next" has put on the last day of February.
  const rent = (time: string | null = null, monthDay: typeof KEPT | null = KEPT): ReminderItem =>
    makeReminder({
      id: 'rent',
      title: 'Pay rent',
      updatedAt: 100,
      schedule: { date: '2027-02-28', time, repeat: 'monthly', ...(monthDay ? { monthDay } : {}) }
    });

  beforeEach(() => {
    window.localStorage.clear();
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 23, 10, 15));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /**
   * Does what the Reminders page does when a title that is already in the list is typed again:
   * asks the duplicate check, then saves through the real hook. On a conflict the page asks, and
   * this takes the answer "use the new one", which saves the typed schedule as it is.
   */
  async function typeAgain(saved: ReminderItem, typed: ReminderSchedule | null) {
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify([saved]));

    let api!: ReturnType<typeof useReminders>;
    function Harness() {
      api = useReminders();
      return null;
    }

    const view = await mount(<Harness />);
    try {
      expect(api.reminders).toHaveLength(1);
      const decision = evaluateDuplicateReminder(api.reminders, { title: 'pay rent', schedule: typed });
      if (decision.kind === 'none') throw new Error('The duplicate check did not see the reminder');
      const schedule = decision.kind === 'auto-replace' ? decision.nextSchedule : typed;
      await act(async () => api.mergeDuplicateReminder(decision.existing.id, { schedule }));

      const stored = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.REMINDERS) ?? '[]') as ReminderItem[];
      expect(stored).toHaveLength(1);
      expect(stored[0].updatedAt).toBeGreaterThan(100);
      return { outcome: decision.reason, schedule: stored[0].schedule };
    } finally {
      await view.unmount();
    }
  }

  it('keeps "the 31st" when the merged schedule is for the same date and still monthly', async () => {
    // Typed with no date at all: the one in the list is kept.
    expect(await typeAgain(rent(), null)).toStrictEqual({
      outcome: 'keep-existing-richer',
      schedule: { date: '2027-02-28', time: null, repeat: 'monthly', monthDay: KEPT }
    });
    // Typed with the very same date.
    expect(await typeAgain(rent(), { date: '2027-02-28', time: null, repeat: 'monthly' })).toStrictEqual({
      outcome: 'same-schedule',
      schedule: { date: '2027-02-28', time: null, repeat: 'monthly', monthDay: KEPT }
    });
    // Typed with a time added: the new schedule is saved, and the kept day comes with it.
    expect(await typeAgain(rent(), { date: '2027-02-28', time: '09:00', repeat: 'monthly' })).toStrictEqual({
      outcome: 'more-info',
      schedule: { date: '2027-02-28', time: '09:00', repeat: 'monthly', monthDay: KEPT }
    });
    // Typed with another time, and the answer to the question was "use the new one".
    expect(
      await typeAgain(rent('08:00'), { date: '2027-02-28', time: '17:00', repeat: 'monthly' })
    ).toStrictEqual({
      outcome: 'conflicting-time',
      schedule: { date: '2027-02-28', time: '17:00', repeat: 'monthly', monthDay: KEPT }
    });
  });

  it('starts afresh when the new schedule is for another date or another kind of repeat', async () => {
    expect(await typeAgain(rent(), { date: '2027-03-05', time: null, repeat: 'monthly' })).toStrictEqual({
      outcome: 'conflicting-future-dates',
      schedule: { date: '2027-03-05', time: null, repeat: 'monthly' }
    });
    expect(await typeAgain(rent(), { date: '2027-02-28', time: null, repeat: 'weekly' })).toStrictEqual({
      outcome: 'conflicting-repeat',
      schedule: { date: '2027-02-28', time: null, repeat: 'weekly' }
    });
  });

  it('adds nothing to a reminder that had no kept day', async () => {
    expect(await typeAgain(rent(null, null), null)).toStrictEqual({
      outcome: 'keep-existing-richer',
      schedule: { date: '2027-02-28', time: null, repeat: 'monthly' }
    });
    expect(
      await typeAgain(rent(null, null), { date: '2027-02-28', time: '09:00', repeat: 'monthly' })
    ).toStrictEqual({
      outcome: 'more-info',
      schedule: { date: '2027-02-28', time: '09:00', repeat: 'monthly' }
    });
  });
});
