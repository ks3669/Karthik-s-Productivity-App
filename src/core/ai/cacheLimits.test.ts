import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error ESM server utility without .d.ts
import { BoundedTtlCache, SlidingWindowLimiter } from '../../../local-notifier/ttlCache.mjs';

describe('BoundedTtlCache, SlidingWindowLimiter', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('evicts least-recently-used key (not whole cache) when full and expires TTL', () => {
    const cache = new BoundedTtlCache({ maxEntries: 2, ttlMs: 1000 });
    cache.set('a', 1, 1000, 100);
    cache.set('b', 2, 1000, 100);

    // Touch 'a' so 'b' becomes least-recently-used.
    expect(cache.get('a', 200)).toBe(1);

    cache.set('c', 3, 1000, 200);
    expect(cache.size).toBe(2);
    expect(cache.get('b', 200)).toBeUndefined();
    expect(cache.get('a', 200)).toBe(1);
    expect(cache.get('c', 200)).toBe(3);

    // Expired entry is pruned cleanly.
    expect(cache.get('a', 1200)).toBeUndefined();
  });

  it('enforces sliding window rate limits and resets after window passes', () => {
    const limiter = new SlidingWindowLimiter({ maxBuckets: 5 });
    expect(limiter.allow('ai', 'u1', 2, 500, 100)).toBe(true);
    expect(limiter.allow('ai', 'u1', 2, 500, 200)).toBe(true);
    expect(limiter.allow('ai', 'u1', 2, 500, 300)).toBe(false);
    // Different namespace stays isolated.
    expect(limiter.allow('other', 'u1', 2, 500, 300)).toBe(true);
    // Window expires cleanly.
    expect(limiter.allow('ai', 'u1', 2, 500, 650)).toBe(true);
  });
});
