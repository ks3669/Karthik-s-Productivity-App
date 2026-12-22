import { describe, expect, it } from 'vitest';
import { buildDejaVuKey } from '../../../core/search/dejaVuStore';
import {
  cosineSimilarity,
  findDejaVuMatches,
  hashEmbeddingText,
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

  it('isolates IndexedDB keys strictly per account scope', () => {
    const guestKey = buildDejaVuKey('guest', 'note', 'abc');
    const userAKey = buildDejaVuKey('user-a', 'note', 'abc');
    const userBKey = buildDejaVuKey('user-b', 'note', 'abc');
    expect(new Set([guestKey, userAKey, userBKey]).size).toBe(3);
  });
});
