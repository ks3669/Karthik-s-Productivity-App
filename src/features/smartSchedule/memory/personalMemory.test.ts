import { describe, expect, it } from 'vitest';
import {
  buildPersonalMemoryKey,
  FEEDBACK_ACTION_WEIGHTS,
  resolvePersonalCategoryMatch
} from './personalMemory';
import { hashEmbeddingText } from '../../../core/search/similarity';

const NOW = 1_800_000_000_000;

describe('Hybrid Personal Category Memory (Top-5 weighted voting)', () => {
  it('overrides V2 with a matching user-applied or corrected category', () => {
    const res = resolvePersonalCategoryMatch(
      [1, 0, 0],
      [
        {
          vector: Float32Array.from([0.95, 0.31, 0]),
          category: 'health',
          action: 'corrected',
          updatedAt: NOW
        }
      ],
      { candidateCategory: 'errands', nowMs: NOW }
    );
    expect(res.kind).toBe('override');
    if (res.kind === 'override') {
      expect(res.category).toBe('health');
      expect(res.score).toBeGreaterThan(0.9);
    }
  });

  it('resists 1 accidental typo when consistent corrections outweigh it', () => {
    const res = resolvePersonalCategoryMatch(
      [1, 0, 0],
      [
        { vector: Float32Array.from([0.96, 0.28, 0]), category: 'errands', action: 'applied', updatedAt: NOW },
        { vector: Float32Array.from([0.95, 0.31, 0]), category: 'health', action: 'corrected', updatedAt: NOW },
        { vector: Float32Array.from([0.94, 0.34, 0]), category: 'health', action: 'applied', updatedAt: NOW }
      ],
      { candidateCategory: 'errands', nowMs: NOW }
    );
    expect(res.kind).toBe('override');
    if (res.kind === 'override') expect(res.category).toBe('health');
  });

  it('treats ignored softly: 1 or 2 ignores keep V2 alive, 3 ignores gently suppress it', () => {
    expect(Math.abs(FEEDBACK_ACTION_WEIGHTS.ignored)).toBeLessThan(
      Math.abs(FEEDBACK_ACTION_WEIGHTS.dismissed)
    );
    expect(Math.abs(FEEDBACK_ACTION_WEIGHTS.ignored)).toBeLessThan(
      Math.abs(FEEDBACK_ACTION_WEIGHTS.removed)
    );

    const makeIgnore = () => ({
      vector: Float32Array.from([0.95, 0.31, 0]),
      category: 'errands' as const,
      action: 'ignored' as const,
      updatedAt: NOW
    });

    // 1 ignore (-0.33) -> still lets V2 speak
    expect(
      resolvePersonalCategoryMatch([1, 0, 0], [makeIgnore()], {
        candidateCategory: 'errands',
        nowMs: NOW
      })
    ).toEqual({ kind: 'none' });

    // 2 ignores (-0.66) -> still lets V2 speak
    expect(
      resolvePersonalCategoryMatch([1, 0, 0], [makeIgnore(), makeIgnore()], {
        candidateCategory: 'errands',
        nowMs: NOW
      })
    ).toEqual({ kind: 'none' });

    // 3 ignores (-1.00 <= -0.75) -> politely suppresses errands
    const res3 = resolvePersonalCategoryMatch([1, 0, 0], [makeIgnore(), makeIgnore(), makeIgnore()], {
      candidateCategory: 'errands',
      nowMs: NOW
    });
    expect(res3.kind).toBe('suppress');
  });

  it('suppresses only the rejected category and not a different candidate category', () => {
    const memories = [
      {
        vector: Float32Array.from([0.96, 0.28, 0]),
        category: 'errands' as const,
        action: 'removed' as const,
        updatedAt: NOW
      }
    ];
    expect(
      resolvePersonalCategoryMatch([1, 0, 0], memories, { candidateCategory: 'errands', nowMs: NOW }).kind
    ).toBe('suppress');
    expect(
      resolvePersonalCategoryMatch([1, 0, 0], memories, { candidateCategory: 'health', nowMs: NOW }).kind
    ).toBe('none');
  });

  it('gives fresh choices higher weight than very old stale choices', () => {
    const oldMs = NOW - 365 * 24 * 60 * 60 * 1000;
    const res = resolvePersonalCategoryMatch(
      [1, 0, 0],
      [
        { vector: Float32Array.from([0.96, 0.28, 0]), category: 'errands', action: 'applied', updatedAt: oldMs },
        { vector: Float32Array.from([0.96, 0.28, 0]), category: 'health', action: 'applied', updatedAt: NOW }
      ],
      { candidateCategory: 'errands', nowMs: NOW }
    );
    expect(res.kind).toBe('override');
    if (res.kind === 'override') expect(res.category).toBe('health');
  });

  it('ignores weak similarity matches below retrieval floor', () => {
    const res = resolvePersonalCategoryMatch(
      [1, 0, 0],
      [
        {
          vector: Float32Array.from([0.5, 0.86, 0]),
          category: 'finance',
          action: 'corrected',
          updatedAt: NOW
        }
      ],
      { candidateCategory: 'work', nowMs: NOW }
    );
    expect(res).toEqual({ kind: 'none' });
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
