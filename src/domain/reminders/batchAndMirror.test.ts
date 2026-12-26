import { describe, expect, it } from 'vitest';
import { getBatchClusters, getBestBatchCluster } from './batchMode';
import { moveOpenTurn } from './overdue';
import { buildWeeklyMirror } from './weeklyMirror';
import type { ReminderCategory, ReminderItem } from './types';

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

  it('keeps going with a category this version does not know, which another device can have saved', () => {
    const unknown = 'garden' as ReminderCategory;
    const clusters = getBatchClusters([
      makeRem({ id: '1', title: 'Mow the lawn', category: unknown }),
      makeRem({ id: '2', title: 'Water roses', category: unknown }),
      makeRem({ id: '3', title: 'Pay electric', category: 'finance' }),
      makeRem({ id: '4', title: 'Review budget', category: 'finance' })
    ]);
    expect(clusters.map(({ label, count }) => [label, count])).toEqual([['Finance', 2], ['garden', 2]]);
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
      makeRem({ id: '1', title: 'Call sister about dinner' }),
      makeRem({ id: '2', title: 'Call colleague about website' }),
      makeRem({ id: '3', title: 'Call recruiter about job' }),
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

  it('batches reminders sharing literal repeated words or close typos via fuzzy matching', () => {
    const clusters = getBatchClusters([
      makeRem({ id: '1', title: 'Prepare JPMorgan interview notes' }),
      makeRem({ id: '2', title: 'Mock intervew practice' }),
      makeRem({ id: '3', title: 'Send gift to Karthik' }),
      makeRem({ id: '4', title: 'Dinner with Karthk' }),
      makeRem({ id: '5', title: 'Walk outside' })
    ]);

    const interview = clusters.find((c) => c.kind === 'fuzzy' && /interview|intervew/i.test(c.label));
    const karthik = clusters.find((c) => c.kind === 'fuzzy' && /karthik|karthk/i.test(c.label));

    expect(Array.from(interview?.matchedIds ?? []).sort()).toEqual(['1', '2']);
    expect(Array.from(karthik?.matchedIds ?? []).sort()).toEqual(['3', '4']);
  });

  it('batches semantically similar reminders using on-device Déjà Vu vectors', () => {
    const vectors = new Map<string, number[]>([
      ['1', [0.95, 0.31, 0]],
      ['2', [0.93, 0.36, 0]],
      ['3', [0, 0, 1]]
    ]);
    const clusters = getBatchClusters(
      [
        makeRem({ id: '1', title: 'Book dentist appointment' }),
        makeRem({ id: '2', title: 'Get teeth cleaned soon' }),
        makeRem({ id: '3', title: 'Water balcony plants' })
      ],
      { semanticVectors: vectors }
    );

    const sem = clusters.find((c) => c.kind === 'semantic');
    expect(sem).toBeDefined();
    expect(Array.from(sem?.matchedIds ?? []).sort()).toEqual(['1', '2']);
  });

  it('links matches transitively and leaves incomplete vectors out', () => {
    const semanticVectors = new Map([
      ['a', [1, 0]], ['b', [1, 1]], ['c', [0, 1]], ['d', new Array<number>(2)]
    ]);
    const items = ['a', 'b', 'c', 'd'].map(id => makeRem({ id, title: id }));
    const clusters = getBatchClusters(items, { semanticVectors, semanticThreshold: 0.7 });
    expect(clusters).toHaveLength(1);
    expect(clusters[0]?.matchedIds).toEqual(new Set(['a', 'b', 'c']));
    expect(clusters[0]?.label).toBe('Similar: a');
  });

  it('drops noisy fuzzy/semantic subsets already covered by a larger cluster', () => {
    const vectors = new Map<string, number[]>([
      ['1', [0.99, 0.1, 0]],
      ['2', [0.98, 0.15, 0]]
    ]);
    const clusters = getBatchClusters(
      [
        makeRem({ id: '1', title: 'Call sister about dinner' }),
        makeRem({ id: '2', title: 'Call colleague about website' }),
        makeRem({ id: '3', title: 'Call recruiter about job' })
      ],
      { semanticVectors: vectors }
    );

    expect(clusters.map((c) => c.label)).toEqual(['Quick Calls']);
  });
});

describe('a missed turn that was moved, next to its rhythm', () => {
  const now = new Date(2026, 11, 23, 9, 40);
  const birthday = makeRem({
    id: 'rhythm',
    title: 'Call grandma',
    category: 'home',
    schedule: { date: '2024-12-22', time: null, repeat: 'yearly' }
  });
  const moved = moveOpenTurn(birthday, '2026-12-23', now, 'once');

  it('is one thing to do, and not two to do together', () => {
    expect(moved.map(({ id }) => id)).toEqual(['once', 'rhythm']);
    expect(getBatchClusters(moved)).toEqual([]);

    // With another call, the one of today counts and not the one of next year.
    const [calls] = getBatchClusters([...moved, makeRem({ id: 'bank', title: 'Call the bank' })]);
    expect([calls.label, calls.count, [...calls.matchedIds]]).toEqual(['Quick Calls', 2, ['once', 'bank']]);
  });

  it('is "moved first, then done" in the week when it is done, and not "done on the first try"', () => {
    const [once, rhythm] = moved;
    const week = buildWeeklyMirror([{ ...once, completed: true, completedAt: now.getTime() }, rhythm], now.getTime());
    expect([week.completedFirstTry, week.completedAfterMoving, week.stuckActiveCount]).toEqual([0, 1, 0]);
  });

  it('was moved once, so nothing is said yet about when things are moved most', () => {
    expect(buildWeeklyMirror(moved, now.getTime()).dangerWindowLabel).toBeNull();
    const another = moveOpenTurn({ ...birthday, id: 'other', title: 'Write to Ben' }, '2026-12-23', now, 'other-once');
    expect(buildWeeklyMirror([...moved, ...another], now.getTime()).dangerWindowLabel).toBe('mornings (before noon)');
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
