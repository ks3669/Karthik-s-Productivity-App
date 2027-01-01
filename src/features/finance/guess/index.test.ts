// @vitest-environment jsdom
import { readFileSync, readdirSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../../../core/storage/scope';
import type { FromWorker, ToWorker } from './guessWorker';
import { makeGuesser, type Guesser } from './guesser';
import shipped from './shipped.json';

vi.mock('./guessWorker?worker&url', () => ({ default: '/assets/guessWorker.js' }));
// The pauses between two tries are tested with the app's own `askAgain`. Here nobody waits for them.
vi.mock('../../../core/utils/askAgain', () => ({
  askAgain: async <T>(load: () => Promise<T>): Promise<T> => {
    for (let left = 3; ; left -= 1) {
      try { return await load(); } catch (error) { if (!left || !navigator.onLine) throw error; }
    }
  }
}));

const PATHS = [shipped.reader, shipped.names, shipped.companies].map(({ path }) => path);
const onDisk = (path: string) => new Uint8Array(readFileSync(`public${path}`));
const LINE = { description: 'NETFLIX LOS GATOS CA', amount: -1599 };
const BANK = { description: 'MONTHLY SERVICE FEE', amount: -1200 };

/** Stands for the worker: the same work, but in the test. */
class FakeWorker {
  static all: FakeWorker[] = [];
  static lost = 0;
  static silent = false;
  onmessage: ((event: { data: FromWorker }) => void) | null = null;
  onerror: (() => void) | null = null;
  ended = false;
  heard: ToWorker[] = [];
  private guesser: Guesser | null = null;
  constructor() {
    FakeWorker.all.push(this);
    const isLost = FakeWorker.lost > 0 && FakeWorker.lost-- > 0;
    setTimeout(() => (isLost ? this.onerror?.() : this.say({ is: 'here' })), 0);
  }
  private say(data: FromWorker) { if (!this.ended) this.onmessage?.({ data }); }
  postMessage(message: ToWorker) {
    this.heard.push(message);
    setTimeout(() => {
      if ('files' in message) {
        this.guesser = makeGuesser(message.files, message.bar);
        this.say({ is: 'ready' });
      } else if (!FakeWorker.silent) {
        this.say({ is: 'some', id: message.id, done: 1 });
        this.say({ is: 'done', id: message.id, guesses: this.guesser!(message.lines) });
      }
    }, 0);
  }
  terminate() { this.ended = true; }
}

/** Stands for the Cache Storage of the browser. */
function fakeCaches() {
  const kept = new Map<string, Uint8Array<ArrayBuffer>>();
  return {
    kept,
    open: async () => ({
      match: async (path: string) => (kept.has(path) ? new Response(kept.get(path)) : undefined),
      put: async (path: string, answer: Response) => { kept.set(path, new Uint8Array(await answer.arrayBuffer())); },
      keys: async () => [...kept.keys()].map((path) => ({ url: `http://localhost${path}` })),
      delete: async (url: string) => kept.delete(new URL(url).pathname)
    })
  };
}

let guess: typeof import('./index');
let saved: ReturnType<typeof fakeCaches>;
const fetched = vi.fn<(path: string, init?: RequestInit) => Promise<Response>>();

beforeEach(async () => {
  FakeWorker.all = [];
  FakeWorker.lost = 0;
  FakeWorker.silent = false;
  saved = fakeCaches();
  fetched.mockReset().mockImplementation(async (path) => new Response(onDisk(path)));
  vi.stubGlobal('Worker', FakeWorker);
  vi.stubGlobal('caches', saved);
  vi.stubGlobal('fetch', fetched);
  vi.resetModules();
  guess = await import('./index');
});
afterEach(() => {
  guess.forgetGuesser();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the first import', () => {
  it('brings the three files once and gives every line its answer in order', async () => {
    const done: number[] = [];
    const states = new Set<string>();
    guess.onGuesserState(() => states.add(guess.guesserState().is));
    expect(fetched).not.toHaveBeenCalled();
    const guesses = await guess.guessLines([BANK, LINE, { description: 'CHECK 1042', amount: -900 }], (some) => done.push(some));
    expect(guesses).toEqual([
      { category: 'Fees & Interest', categoryBy: 'rule' },
      { company: 'Netflix', companyBy: 'model', category: 'Subscriptions', categoryBy: 'model' },
      {}
    ]);
    expect(done).toEqual([2, 3, 3]);
    expect([...states]).toEqual(['loading', 'ready']);
    expect(fetched.mock.calls.map(([path]) => path).sort()).toEqual([...PATHS].sort());
    await guess.guessLines([LINE]);
    expect(fetched).toHaveBeenCalledTimes(3);
    expect(FakeWorker.all.length).toBe(1);
  });

  it('downloads nothing for an empty file or when the bank wrote every line itself', async () => {
    expect(await guess.guessLines([])).toEqual([]);
    expect(await guess.guessLines([BANK])).toEqual([{ category: 'Fees & Interest', categoryBy: 'rule' }]);
    expect(fetched).not.toHaveBeenCalled();
    expect(FakeWorker.all).toEqual([]);
  });

  it('asks no model about an office for immigration, so its line has an answer without them too', async () => {
    const immigration = { company: 'USCIS', companyBy: 'rule', category: 'Immigration', categoryBy: 'rule' };
    expect(await guess.guessLines([{ description: 'USCIS ELIS 800-375-5283 DC', amount: -41000 }])).toEqual([immigration]);
    expect(fetched).not.toHaveBeenCalled();
    fetched.mockImplementation(async () => new Response('gone', { status: 404 }));
    expect(await guess.guessLines([LINE, { description: 'USCIS DALLAS LOCKBOX', amount: -41000 }])).toEqual([{}, immigration]);
  });

  it('takes the files from this device the next time, and removes old ones', async () => {
    PATHS.forEach((path) => saved.kept.set(path, onDisk(path)));
    saved.kept.set('/finance/reader-0.bin', new Uint8Array(3));
    expect((await guess.guessLines([LINE]))[0]?.company).toBe('Netflix');
    expect(fetched).not.toHaveBeenCalled();
    expect([...saved.kept.keys()].sort()).toEqual([...PATHS].sort());
  });

  it('works where the browser keeps nothing', async () => {
    vi.stubGlobal('caches', { open: () => Promise.reject(new DOMException('no', 'SecurityError')) });
    expect((await guess.guessLines([LINE]))[0]?.company).toBe('Netflix');
  });

  it('works in an older Safari that cannot end a download by the clock', async () => {
    vi.stubGlobal('AbortSignal', {});
    expect((await guess.guessLines([LINE]))[0]?.company).toBe('Netflix');
  });

  it('gives two imports at once their own answers, from one download', async () => {
    const [a, b] = await Promise.all([guess.guessLines([LINE]), guess.guessLines([{ description: 'STARBUCKS STORE 01234', amount: -500 }])]);
    expect([a[0]?.company, b[0]?.company]).toEqual(['Netflix', 'Starbucks']);
    expect(fetched).toHaveBeenCalledTimes(3);
  });
});

describe('weak wifi', () => {
  it('asks again for a file that got lost, came broken or was a page of an error', async () => {
    fetched.mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response(new Uint8Array(shipped.names.bytes)))
      .mockResolvedValueOnce(new Response('<!doctype html>'));
    expect((await guess.guessLines([LINE]))[0]?.company).toBe('Netflix');
    expect(fetched).toHaveBeenCalledTimes(6);
    // A second try goes past what the browser may have kept.
    expect(fetched.mock.calls.slice(3).map(([, init]) => init?.cache)).toEqual(['reload', 'reload', 'reload']);
    expect(saved.kept.size).toBe(3);
  });

  it('asks again for the worker', async () => {
    FakeWorker.lost = 2;
    expect((await guess.guessLines([LINE]))[0]?.company).toBe('Netflix');
    expect(FakeWorker.all.map(({ ended }) => ended)).toEqual([true, true, false]);
  });

  it('gives empty answers when the files do not come, says so, and tries again the next time', async () => {
    fetched.mockImplementation(async () => new Response('gone', { status: 404 }));
    expect(await guess.guessLines([LINE, BANK])).toEqual([{}, { category: 'Fees & Interest', categoryBy: 'rule' }]);
    expect(guess.guesserState()).toEqual({ is: 'failed', offline: false });
    fetched.mockImplementation(async (path) => new Response(onDisk(path)));
    expect((await guess.guessLines([LINE]))[0]?.company).toBe('Netflix');
    expect(guess.guesserState()).toEqual({ is: 'ready' });
  });

  it('says when there is no network at all', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    fetched.mockRejectedValue(new TypeError('Failed to fetch'));
    expect(await guess.guessLines([LINE])).toEqual([{}]);
    expect(guess.guesserState()).toEqual({ is: 'failed', offline: true });
    expect(fetched).toHaveBeenCalledTimes(3);
  });

  it('does not wait for ever for a worker that breaks', async () => {
    FakeWorker.silent = true;
    const answer = guess.guessLines([LINE]);
    await vi.waitFor(() => expect(FakeWorker.all[0]?.heard.length).toBe(2));
    FakeWorker.all[0]!.onerror?.();
    expect(await answer).toEqual([{}]);
    expect(guess.guesserState().is).toBe('failed');
  });
});

describe('letting go', () => {
  it('ends the worker when Finance is left, and whoever still waits gets empty answers', async () => {
    FakeWorker.silent = true;
    const answer = guess.guessLines([LINE]);
    await vi.waitFor(() => expect(FakeWorker.all[0]?.heard.length).toBe(2));
    guess.forgetGuesser();
    expect(await answer).toEqual([{}]);
    expect(FakeWorker.all[0]!.ended).toBe(true);
    expect(guess.guesserState()).toEqual({ is: 'resting' });
  });

  it('starts no worker with files that come after it was let go of', async () => {
    const answer = guess.guessLines([LINE]);
    guess.forgetGuesser();
    expect(await answer).toEqual([{}]);
    expect(FakeWorker.all.every(({ ended }) => ended)).toBe(true);
    expect(guess.guesserState()).toEqual({ is: 'resting' });
  });

  it('forgets everything when another account comes', async () => {
    const { setActiveUserScopeId: change } = await import('../../../core/storage/scope');
    await guess.guessLines([LINE]);
    change('somebody-else');
    expect(FakeWorker.all[0]!.ended).toBe(true);
    change(null);
    setActiveUserScopeId(null);
  });

  it('gives the memory back after two quiet minutes', async () => {
    await guess.guessLines([LINE]);
    vi.useFakeTimers();
    const again = guess.guessLines([LINE]);
    await vi.advanceTimersByTimeAsync(10);
    await again;
    await vi.advanceTimersByTimeAsync(119_000);
    expect(FakeWorker.all[0]!.ended).toBe(false);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(FakeWorker.all[0]!.ended).toBe(true);
    expect(guess.guesserState()).toEqual({ is: 'resting' });
  });
});

describe('nothing of a line leaves the device', () => {
  it('asks only for the three files, and sends nothing with it', async () => {
    await guess.guessLines([LINE, { description: 'SECRET PLACE 0099', amount: -4200 }]);
    for (const [path, init] of fetched.mock.calls) {
      expect(PATHS).toContain(path);
      expect(new URL(path, location.origin).origin).toBe(location.origin);
      expect(init?.method ?? 'GET').toBe('GET');
      expect(init?.body).toBeUndefined();
    }
  });

  it('gives the worker only the words and the amount', async () => {
    await guess.guessLines([{ ...LINE, memo: 'private', balance: 100 } as typeof LINE]);
    expect(FakeWorker.all[0]!.heard[1]).toEqual({ id: expect.any(Number), lines: [LINE] });
  });

  it('has no other way to a network in its code', () => {
    const here = 'src/features/finance/guess';
    const code = readdirSync(here).filter((name) => /\.tsx?$/.test(name) && !name.includes('.test.'));
    expect(code.length).toBeGreaterThan(7);
    for (const name of code) {
      const text = readFileSync(`${here}/${name}`, 'utf8');
      expect(text, name).not.toMatch(/https?:|\bwss?:|["'`]\/\/|XMLHttpRequest|WebSocket|EventSource|WebTransport|sendBeacon|importScripts|console\./);
      // The one way out is the path of a file that `shipped.json` names.
      const calls = [...text.matchAll(/\bfetch\s*\(\s*([^,)]*)/g)].map(([, address]) => address);
      expect(calls, name).toEqual(name === 'files.ts' ? ['part.path'] : []);
    }
    for (const path of PATHS) expect(path).toMatch(/^\/finance\/[a-z]+-\d+\.(bin|txt)$/);
  });
});
