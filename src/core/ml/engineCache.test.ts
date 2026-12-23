// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ENGINE_CACHE, replaceOldEngine, wasmUrl } from './engineCache';
import { setBgeOptIn } from './optIn';

const OLD = 'local-inference-v1';
const MODEL = 'smart-schedule-bge-v1';
let store: Map<string, Set<string>>;
const add = vi.fn();

beforeEach(() => {
  store = new Map([[OLD, new Set(['/assets/old.wasm'])], [MODEL, new Set(['model'])]]);
  add.mockReset();
  vi.stubGlobal('caches', {
    has: async (name: string) => store.has(name),
    delete: async (name: string) => store.delete(name),
    open: async (name: string) => {
      const files = store.get(name) ?? new Set<string>();
      store.set(name, files);
      return {
        match: async (url: string) => files.has(url) ? {} : undefined,
        add: async (url: string) => { await add(url); files.add(url); }
      };
    }
  });
});
afterEach(() => {
  setBgeOptIn(false);
  vi.unstubAllGlobals();
});

it('swaps the engine once for people using the feature and never touches the model', async () => {
  setBgeOptIn(true);
  const refreshed = vi.fn();
  window.addEventListener('playground:local-ml', refreshed);
  await replaceOldEngine();
  await replaceOldEngine();
  window.removeEventListener('playground:local-ml', refreshed);
  expect(add).toHaveBeenCalledExactlyOnceWith(wasmUrl);
  expect(refreshed).toHaveBeenCalledOnce();
  expect(store.has(OLD)).toBe(false);
  expect(store.get(ENGINE_CACHE)).toEqual(new Set([wasmUrl]));
  expect(store.get(MODEL)).toEqual(new Set(['model']));
});

it('only deletes, without downloading, when the feature is off', async () => {
  await replaceOldEngine();
  expect(add).not.toHaveBeenCalled();
  expect([...store.keys()]).toEqual([MODEL]);
});

it('keeps the old engine when the download fails, then finishes on a later visit', async () => {
  setBgeOptIn(true);
  add.mockRejectedValueOnce(new Error('offline'));
  await replaceOldEngine();
  expect(store.has(OLD)).toBe(true);
  await replaceOldEngine();
  expect(store.has(OLD)).toBe(false);
  expect(store.get(ENGINE_CACHE)?.has(wasmUrl)).toBe(true);
});

it('does nothing for new visitors or where storage is unavailable', async () => {
  setBgeOptIn(true);
  store.delete(OLD);
  await replaceOldEngine();
  expect(add).not.toHaveBeenCalled();
  vi.stubGlobal('caches', { has: async () => { throw new Error('blocked'); } });
  await expect(replaceOldEngine()).resolves.toBeUndefined();
  vi.stubGlobal('caches', undefined);
  await expect(replaceOldEngine()).resolves.toBeUndefined();
});

it('uses the same cache name as the service worker', () => {
  expect(readFileSync('vite.config.ts', 'utf8')).toContain(`cacheName: '${ENGINE_CACHE}'`);
});
