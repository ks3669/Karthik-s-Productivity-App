import { describe, expect, it } from 'vitest';
import {
  buildPersonalMemoryKey,
  resolvePersonalCategoryMatch
} from './personalMemory';
import { hashEmbeddingText } from './similarity';

describe('Personal Category Memory (zero-training, on-device)', () => {
  it('overrides V2 with a matching user-applied or corrected category', () => {
    const res = resolvePersonalCategoryMatch([1, 0, 0], [
      {
        vector: Float32Array.from([0.95, 0.31, 0]),
        category: 'health',
        action: 'corrected',
        updatedAt: 200
      }
    ]);
    expect(res.kind).toBe('override');
    if (res.kind === 'override') {
      expect(res.category).toBe('health');
      expect(res.score).toBeGreaterThan(0.9);
    }
  });

  it('suppresses suggestions when the user removed or dismissed a very similar phrase', () => {
    const res = resolvePersonalCategoryMatch([1, 0, 0], [
      {
        vector: Float32Array.from([0.92, 0.39, 0]),
        category: 'errands',
        action: 'dismissed',
        updatedAt: 100
      }
    ]);
    expect(res.kind).toBe('suppress');
  });

  it('ignores weak similarity matches so unrelated reminders fall back to V2', () => {
    const res = resolvePersonalCategoryMatch([1, 0, 0], [
      {
        vector: Float32Array.from([0.5, 0.86, 0]),
        category: 'finance',
        action: 'corrected',
        updatedAt: 100
      }
    ]);
    expect(res).toEqual({ kind: 'none' });
  });

  it('prefers corrected over applied and dismissed within a close score band', () => {
    const res = resolvePersonalCategoryMatch([1, 0, 0], [
      {
        vector: Float32Array.from([0.96, 0.28, 0]),
        category: 'errands',
        action: 'applied',
        updatedAt: 500
      },
      {
        vector: Float32Array.from([0.95, 0.31, 0]),
        category: 'health',
        action: 'corrected',
        updatedAt: 400
      }
    ]);
    expect(res.kind).toBe('override');
    if (res.kind === 'override') expect(res.category).toBe('health');
  });

  it('isolates memory keys strictly by account scope and stores no plaintext titles', () => {
    const hash = hashEmbeddingText('Pick up eczema cream at Walgreens');
    const guestKey = buildPersonalMemoryKey('guest', hash);
    const userAKey = buildPersonalMemoryKey('user-a', hash);
    const userBKey = buildPersonalMemoryKey('user-b', hash);
    expect(new Set([guestKey, userAKey, userBKey]).size).toBe(3);
    expect(userAKey).not.toContain('eczema');
    expect(userAKey).not.toContain('Walgreens');
  });
});
