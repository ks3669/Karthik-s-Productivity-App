// @vitest-environment jsdom
// Another tab can sign out or switch accounts while this tab is still opening a workspace.
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as store from '../storage/localStore';
import { getActiveUserScopeId, setActiveUserScopeId } from '../storage/scope';
import type { AuthUser } from './AuthAdapter';
import { AuthProvider, useAuth } from './AuthContext';
import { startOAuthSignIn } from './oauthClient';
import { keepPendingMail } from './pendingMail';
import * as channel from './sessionChannel';
import * as supabase from './supabaseAuthAdapter';

let root: Root;
let auth: ReturnType<typeof useAuth>;
let receive: (event: channel.AuthSessionEvent) => void;
let failure: Error | null;
const request = vi.fn<typeof fetch>();
const { supabaseAuthAdapter: adapter } = supabase;

const account = (id: string): AuthUser => ({
  id, email: id + '@example.invalid', username: id, createdAt: 1, provider: 'supabase'
});
const exchanged = (email = 'first@example.invalid') => Response.json({
  access_token: 'temporary', expires_in: 3600,
  user: { id: 'first', email, user_metadata: { username: 'first' } }
});

function hold<T>() {
  let finish!: (value: T) => void;
  const promise = new Promise<T>((resolve) => { finish = resolve; });
  return { promise, finish };
}

function Probe() {
  auth = useAuth();
  return null;
}

async function mount(path = '/') {
  history.replaceState({}, '', path);
  await act(async () => {
    root.render(<StrictMode><AuthProvider><Probe /></AuthProvider></StrictMode>);
  });
}

const credentials = { identifier: 'first@example.invalid', password: 'synthetic' };
const newAccount = { username: 'first', email: 'first@example.invalid', password: 'synthetic' };
const flows: Record<string, (migrateGuestData: boolean | string, email?: string) => Promise<void>> = {
  async Google(migrateGuestData, email) {
    request.mockResolvedValueOnce(Response.json({ ok: true, authorizeUrl: 'https://mock.supabase.co/auth/v1/authorize' }));
    await startOAuthSignIn('google', { migrateGuestData, navigate: () => {} });
    request.mockResolvedValueOnce(exchanged(email));
    await mount('/auth/callback?code=example&oauth_state=state');
  },
  async 'email sign-in'(migrateGuestData) {
    await mount();
    await act(async () => {
      void auth.signIn({ ...credentials, migrateGuestData }).catch((error) => { failure = error; });
    });
  },
  async 'email sign-up'(migrateGuestData) {
    await mount();
    await act(async () => {
      void auth.signUp({ ...newAccount, migrateGuestData }).catch((error) => { failure = error; });
    });
  }
};

beforeEach(() => {
  failure = null;
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', request.mockReset());
  vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock-key');
  vi.spyOn(channel, 'subscribeAuthEvents').mockImplementation((listener) => {
    receive = listener;
    return () => {};
  });
  vi.spyOn(channel, 'broadcastAuthEvent').mockImplementation(() => {});
  vi.spyOn(store, 'migrateGuestWorkspaceToUser').mockResolvedValue();
  vi.spyOn(store, 'hydrateUserWorkspaceFromServer').mockResolvedValue(false);
  vi.spyOn(store, 'syncUserWorkspaceNow').mockResolvedValue(false);
  vi.spyOn(adapter, 'getSession').mockResolvedValue(null);
  vi.spyOn(adapter, 'signIn').mockResolvedValue(account('first'));
  vi.spyOn(adapter, 'signUp').mockResolvedValue(account('first'));
  root = createRoot(document.createElement('div'));
});

afterEach(async () => {
  await act(async () => root.unmount());
  setActiveUserScopeId(null);
  supabase.clearInMemorySupabaseSession();
  sessionStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

function expectAccount(id: string | null) {
  expect(auth.user?.id ?? null).toBe(id);
  expect(getActiveUserScopeId()).toBe(id);
  expect(auth.status).toBe(id ? 'authenticated' : 'guest');
}

describe.each(Object.keys(flows))('%s', (name) => {
  const start = flows[name];

  it.each([true, false])('opens the workspace once, importing guest work: %s', async (importGuest) => {
    await start(importGuest);
    expectAccount('first');
    expect(failure).toBeNull();
    expect(auth.modalOpen).toBe(false);
    expect(store.migrateGuestWorkspaceToUser).toHaveBeenCalledTimes(importGuest ? 1 : 0);
    expect(channel.broadcastAuthEvent).toHaveBeenCalledTimes(1);
  });

  // A tick that the tab has remembered belongs to one address.
  it.each([
    ['first@example.invalid', 'first@example.invalid', 1],
    ['first@example.invalid', 'First@Example.invalid', 1],
    ['maya@example.invalid', 'first@example.invalid', 0],
    ['first@example.invalid.example', 'first@example.invalid', 0]
  ])('imports guest work that is meant for %s into the account of %s: %i', async (only, email, times) => {
    keepPendingMail({ email: only, at: null, again: false, bring: true, open: true });
    for (const way of [adapter.signIn, adapter.signUp]) vi.mocked(way).mockResolvedValue({ ...account('first'), email });
    await start(only, email);
    expectAccount('first');
    expect(failure).toBeNull();
    expect(store.migrateGuestWorkspaceToUser).toHaveBeenCalledTimes(times);
  });

  it.each([
    { type: 'signed-out', expected: null },
    { type: 'session-expired', expected: null },
    { type: 'signed-in', expected: 'second' }
  ] as const)('stops when another tab reports $type while loading', async ({ type, expected }) => {
    const pull = hold<boolean>();
    vi.mocked(store.hydrateUserWorkspaceFromServer).mockReturnValue(pull.promise);
    await start(true);
    vi.mocked(adapter.getSession).mockResolvedValue(expected ? account(expected) : null);
    await act(async () => receive({ type, userId: expected }));
    await act(async () => pull.finish(false));
    expectAccount(expected);
    expect(store.migrateGuestWorkspaceToUser).not.toHaveBeenCalled();
    expect(channel.broadcastAuthEvent).not.toHaveBeenCalled();
    if (name !== 'Google') expect(failure?.message).toContain('another tab');
  });

  it('stops when another tab signs out during the guest import', async () => {
    const copy = hold<void>();
    vi.mocked(store.migrateGuestWorkspaceToUser).mockReturnValue(copy.promise);
    await start(true);
    await act(async () => receive({ type: 'signed-out', userId: 'first' }));
    await act(async () => copy.finish());
    expectAccount(null);
    expect(channel.broadcastAuthEvent).not.toHaveBeenCalled();
  });

  it('keeps going, with the guest import, when another tab signs in to the same account', async () => {
    const pull = hold<boolean>();
    vi.mocked(store.hydrateUserWorkspaceFromServer).mockReturnValue(pull.promise);
    await start(true);
    await act(async () => receive({ type: 'signed-in', userId: 'first' }));
    await act(async () => pull.finish(false));
    expectAccount('first');
    expect(store.migrateGuestWorkspaceToUser).toHaveBeenCalledTimes(1);
  });
});

it('ignores a saved session that finishes loading after another tab signs out', async () => {
  const pull = hold<boolean>();
  vi.mocked(adapter.getSession).mockResolvedValue(account('first'));
  vi.mocked(store.syncUserWorkspaceNow).mockReturnValue(pull.promise);
  await mount();
  await act(async () => receive({ type: 'signed-out', userId: 'first' }));
  await act(async () => pull.finish(false));
  expectAccount(null);
});

it('follows the newest account when another tab switches twice', async () => {
  await mount();
  const slow = hold<AuthUser | null>();
  vi.mocked(adapter.getSession).mockReturnValueOnce(slow.promise).mockResolvedValue(account('third'));
  await act(async () => receive({ type: 'signed-in', userId: 'second' }));
  await act(async () => receive({ type: 'signed-in', userId: 'third' }));
  await act(async () => slow.finish(account('second')));
  expectAccount('third');
});

it('does not sign back in when a username is saved after another tab signs out', async () => {
  await flows['email sign-in'](false);
  const save = hold<AuthUser>();
  vi.spyOn(supabase, 'updateSupabaseUsername').mockReturnValue(save.promise);
  let saving!: Promise<unknown>;
  await act(async () => { saving = auth.completeUsernameSetup('renamed', '').catch((error) => error); });
  await act(async () => receive({ type: 'signed-out', userId: 'first' }));
  await act(async () => save.finish(account('first')));
  expect(await saving).toBeInstanceOf(Error);
  expectAccount(null);
});

it('explains a dropped connection in plain words', async () => {
  request.mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await mount('/auth/callback?code=example&oauth_state=state');
  expectAccount(null);
  expect(auth.oauthError).toBe('Could not reach the sign-in service. Please try again.');
  expect(auth.modalOpen).toBe(true);
});

it('explains a failed guest import in plain words', async () => {
  vi.mocked(store.migrateGuestWorkspaceToUser).mockRejectedValueOnce(new Error('QuotaExceededError'));
  await flows.Google(true);
  expectAccount(null);
  expect(auth.oauthError).toContain('still on this device');
  expect(auth.modalOpen).toBe(true);
});
