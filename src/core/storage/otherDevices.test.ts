// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { followOtherDevices } from './otherDevices';
import { E2EE_KEYRING_KEY, STORAGE_KEYS as K } from './keys';
import { ServerRows, Signals } from './pretendServer';

/** When this page listens, when it asks the server, and when it leaves the server alone. All times are pretended. */
const app = vi.hoisted(() => ({
  active: 'ann' as string | null, token: 'made-up' as string | null, known: new Map<string, string>(),
  sync: vi.fn(async () => true), settled: vi.fn(async () => {})
}));
vi.mock('./localStore', () => ({ syncUserWorkspaceNow: app.sync, uploadsSettled: app.settled }));
vi.mock('./scope', async (real) => ({ ...await real<object>(), getActiveUserScopeId: () => app.active }));
vi.mock('./serverCopy', () => ({ isNewVersion: (key: string, version: string) => !(app.known.get(key)! >= version) }));
vi.mock('./cloudSyncAdapter', async (real) => ({ ...await real<object>(), getCloudSyncConfig: () => ({ supabaseUrl: 'https://mock.supabase.co', supabaseAnonKey: 'mock' }) }));
vi.mock('../auth/supabaseAuthAdapter', () => ({ getValidSupabaseAccessToken: async () => app.token }));

let rows: ServerRows;
let signals: Signals;
let sockets: PretendSocket[];
let isServerUp: boolean;
let visibility: DocumentVisibilityState;
const leaving: (() => void)[] = [];

/** The browser's side of a connection, as far as the library uses it. */
class PretendSocket {
  readyState = 0;
  onopen?: () => void;
  onclose?: (event: object) => void;
  onerror?: (event: object) => void;
  onmessage?: (event: { data: string }) => void;
  private readonly line = signals.open((data) => this.onmessage?.({ data }));
  constructor(readonly url: string) {
    sockets.push(this);
    setTimeout(() => {
      if (!isServerUp) return this.end();
      this.readyState = 1;
      this.onopen?.();
    }, 10);
  }
  send(text: string) { this.line.hear(text); }
  close() { this.end(); }
  end() {
    if (this.readyState === 3) return;
    this.readyState = 3;
    this.line.leave();
    this.onclose?.({ code: 1006 });
  }
}

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);
const MINUTE = 60_000;
const show = (state: DocumentVisibilityState) => {
  visibility = state;
  document.dispatchEvent(new Event('visibilitychange'));
};
/** Another device saves something, and this page does not know it yet. */
const save = (key: string = K.NOTES, value: unknown = 'text') => void rows.set(key, value);
const follow = async (uid = 'ann') => {
  leaving.push(followOtherDevices(uid));
  await wait(2000);
  app.sync.mockClear();
};
const isOpen = () => sockets.filter(({ readyState }) => readyState === 1).length;

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  Object.assign(app, { active: 'ann', token: 'made-up' });
  app.known.clear();
  // A download brings everything that is on the server.
  app.sync.mockReset().mockImplementation(async () => {
    for (const key of rows.keys()) app.known.set(key, rows.versionOf(key)!);
    return true;
  });
  app.settled.mockReset().mockResolvedValue(undefined);
  [rows, signals, sockets, isServerUp, visibility] = [new ServerRows(), new Signals(), [], true, 'visible'];
  signals.follow('ann', rows);
  vi.stubGlobal('WebSocket', PretendSocket);
});
afterEach(() => {
  leaving.splice(0).forEach((leave) => leave());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('when another device saves', () => {
  it('asks the server at once, and only once', async () => {
    await follow();
    save();
    await wait(150);
    expect(app.sync).toHaveBeenCalledExactlyOnceWith('ann');
    await wait(10 * MINUTE);
    expect(app.sync).toHaveBeenCalledOnce();
  });

  it('asks once for a list and its bin', async () => {
    await follow();
    save(K.NOTES);
    await wait(50);
    save(K.NOTES_TRASH);
    await wait(5000);
    expect(app.sync).toHaveBeenCalledOnce();
  });

  it('hears of a new vault', async () => {
    await follow();
    save(E2EE_KEYRING_KEY);
    await wait(150);
    expect(app.sync).toHaveBeenCalledOnce();
  });

  it('downloads after it began to listen, for what was saved until then', async () => {
    leaving.push(followOtherDevices('ann'));
    expect(app.sync).not.toHaveBeenCalled();
    await wait(200);
    expect(signals.listening('ann')).toBe(1);
    expect(app.sync).toHaveBeenCalledOnce();
  });

  it('does not download what this browser saved itself', async () => {
    await follow();
    // The signal is quicker than the answer to the save.
    let answered = () => {};
    app.settled.mockReturnValue(new Promise((resolve) => {
      answered = () => {
        app.known.set(K.NOTES, rows.versionOf(K.NOTES)!);
        resolve();
      };
    }));
    save();
    await wait(400);
    answered();
    await wait(MINUTE);
    expect(app.sync).not.toHaveBeenCalled();
  });

  it('asks again when the download was too early, but not forever', async () => {
    await follow();
    app.sync.mockResolvedValue(false);
    save();
    await wait(MINUTE);
    expect(app.sync).toHaveBeenCalledTimes(3);
    // A failure does not stop it from hearing the next one.
    app.sync.mockRejectedValue(new Error('offline'));
    save();
    await wait(MINUTE);
    expect(app.sync).toHaveBeenCalledTimes(6);
  });

  it('downloads a long list less often while somebody writes in it', async () => {
    await follow();
    const downloadsIn = async (size: number) => {
      app.sync.mockClear();
      for (let i = 0; i < 60; i += 1) {
        save(K.NOTES, 'x'.repeat(size));
        await wait(1000);
      }
      const count = app.sync.mock.calls.length;
      await wait(2 * MINUTE);
      expect(app.known.get(K.NOTES)).toBe(rows.versionOf(K.NOTES));
      return count;
    };
    expect(await downloadsIn(100)).toBeGreaterThan(50);
    // At most 10 kB a second, but the first one always comes at once.
    expect(await downloadsIn(200_000)).toBeLessThanOrEqual(4);
    expect(await downloadsIn(5_000_000)).toBeLessThanOrEqual(2);
  });

  it.each([
    null, {}, { key: 5, version: '9' }, { key: K.NOTES }, { key: K.NOTES, version: 9 }, { key: 'other_key', version: '9' }, { key: '__proto__', version: '9' }
  ])('leaves %j alone', async (payload) => {
    await follow();
    signals.tell('ann', payload);
    await wait(MINUTE);
    expect(app.sync).not.toHaveBeenCalled();
  });

  it('understands a signal without a size, or with a wrong one', async () => {
    await follow();
    for (const size of [undefined, 'big', -5, Infinity, {}]) {
      app.sync.mockClear();
      signals.tell('ann', { key: K.NOTES, version: `9${app.known.get(K.NOTES) ?? ''}`, size });
      await wait(2 * MINUTE);
      expect(app.sync).toHaveBeenCalled();
    }
  });
});

describe('who listens to what', () => {
  it('shows its session, and asks only for the channel of its own account', async () => {
    await follow();
    expect(signals.joins).toEqual(['realtime:account:ann']);
    expect(sockets[0].url).toMatch(/^wss:\/\/mock\.supabase\.co\/realtime\/v1\/websocket\?/);
    // The address can end up in a log.
    expect(sockets[0].url).not.toContain('made-up');
  });

  it('stops when somebody signs out', async () => {
    const leave = followOtherDevices('ann');
    await wait(2000);
    app.sync.mockClear();
    save();
    leave();
    await wait(10 * MINUTE);
    show('hidden');
    show('visible');
    window.dispatchEvent(new Event('online'));
    await wait(MINUTE);
    expect(app.sync).not.toHaveBeenCalled();
    expect([isOpen(), sockets.length]).toEqual([0, 1]);
  });

  it('downloads nothing when somebody signs out while it waits for its own save', async () => {
    const leave = followOtherDevices('ann');
    await wait(2000);
    app.sync.mockClear();
    let saved = () => {};
    app.settled.mockReturnValue(new Promise((resolve) => { saved = resolve; }));
    save();
    await wait(200);
    leave();
    saved();
    await wait(MINUTE);
    expect(app.sync).not.toHaveBeenCalled();
  });

  it('does not try again when somebody signs out during a download', async () => {
    const leave = followOtherDevices('ann');
    await wait(2000);
    app.sync.mockClear();
    let answer = () => {};
    app.sync.mockReturnValue(new Promise((resolve) => { answer = () => resolve(false); }));
    save();
    await wait(200);
    leave();
    answer();
    await wait(MINUTE);
    expect(app.sync).toHaveBeenCalledOnce();
  });

  it('never opens a connection when somebody signs out before it began', async () => {
    followOtherDevices('ann')();
    await wait(MINUTE);
    expect(sockets).toHaveLength(0);
  });

  it('downloads nothing for a person who is not there any more', async () => {
    await follow();
    app.active = 'ben';
    save();
    await wait(MINUTE);
    expect(app.sync).not.toHaveBeenCalled();
    // And it does not ask itself the same thing all the time.
    expect(app.settled.mock.calls.length).toBeLessThan(4);
  });
});

describe('when the connection does not work', () => {
  const tries = async (ms: number) => {
    const before = sockets.length;
    await wait(ms);
    return sockets.length - before;
  };

  it('waits longer and longer after a refusal, up to ten minutes', async () => {
    leaving.push(followOtherDevices('eve'));
    app.active = 'eve';
    // After 5, 10, 20, 40, 80, 160, 320 and then always 600 seconds.
    expect(await tries(4 * MINUTE)).toBe(6);
    expect(await tries(60 * MINUTE)).toBeLessThanOrEqual(8);
    expect(app.sync).not.toHaveBeenCalled();
    expect(isOpen()).toBe(0);
  });

  it('does the same when nobody answers', async () => {
    isServerUp = false;
    leaving.push(followOtherDevices('ann'));
    expect(await tries(4 * MINUTE)).toBe(6);
    // It does not wait for its next turn when the network is back.
    isServerUp = true;
    window.dispatchEvent(new Event('online'));
    await wait(200);
    expect(signals.listening('ann')).toBe(1);
  });

  it('is refused without a session, and listens once there is one', async () => {
    app.token = null;
    leaving.push(followOtherDevices('ann'));
    await wait(1000);
    expect(signals.listening('ann')).toBe(0);
    app.token = 'made-up';
    await wait(6000);
    expect(signals.listening('ann')).toBe(1);
  });

  it('listens again after it was lost, and downloads what it missed', async () => {
    await follow();
    await wait(5 * MINUTE);
    sockets[0].end();
    save();
    await wait(1000);
    expect(app.sync).not.toHaveBeenCalled();
    await wait(6000);
    expect(signals.listening('ann')).toBe(1);
    expect(app.sync).toHaveBeenCalledOnce();
    // It worked for a long time before, so the next loss starts from the shortest wait again.
    await wait(5 * MINUTE);
    sockets[1].end();
    await wait(6000);
    expect(signals.listening('ann')).toBe(1);
  });

  it('goes on when the browser does not let it connect', async () => {
    vi.stubGlobal('WebSocket', class { constructor() { throw new Error('refused'); } });
    leaving.push(followOtherDevices('ann'));
    await wait(MINUTE);
    vi.stubGlobal('WebSocket', PretendSocket);
    await wait(10 * MINUTE);
    expect(signals.listening('ann')).toBe(1);
  });
});

describe('a page that nobody sees', () => {
  it('gives its connection back after a minute, and listens again when it is seen', async () => {
    await follow();
    show('hidden');
    await wait(MINUTE - 1000);
    expect(isOpen()).toBe(1);
    await wait(2000);
    expect(isOpen()).toBe(0);
    save();
    window.dispatchEvent(new Event('online'));
    await wait(60 * MINUTE);
    expect([sockets.length, app.sync.mock.calls.length]).toEqual([1, 0]);
    show('visible');
    await wait(200);
    expect([isOpen(), signals.listening('ann'), app.sync.mock.calls.length]).toEqual([1, 1, 1]);
  });

  it('keeps it when somebody only looks at something else for a moment', async () => {
    await follow();
    for (let i = 0; i < 10; i += 1) {
      show('hidden');
      await wait(30_000);
      show('visible');
      await wait(1000);
    }
    expect([sockets.length, isOpen()]).toEqual([1, 1]);
  });

  it('opens none when it starts hidden', async () => {
    visibility = 'hidden';
    leaving.push(followOtherDevices('ann'));
    await wait(5 * MINUTE);
    expect(sockets).toHaveLength(0);
    show('visible');
    await wait(200);
    expect(signals.listening('ann')).toBe(1);
  });
});
