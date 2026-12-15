/**
 * Shared server-side data structures:
 * - BoundedTtlCache: O(1) Map-backed LRU cache with per-entry TTL expiration
 *   (evicts only the least-recently-used entry when full instead of wiping the whole cache).
 * - SlidingWindowLimiter: Bounded per-key rate limiter.
 * - normalizeSupabaseUrl: Canonical Supabase base URL normalizer.
 */

export function normalizeSupabaseUrl(raw) {
  if (!raw) return '';
  return String(raw)
    .trim()
    .replace(/\/+(?:rest|auth|storage)\/v1\/*$/i, '')
    .replace(/\/+$/, '');
}

export class BoundedTtlCache {
  /**
   * @param {{ maxEntries?: number, ttlMs?: number }} [options]
   */
  constructor({ maxEntries = 500, ttlMs = 6 * 60 * 60 * 1000 } = {}) {
    this.maxEntries = Math.max(1, maxEntries);
    this.ttlMs = Math.max(1, ttlMs);
    this._store = new Map();
  }

  get size() {
    return this._store.size;
  }

  get(key, now = Date.now()) {
    const entry = this._store.get(key);
    if (!entry) return undefined;
    if (entry.expiresAt <= now) {
      this._store.delete(key);
      return undefined;
    }
    // Touch entry for true LRU order without extra allocations.
    this._store.delete(key);
    this._store.set(key, entry);
    return entry.value;
  }

  set(key, value, ttlMsOverride, now = Date.now()) {
    if (this._store.has(key)) {
      this._store.delete(key);
    } else if (this._store.size >= this.maxEntries) {
      const oldestKey = this._store.keys().next().value;
      if (oldestKey !== undefined) {
        this._store.delete(oldestKey);
      }
    }
    const ttl = ttlMsOverride ?? this.ttlMs;
    this._store.set(key, { value, expiresAt: now + ttl });
  }

  clear() {
    this._store.clear();
  }
}

export class SlidingWindowLimiter {
  /**
   * @param {{ maxBuckets?: number }} [options]
   */
  constructor({ maxBuckets = 1500 } = {}) {
    this.maxBuckets = Math.max(10, maxBuckets);
    this._buckets = new Map();
  }

  allow(namespace, bucketKey, maxCalls = 15, windowMs = 15 * 60 * 1000, now = Date.now()) {
    const fullKey = `${namespace}:${bucketKey}`;
    const existing = this._buckets.get(fullKey);
    if (!existing || existing.resetAt <= now) {
      if (this._buckets.size >= this.maxBuckets && !this._buckets.has(fullKey)) {
        const oldestKey = this._buckets.keys().next().value;
        if (oldestKey !== undefined) {
          this._buckets.delete(oldestKey);
        }
      }
      this._buckets.set(fullKey, { count: 1, resetAt: now + windowMs });
      return true;
    }
    if (existing.count >= maxCalls) {
      return false;
    }
    existing.count += 1;
    return true;
  }
}
