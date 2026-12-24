import { describe, expect, it } from 'vitest';
import { buildDejaVuKey } from '../../../core/search/dejaVuStore';
import {
  cosineSimilarity,
  findDejaVuMatches,
  hashEmbeddingText,
  SEARCH_LIMITS,
  type DejaVuCandidate
} from '../../../core/search/similarity';

describe('Déjà Vu semantic memory helpers', () => {
  it('computes safe cosine similarity for identical, orthogonal, mismatched, and zero vectors', () => {
    expect(cosineSimilarity([1, 0, 0], [1, 0, 0])).toBeCloseTo(1, 6);
    expect(cosineSimilarity([1, 0, 0], [0, 1, 0])).toBeCloseTo(0, 6);
    expect(cosineSimilarity([1, 0, 0], [-1, 0, 0])).toBeCloseTo(-1, 6);
    expect(cosineSimilarity([0, 0, 0], [1, 0, 0])).toBe(0);
    expect(cosineSimilarity([1, 0], [1, 0, 0])).toBe(0);
  });

  it('hashes text deterministically and detects changes', () => {
    const h1 = hashEmbeddingText('Lease renewal checklist');
    const h2 = hashEmbeddingText('Lease renewal checklist');
    const h3 = hashEmbeddingText('Lease renewal checklist updated');
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it('ranks semantic matches, skips exact titles/excluded IDs, and enforces minScore & limit', () => {
    const candidates: DejaVuCandidate[] = [
      { kind: 'note', itemId: 'n1', title: 'Tax docs checklist', vector: [0.95, 0.31, 0] },
      { kind: 'reminder', itemId: 'r1', title: 'File federal taxes', vector: [0.85, 0.52, 0], meta: { postponeCount: 2 } },
      { kind: 'note', itemId: 'n2', title: 'Groceries', vector: [0, 0, 1] },
      { kind: 'reminder', itemId: 'r2', title: 'File taxes', vector: [1, 0, 0] },
      { kind: 'note', itemId: 'n3', title: 'Excluded note', vector: [0.99, 0.1, 0] }
    ];

    const matches = findDejaVuMatches([1, 0, 0], candidates, {
      minScore: 0.7,
      limit: 2,
      queryTitle: 'file taxes',
      excludeIds: new Set(['n3'])
    });

    expect(matches.map((m) => m.itemId)).toEqual(['n1', 'r1']);
    expect(matches[0].score).toBeGreaterThan(matches[1].score);
  });

  const at = (score: number) => [score, Math.sqrt(1 - score * score)];

  it('applies separate search limits to notes and reminders, including exactly at the limit', () => {
    const candidates: DejaVuCandidate[] = [
      { kind: 'note', itemId: 'note-in', title: 'A', vector: at(0.585) },
      { kind: 'note', itemId: 'note-out', title: 'B', vector: at(0.575) },
      { kind: 'reminder', itemId: 'reminder-in', title: 'C', vector: at(0.615) },
      { kind: 'reminder', itemId: 'reminder-out', title: 'D', vector: at(0.605) }
    ];
    const ids = (options: Parameters<typeof findDejaVuMatches>[2]) =>
      findDejaVuMatches([1, 0], candidates, { limit: 9, ...options }).map((m) => m.itemId);
    expect(ids({ minScore: SEARCH_LIMITS.minScore })).toEqual(['reminder-in', 'note-in']);
    expect(ids({ minScore: { note: 1, reminder: 1 } })).toEqual([]);
    expect(findDejaVuMatches([1, 0], [{ ...candidates[0], vector: [1, 0] }], {
      minScore: { note: 1, reminder: 1 }
    })).toHaveLength(1);
    // Suggestions while writing a reminder keep the stricter default.
    expect(ids({})).toEqual([]);
  });

  it('leaves out what is far behind the best of its kind, but never an open reminder behind a finished one', () => {
    const row = (itemId: string, score: number, completed?: boolean): DejaVuCandidate =>
      ({ kind: completed === undefined ? 'note' : 'reminder', itemId, title: itemId, vector: at(score), meta: { completed } });
    const matches = findDejaVuMatches([1, 0], [
      row('note best', 0.8), row('note near', 0.73), row('note far', 0.71),
      row('done best', 0.9, true), row('done far', 0.81, true),
      row('open best', 0.75, false), row('open near', 0.68, false), row('open far', 0.66, false)
    ], SEARCH_LIMITS);
    expect(matches.map((m) => m.itemId)).toEqual(['done best', 'note best', 'open best', 'note near', 'open near']);
  });

  it('isolates IndexedDB keys strictly per account scope', () => {
    const guestKey = buildDejaVuKey('guest', 'note', 'abc');
    const userAKey = buildDejaVuKey('user-a', 'note', 'abc');
    const userBKey = buildDejaVuKey('user-b', 'note', 'abc');
    expect(new Set([guestKey, userAKey, userBKey]).size).toBe(3);
  });
});
