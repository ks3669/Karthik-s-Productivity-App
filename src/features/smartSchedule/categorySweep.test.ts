// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ReminderItem } from '../../domain/reminders/types';
import {
  MAX_GEMINI_SWEEP_ITEMS,
  findUncategorizedForSweep,
  hasCompletedCategorySweep,
  markCategorySweepCompleted,
  runControlledGeminiSweep,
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

  it('strictly caps Gemini fallback at MAX_GEMINI_SWEEP_ITEMS and stops on auth-required', async () => {
    const many = Array.from({ length: 8 }, (_, i) => makeRem(`u-${i}`, `Ambiguous ${i}`));
    const askAi = vi.fn(async () => ({
      status: 'ok' as const,
      suggestion: {
        source: 'gemini' as const,
        schedule: null,
        displayLabel: null,
        category: 'errands' as const,
        dayType: null,
        confidence: null
      }
    }));

    const capped = await runControlledGeminiSweep(many, askAi, { maxItems: 20 });
    expect(askAi).toHaveBeenCalledTimes(MAX_GEMINI_SWEEP_ITEMS);
    expect(capped.applied).toHaveLength(MAX_GEMINI_SWEEP_ITEMS);
    expect(capped.remainingCount).toBe(3);
    expect(capped.authRequired).toBe(false);

    const authFail = vi.fn(async () => ({ status: 'auth-required' as const }));
    const blocked = await runControlledGeminiSweep(many.slice(0, 3), authFail);
    expect(authFail).toHaveBeenCalledTimes(1);
    expect(blocked.authRequired).toBe(true);
    expect(blocked.applied).toHaveLength(0);
  });
});
