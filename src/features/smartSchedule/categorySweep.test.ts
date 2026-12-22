// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReminderItem } from '../../domain/reminders/types';
import {
  findUncategorizedForSweep,
  hasCompletedCategorySweep,
  markCategorySweepCompleted,
  runLocalCategorySweep
} from './categorySweep';
import type { LocalSchedulePrediction } from './types';

function makeRem(id: string, title: string, category?: ReminderItem['category']): ReminderItem {
  return {
    id,
    title,
    tag: 'General',
    category,
    completed: false,
    subReminders: []
  };
}

describe('categorySweep', () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it('tracks one-time sweep completion independently per account scope', () => {
    expect(hasCompletedCategorySweep('guest')).toBe(false);
    expect(hasCompletedCategorySweep('user-a')).toBe(false);

    markCategorySweepCompleted('guest');
    expect(hasCompletedCategorySweep('guest')).toBe(true);
    expect(hasCompletedCategorySweep('user-a')).toBe(false);
  });

  it('selects only uncategorized reminders with at least 3 characters', () => {
    const list = [
      makeRem('1', 'Pay rent'),
      makeRem('2', 'Buy milk', 'errands'),
      makeRem('3', 'Hi'),
      makeRem('4', 'Study math', null)
    ];
    expect(findUncategorizedForSweep(list).map((r) => r.id)).toEqual(['1', '4']);
  });

  it('separates confident V2 predictions from low-confidence and errored items', async () => {
    const candidates = [makeRem('1', 'Pay rent'), makeRem('2', 'Thing'), makeRem('3', 'Crash')];
    const predict = vi.fn(async (title: string): Promise<LocalSchedulePrediction> => {
      if (title === 'Crash') throw new Error('worker failed');
      if (title === 'Pay rent') {
        return {
          modelId: 'bge-small-v2',
          category: {
            label: 'finance',
            confidence: 0.99,
            probabilities: { work: 0, home: 0, errands: 0, finance: 0.99, health: 0, study: 0, travel: 0 },
            confident: true
          },
          day: { label: 'weekday', confidence: 0.8, probabilities: { weekday: 0.8, weekend: 0.2 }, confident: true },
          isConfident: true
        };
      }
      return {
        modelId: 'bge-small-v2',
        category: {
          label: 'work',
          confidence: 0.45,
          probabilities: { work: 0.45, home: 0.55, errands: 0, finance: 0, health: 0, study: 0, travel: 0 },
          confident: false
        },
        day: { label: 'weekday', confidence: 0.5, probabilities: { weekday: 0.5, weekend: 0.5 }, confident: false },
        isConfident: false
      };
    });

    const res = await runLocalCategorySweep(candidates, predict);
    expect(res.aborted).toBe(false);
    expect(res.errorCount).toBe(1);
    expect(res.failedAll).toBe(false);
    expect(res.applied).toEqual([{ id: '1', category: 'finance' }]);
    expect(res.unsureIds).toEqual(['2', '3']);
  });

  it('flags failedAll when every prediction errors so callers can retry later', async () => {
    const candidates = [makeRem('1', 'Pay rent'), makeRem('2', 'Call mom')];
    const predict = vi.fn(async () => {
      throw new Error('offline');
    });
    const res = await runLocalCategorySweep(candidates, predict);
    expect(res.aborted).toBe(false);
    expect(res.errorCount).toBe(2);
    expect(res.failedAll).toBe(true);
    expect(res.applied).toEqual([]);
  });
});
