import { describe, expect, it } from 'vitest';
import {
  AVOIDANCE_POSTPONE_THRESHOLD,
  getAvoidanceState,
  getCategoryAvoidanceHint,
  isAvoidedReminder,
  suggestStarterStep
} from './avoidance';
import {
  MIN_ENERGY_SAMPLES,
  buildEnergyProfile,
  getEnergyMatches,
  getEnergyWindow
} from './energyMatch';
import { moveOpenTurn } from './overdue';
import type { ReminderItem } from './types';

function makeReminder(overrides: Partial<ReminderItem> & { id: string; title: string }): ReminderItem {
  return {
    tag: 'General',
    completed: false,
    subReminders: [],
    ...overrides
  };
}

describe('Avoidance Radar (avoidance.ts)', () => {
  it('triggers only for active reminders postponed at least 3 times', () => {
    expect(AVOIDANCE_POSTPONE_THRESHOLD).toBe(3);
    expect(isAvoidedReminder(makeReminder({ id: '1', title: 'Task A' }))).toBe(false);
    expect(isAvoidedReminder(makeReminder({ id: '2', title: 'Task B', postponeCount: 2 }))).toBe(false);
    expect(
      isAvoidedReminder(makeReminder({ id: '3', title: 'Task C', postponeCount: 5, completed: true }))
    ).toBe(false);

    const state = getAvoidanceState(makeReminder({ id: '4', title: 'File taxes', postponeCount: 4 }));
    expect(state.avoided).toBe(true);
    expect(state.postponeCount).toBe(4);
    expect(state.message).toContain('Moved 4×');
  });

  it('suggests tailored 2-minute starter steps by category with safe fallback', () => {
    expect(suggestStarterStep({ category: 'finance' })).toContain('bill');
    expect(suggestStarterStep({ category: 'study' })).toContain('2 pages');
    expect(suggestStarterStep({ category: null })).toContain('2 minutes');
  });

  it('spots repeatedly postponed categories while ignoring completed reminders', () => {
    const list = [
      makeReminder({ id: 'f1', title: 'Pay taxes', category: 'finance', postponeCount: 2 }),
      makeReminder({ id: 'f2', title: 'Check insurance', category: 'finance', postponeCount: 2 }),
      makeReminder({ id: 'h1', title: 'Call doctor', category: 'health', postponeCount: 5, completed: true }),
      makeReminder({ id: 'h2', title: 'Take vitamins', category: 'health', postponeCount: 1 })
    ];
    const fin = getCategoryAvoidanceHint(list, 'finance');
    expect(fin).not.toBeNull();
    expect(fin?.totalMoves).toBe(4);
    expect(fin?.message).toContain('Finance');
    expect(getCategoryAvoidanceHint(list, 'health')).toBeNull();
    expect(getCategoryAvoidanceHint(list, null)).toBeNull();
  });
});

describe('Energy Matcher (energyMatch.ts)', () => {
  it('maps hours accurately into morning, afternoon, evening, and night windows', () => {
    expect(getEnergyWindow(5)).toBe('morning');
    expect(getEnergyWindow(11)).toBe('morning');
    expect(getEnergyWindow(12)).toBe('afternoon');
    expect(getEnergyWindow(16)).toBe('afternoon');
    expect(getEnergyWindow(17)).toBe('evening');
    expect(getEnergyWindow(21)).toBe('evening');
    expect(getEnergyWindow(22)).toBe('night');
    expect(getEnergyWindow(4)).toBe('night');
  });

  it('returns null on cold start with fewer than MIN_ENERGY_SAMPLES completions', () => {
    const t = new Date(2026, 5, 10, 9, 0).getTime();
    const few = Array.from({ length: MIN_ENERGY_SAMPLES - 1 }, (_, i) =>
      makeReminder({
        id: `c-${i}`,
        title: `Done ${i}`,
        category: 'work',
        completed: true,
        completedAt: t
      })
    );
    expect(buildEnergyProfile(few).sampleCount).toBe(4);
    expect(getEnergyMatches(few, new Date(2026, 5, 10, 9, 30))).toBeNull();
  });

  it('matches active reminders to the user’s strongest categories for the current hour', () => {
    const morning = new Date(2026, 5, 10, 9, 0).getTime();
    const afternoon = new Date(2026, 5, 10, 14, 0).getTime();

    const reminders: ReminderItem[] = [
      // Completed history: Study in morning, Finance & Errands in afternoon
      makeReminder({ id: 'h1', title: 'Read ch 1', category: 'study', completed: true, completedAt: morning }),
      makeReminder({ id: 'h2', title: 'Read ch 2', category: 'study', completed: true, completedAt: morning }),
      makeReminder({ id: 'h3', title: 'Pay rent', category: 'finance', completed: true, completedAt: afternoon }),
      makeReminder({ id: 'h4', title: 'Pay electric', category: 'finance', completed: true, completedAt: afternoon }),
      makeReminder({ id: 'h5', title: 'Buy milk', category: 'errands', completed: true, completedAt: afternoon }),
      // Active tasks
      makeReminder({ id: 'a1', title: 'Study algorithms', category: 'study', tag: 'Today' }),
      makeReminder({ id: 'a2', title: 'Check card balance', category: 'finance', tag: 'General' }),
      makeReminder({ id: 'a3', title: 'Pay car insurance', category: 'finance', tag: 'Urgent' }),
      makeReminder({ id: 'a4', title: 'Drop off return', category: 'errands', tag: 'General' })
    ];

    const pm = getEnergyMatches(reminders, new Date(2026, 5, 10, 15, 0));
    expect(pm).not.toBeNull();
    expect(pm?.window).toBe('afternoon');
    expect(pm?.topCategories).toEqual(['finance', 'errands']);
    // Urgent finance task ranks first, followed by other finance, then errands (study excluded).
    expect(pm?.matchedReminders.map((r) => r.id)).toEqual(['a3', 'a2', 'a4']);

    const am = getEnergyMatches(reminders, new Date(2026, 5, 10, 10, 0));
    expect(am?.window).toBe('morning');
    expect(am?.topCategories).toEqual(['study']);
    expect(am?.matchedReminders.map((r) => r.id)).toEqual(['a1']);
  });

  it('names a missed turn that was moved, and not its rhythm as well, which only waits for the next one', () => {
    const now = new Date(2026, 11, 23, 9, 40);
    const history = Array.from({ length: MIN_ENERGY_SAMPLES }, (_, i) =>
      makeReminder({ id: `h${i}`, title: `Water plant ${i}`, category: 'home', completed: true, completedAt: now.getTime() })
    );
    const mondays = { date: '2026-12-07', time: '08:00', repeat: 'weekly', weeklyDays: [1] } satisfies ReminderItem['schedule'];
    const plants = makeReminder({ id: 'rhythm', title: 'Water the plants', category: 'home', createdAt: 1, schedule: mondays });
    const ids = (reminders: ReminderItem[]) => getEnergyMatches([...history, ...reminders], now)?.matchedReminders.map(({ id }) => id);
    expect(ids([plants])).toEqual(['rhythm']);
    expect(ids(moveOpenTurn(plants, '2026-12-23', now, 'once'))).toEqual(['once']);
  });
});
