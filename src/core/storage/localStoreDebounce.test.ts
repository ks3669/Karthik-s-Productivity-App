// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from './keys';
import {
  CLOUD_FAST_DEBOUNCE_MS,
  flushPendingUserSync,
  localStore
} from './localStore';
import { setActiveUserScopeId } from './scope';

const USER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const SESSION_KEY = 'karthik_playground_supabase_session_v1';

function seedSignedInUser() {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_test');
  window.localStorage.setItem(
    SESSION_KEY,
    JSON.stringify({
      access_token: 'tok_debounce',
      refresh_token: 'ref_debounce',
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      user: { id: USER_ID, email: 'test@example.com' }
    })
  );
  setActiveUserScopeId(USER_ID);
}

function makeReminders(completedCount: number) {
  return [1, 2, 3, 4].map((n) => ({
    id: `r${n}`,
    title: `Task ${n}`,
    tag: 'Today',
    completed: n <= completedCount,
    subReminders: []
  }));
}

describe('localStore fast cloud sync debounce', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.localStorage.clear();
    setActiveUserScopeId(null);
  });

  afterEach(async () => {
    // Clear any lingering timer before restoring real timers.
    await vi.runOnlyPendingTimersAsync().catch(() => {});
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    window.localStorage.clear();
    setActiveUserScopeId(null);
  });

  it('batches 4 rapid reminder updates into a single Supabase upsert after CLOUD_FAST_DEBOUNCE_MS', async () => {
    seedSignedInUser();
    const uploadedBodies: Array<Array<{ key: string; value: Array<{ completed: boolean }> }>> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      if (String(input).includes('/rest/v1/playground_kv')) {
        uploadedBodies.push(JSON.parse(String(init?.body ?? '[]')));
        return new Response(null, { status: 201 });
      }
      return new Response('{}', { status: 200 });
    });

    await localStore.set(STORAGE_KEYS.REMINDERS, makeReminders(1));
    await vi.advanceTimersByTimeAsync(100);
    await localStore.set(STORAGE_KEYS.REMINDERS, makeReminders(2));
    await vi.advanceTimersByTimeAsync(100);
    await localStore.set(STORAGE_KEYS.REMINDERS, makeReminders(3));
    await vi.advanceTimersByTimeAsync(100);
    await localStore.set(STORAGE_KEYS.REMINDERS, makeReminders(4));

    // Local write is already up to date before any cloud push fires.
    const storedNow = await localStore.get(STORAGE_KEYS.REMINDERS, []);
    expect(storedNow.filter((r: { completed: boolean }) => r.completed)).toHaveLength(4);
    expect(uploadedBodies).toHaveLength(0);

    // Waiting just short of 500ms after the 4th click still sends nothing.
    await vi.advanceTimersByTimeAsync(CLOUD_FAST_DEBOUNCE_MS - 1);
    expect(uploadedBodies).toHaveLength(0);

    // Completing the debounce window sends exactly 1 upsert with the final state.
    await vi.advanceTimersByTimeAsync(1);
    expect(uploadedBodies).toHaveLength(1);
    expect(uploadedBodies[0]).toHaveLength(1);
    expect(uploadedBodies[0][0].key).toBe(STORAGE_KEYS.REMINDERS);
    expect(uploadedBodies[0][0].value.filter((r) => r.completed)).toHaveLength(4);
  });

  it('resets the debounce timer on subsequent edits', async () => {
    seedSignedInUser();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 201 }));

    await localStore.set(STORAGE_KEYS.REMINDERS, makeReminders(1));
    await vi.advanceTimersByTimeAsync(300);
    expect(fetchSpy).toHaveBeenCalledTimes(0);

    await localStore.set(STORAGE_KEYS.REMINDERS, makeReminders(2));
    await vi.advanceTimersByTimeAsync(300);
    // 600ms since first edit, but only 300ms since second edit -> still waiting.
    expect(fetchSpy).toHaveBeenCalledTimes(0);

    await vi.advanceTimersByTimeAsync(CLOUD_FAST_DEBOUNCE_MS - 300);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('flushes immediately on lifecycle flush and cancels the pending debounced upload', async () => {
    seedSignedInUser();
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 201 }));

    await localStore.set(STORAGE_KEYS.REMINDERS, makeReminders(1));
    expect(fetchSpy).toHaveBeenCalledTimes(0);

    const flushed = await flushPendingUserSync({ keepalive: true });
    expect(flushed).toBe(true);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    // Advancing past the original debounce window must not fire a duplicate write.
    await vi.advanceTimersByTimeAsync(CLOUD_FAST_DEBOUNCE_MS + 100);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });

  it('never pushes to Supabase for guest writes', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_test');
    const fetchSpy = vi.spyOn(globalThis, 'fetch');

    await localStore.set(STORAGE_KEYS.REMINDERS, makeReminders(1));
    await vi.advanceTimersByTimeAsync(CLOUD_FAST_DEBOUNCE_MS + 200);

    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('handles network failures cleanly during the debounced upload', async () => {
    seedSignedInUser();
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockRejectedValue(new Error('Network down'));

    await localStore.set(STORAGE_KEYS.REMINDERS, makeReminders(1));
    await vi.advanceTimersByTimeAsync(CLOUD_FAST_DEBOUNCE_MS);

    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy).toHaveBeenCalled();
  });
});
