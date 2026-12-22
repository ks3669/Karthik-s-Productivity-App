import { describe, expect, it } from 'vitest';
import { getBatchClusters, getBestBatchCluster } from './batchMode';
import { buildWeeklyMirror } from './weeklyMirror';
import type { ReminderItem } from './types';

function makeRem(overrides: Partial<ReminderItem> & { id: string; title: string }): ReminderItem {
  return {
    tag: 'General',
    completed: false,
    subReminders: [],
    ...overrides
  };
}

describe('Batch Mode (batchMode.ts)', () => {
  it('returns null when fewer than 2 active reminders share a place or category', () => {
    expect(
      getBestBatchCluster([
        makeRem({ id: '1', title: 'Write report', category: 'work' }),
        makeRem({ id: '2', title: 'Walk dog', category: 'health' }),
        makeRem({ id: '3', title: 'Old task', category: 'work', completed: true })
      ])
    ).toBeNull();
  });

  it('prefers specific place/context clusters on ties over broad categories', () => {
    const cluster = getBestBatchCluster([
      makeRem({ id: '1', title: 'Pick up rx at Walgreens', category: 'errands' }),
      makeRem({ id: '2', title: 'Buy bandages at CVS pharmacy', category: 'health' }),
      makeRem({ id: '3', title: 'Mow lawn', category: 'home' }),
      makeRem({ id: '4', title: 'Clean oven', category: 'home' })
    ]);
    expect(cluster?.label).toBe('Pharmacy');
    expect(cluster?.kind).toBe('place');
    expect(Array.from(cluster?.matchedIds ?? []).sort()).toEqual(['1', '2']);
  });

  it('selects the largest active category cluster when it beats place groups', () => {
    const cluster = getBestBatchCluster([
      makeRem({ id: '1', title: 'Pay electric', category: 'finance' }),
      makeRem({ id: '2', title: 'Review budget', category: 'finance' }),
      makeRem({ id: '3', title: 'Check savings', category: 'finance' }),
      makeRem({ id: '4', title: 'Pick up rx at CVS', category: 'health' }),
      makeRem({ id: '5', title: 'Buy cream at Walgreens', category: 'health' })
    ]);
    expect(cluster?.label).toBe('Finance');
    expect(cluster?.count).toBe(3);
  });

  it('returns all qualifying clusters including Quick Calls, Pharmacy, and Bank & Bills', () => {
    const clusters = getBatchClusters([
      makeRem({ id: '1', title: 'Call jayasri akka' }),
      makeRem({ id: '2', title: 'Call hari about website' }),
      makeRem({ id: '3', title: 'Call Kannappan about job' }),
      makeRem({ id: '4', title: 'Pick up prescription at CVS' }),
      makeRem({ id: '5', title: 'Buy bandages at Walgreens' }),
      makeRem({ id: '6', title: 'Pay electric utility bill' }),
      makeRem({ id: '7', title: 'Download 1099 tax form' }),
      makeRem({ id: '8', title: 'Check 0%APR credit card' })
    ]);

    expect(clusters.map((c) => `${c.label}:${c.count}`)).toEqual([
      'Bank & Bills:3',
      'Quick Calls:3',
      'Pharmacy:2'
    ]);
  });

  it('deduplicates identical place and category sets, keeping the place label', () => {
    const clusters = getBatchClusters([
      makeRem({ id: '1', title: 'Pick up prescription at CVS', category: 'health' }),
      makeRem({ id: '2', title: 'Buy bandages at Walgreens', category: 'health' })
    ]);

    expect(clusters).toHaveLength(1);
    expect(clusters[0]?.label).toBe('Pharmacy');
    expect(clusters[0]?.kind).toBe('place');
  });
});

describe('Weekly Honest Mirror (weeklyMirror.ts)', () => {
  it('stays honest with hasAnyData=false when history is empty', () => {
    const stats = buildWeeklyMirror([]);
    expect(stats.hasAnyData).toBe(false);
    expect(stats.dangerWindowLabel).toBeNull();
    expect(stats.mostMoved).toBeNull();
  });

  it('computes 7-day first-try completions, danger window, and most-moved active task', () => {
    const now = new Date('2026-12-22T18:00:00Z').getTime();
    const twoDaysAgo = now - 2 * 24 * 60 * 60 * 1000;
    const oldDone = now - 20 * 24 * 60 * 60 * 1000;
    const afternoonA = new Date(2026, 11, 20, 14, 15).getTime();
    const afternoonB = new Date(2026, 11, 21, 15, 30).getTime();

    const stats = buildWeeklyMirror(
      [
        makeRem({ id: '1', title: 'Easy win', completed: true, completedAt: twoDaysAgo, postponeCount: 0 }),
        makeRem({ id: '2', title: 'Moved then done', completed: true, completedAt: twoDaysAgo, postponeCount: 2 }),
        makeRem({ id: '3', title: 'Old done', completed: true, completedAt: oldDone, postponeCount: 0 }),
        makeRem({ id: '4', title: 'Taxes', postponeCount: 4, lastPostponedAt: afternoonA }),
        makeRem({ id: '5', title: 'Dentist', postponeCount: 3, lastPostponedAt: afternoonB })
      ],
      now
    );

    expect(stats.hasAnyData).toBe(true);
    expect(stats.completedFirstTry).toBe(1);
    expect(stats.completedAfterMoving).toBe(1);
    expect(stats.stuckActiveCount).toBe(2);
    expect(stats.mostMoved?.id).toBe('4');
    expect(stats.dangerWindowLabel).toBe('afternoons (12–5 PM)');
  });
});
