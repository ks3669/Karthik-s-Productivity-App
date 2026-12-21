// @vitest-environment jsdom
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error ESM serverless endpoint without .d.ts
import briefingHandler from '../../../api/briefing.js';
// @ts-expect-error ESM server helper without .d.ts
import { createLocalAuthVault } from '../../../local-notifier/authVault.mjs';
import { localBridgeFetch } from '../bridge/localBridge';
import { getCloudSyncConfig, normalizeSupabaseUrl } from '../storage/cloudSyncAdapter';
import { STORAGE_KEYS } from '../storage/keys';
import {
  clearPullCursor,
  getPullCursor,
  hydrateUserWorkspaceFromServer,
  localStore,
  migrateGuestWorkspaceToUser,
  pushUserWorkspaceToServer,
  syncUserWorkspaceNow
} from '../storage/localStore';
import { mergeConflictValue } from '../storage/syncMerge';
import { listCloudSyncBaseKeys, getScopedStorageKey, setActiveUserScopeId } from '../storage/scope';
import { getOrCreateGuestCookieId } from './cookies';
import {
  getCachedSupabaseSessionUser,
  getValidSupabaseAccessToken,
  refreshSupabaseSession,
  SUPABASE_SESSION_KEY,
  supabaseAuthAdapter
} from './supabaseAuthAdapter';
import {
  decryptJsonWithKey,
  encryptJsonWithKey,
  evaluatePasswordStrength,
  generateVaultAesKey,
  hashPassword,
  validateEmail,
  validateUsername,
  verifyPassword
} from './crypto';

describe('Auth cryptography, validation, and user isolation', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    window.localStorage.clear();
    setActiveUserScopeId(null);
  });

  describe('Supabase session controls', () => {
    function store(token: string) {
      localStorage.setItem(SUPABASE_SESSION_KEY, JSON.stringify({
        access_token: token, refresh_token: token + '-refresh', expires_at: 1
      }));
    }

    beforeEach(() => {
      vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
      vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'test-key');
      store('first');
    });

    it.each([undefined, 'local', 'global'] as const)('uses one logout request for %s', async scope => {
      const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 204 }));
      expect(await supabaseAuthAdapter.signOut(scope)).toBe(true);
      expect(localStorage.getItem(SUPABASE_SESSION_KEY)).toBeNull();
      expect(request).toHaveBeenCalledTimes(1);
      expect(request).toHaveBeenCalledWith(
        'https://proj.supabase.co/auth/v1/logout?scope=' + (scope ?? 'global'),
        expect.objectContaining({ method: 'POST' })
      );
    });

    it('preserves the current session on a temporary auth outage without retrying', async () => {
      const request = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 503 }));
      expect(await refreshSupabaseSession()).toBeNull();
      expect(JSON.parse(localStorage.getItem(SUPABASE_SESSION_KEY)!).access_token).toBe('first');
      expect(request).toHaveBeenCalledTimes(1);
    });

    it('clears a rejected session without returning the old access token', async () => {
      vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 401 }));
      expect(await getValidSupabaseAccessToken()).toBeNull();
      expect(localStorage.getItem(SUPABASE_SESSION_KEY)).toBeNull();
    });

    it('clears this browser and reports unconfirmed remote logout when offline', async () => {
      vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('offline'));
      expect(await supabaseAuthAdapter.signOut()).toBe(false);
      expect(localStorage.getItem(SUPABASE_SESSION_KEY)).toBeNull();
    });

    it('discards a pending refresh and its fallback token after logout', async () => {
      const request = vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json({ access_token: 'late', refresh_token: 'late-refresh' }))
        .mockResolvedValueOnce(new Response(null, { status: 204 }));
      const first = getValidSupabaseAccessToken();
      const second = refreshSupabaseSession();
      await supabaseAuthAdapter.signOut('local');
      expect(await Promise.all([first, second])).toEqual([null, null]);
      expect(request).toHaveBeenCalledTimes(2);
      expect(localStorage.getItem(SUPABASE_SESSION_KEY)).toBeNull();
    });

    it.each([200, 401])('isolates a new login from a late %s response', async status => {
      vi.spyOn(globalThis, 'fetch')
        .mockResolvedValueOnce(Response.json({ access_token: 'old' }, { status }))
        .mockResolvedValueOnce(Response.json({ access_token: 'new', refresh_token: 'new-refresh' }));
      const previous = refreshSupabaseSession();
      store('second');
      expect(await refreshSupabaseSession()).toBe('new');
      expect(await previous).toBeNull();
      expect(JSON.parse(localStorage.getItem(SUPABASE_SESSION_KEY)!).access_token).toBe('new');
    });
  });

  it('keeps account and guest workspace keys separate on every switch', () => {
    try {
      for (const key of [STORAGE_KEYS.NOTES, STORAGE_KEYS.REMINDERS, STORAGE_KEYS.NOTES_TRASH,
        STORAGE_KEYS.EMAIL_REVIEW, STORAGE_KEYS.ACCOUNT_SETTINGS, STORAGE_KEYS.BRIEFING_CACHE]) {
        setActiveUserScopeId('alpha');
        localStorage.setItem(getScopedStorageKey(key), 'alpha-only');
        setActiveUserScopeId('beta');
        expect(localStorage.getItem(getScopedStorageKey(key))).toBeNull();
        setActiveUserScopeId(null);
        expect(localStorage.getItem(getScopedStorageKey(key))).toBeNull();
        setActiveUserScopeId('alpha');
        expect(localStorage.getItem(getScopedStorageKey(key))).toBe('alpha-only');
      }
    } finally {
      setActiveUserScopeId(null);
    }
  });

  it('enforces strong password rules (length, upper, lower, number, symbol)', () => {
    expect(evaluatePasswordStrength('weak').valid).toBe(false);
    expect(evaluatePasswordStrength('Password1').valid).toBe(false); // missing symbol
    expect(evaluatePasswordStrength('password1!').valid).toBe(false); // missing uppercase
    expect(evaluatePasswordStrength('PASSWORD1!').valid).toBe(false); // missing lowercase
    expect(evaluatePasswordStrength('Password!!').valid).toBe(false); // missing number
    expect(evaluatePasswordStrength('Pass1!').valid).toBe(false); // under 8 chars

    const strong = evaluatePasswordStrength('Karthik#2026!');
    expect(strong.valid).toBe(true);
    expect(strong.score).toBe(5);
    expect(strong.label).toBe('Strong');
  });

  it('validates usernames and normalizes emails safely', () => {
    expect(validateUsername('ab').valid).toBe(false);
    expect(validateUsername('bad name').valid).toBe(false);
    expect(validateUsername('karthik_dev').valid).toBe(true);

    expect(validateEmail('not-an-email').valid).toBe(false);
    const e = validateEmail('  Karthik@Example.COM ');
    expect(e.valid).toBe(true);
    expect(e.value).toBe('karthik@example.com');
  });

  it('hashes passwords with salted PBKDF2-SHA256 and verifies in constant time', async () => {
    const d1 = await hashPassword('MyVault#2026', undefined, 5000);
    const d2 = await hashPassword('MyVault#2026', undefined, 5000);

    expect(d1.algorithm).toBe('PBKDF2-SHA256');
    expect(d1.saltBase64).not.toBe(d2.saltBase64);
    expect(d1.hashBase64).not.toBe(d2.hashBase64);

    expect(await verifyPassword('MyVault#2026', d1)).toBe(true);
    expect(await verifyPassword('WrongPass#2026', d1)).toBe(false);
  });

  it('encrypts and decrypts profile/session payloads with AES-GCM-256', async () => {
    const key = await generateVaultAesKey();
    const secret = { id: 'u1', username: 'karthik', email: 'karthik@example.com' };
    const envelope = await encryptJsonWithKey(key, secret);

    expect(envelope.alg).toBe('AES-GCM-256');
    expect(envelope.ciphertextBase64).not.toContain('karthik@example.com');

    const restored = await decryptJsonWithKey<typeof secret>(key, envelope);
    expect(restored).toEqual(secret);
  });

  it('isolates storage keys per signed-in user while preserving Guest cookies', () => {
    const g1 = getOrCreateGuestCookieId();
    const g2 = getOrCreateGuestCookieId();
    expect(g1).toBe(g2);
    expect(g1.startsWith('guest_')).toBe(true);

    // Guest reads base keys; User A & B read separate prefixed namespaces.
    expect(getScopedStorageKey(STORAGE_KEYS.NOTES)).toBe(STORAGE_KEYS.NOTES);
    expect(getScopedStorageKey(STORAGE_KEYS.THEMES)).toBe(STORAGE_KEYS.THEMES);

    setActiveUserScopeId('user_alpha');
    expect(getScopedStorageKey(STORAGE_KEYS.NOTES)).toBe(`u_user_alpha::${STORAGE_KEYS.NOTES}`);
    expect(getScopedStorageKey(STORAGE_KEYS.THEMES)).toBe(STORAGE_KEYS.THEMES);

    setActiveUserScopeId('user_beta');
    expect(getScopedStorageKey(STORAGE_KEYS.NOTES)).toBe(`u_user_beta::${STORAGE_KEYS.NOTES}`);

    setActiveUserScopeId(null);
    expect(getScopedStorageKey(STORAGE_KEYS.NOTES)).toBe(STORAGE_KEYS.NOTES);
  });

  it('persists encrypted cross-browser accounts and workspaces in the local server vault', async () => {
    const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'pg-vault-test-'));
    try {
      const vault = createLocalAuthVault(tmpDir);
      const created = await vault.signUp({
        username: 'karthik_cross',
        email: 'Karthik.Cross@Example.com',
        password: 'Strong#Password2026'
      });

      expect(created.user.username).toBe('karthik_cross');
      expect(created.sessionToken.length).toBeGreaterThan(20);

      // Sign in from a second browser using username OR email.
      const loginByUser = await vault.signIn({
        identifier: 'karthik_cross',
        password: 'Strong#Password2026'
      });
      expect(loginByUser.user.id).toBe(created.user.id);
      expect(vault.getSession(loginByUser.sessionToken)?.email).toBe('karthik.cross@example.com');

      await expect(
        vault.signIn({ identifier: 'karthik_cross', password: 'Wrong#Password1' })
      ).rejects.toThrow(/Invalid/);

      // Workspace data written on disk is AES-256-GCM encrypted (no plaintext titles).
      vault.writeUserWorkspace(created.user.id, {
        [STORAGE_KEYS.NOTES]: [{ id: 'n1', title: 'Top Secret Note', html: '<p>Hi</p>', updatedAt: 1 }]
      });
      const encFiles = fs.readdirSync(path.join(tmpDir, 'users-kv'));
      expect(encFiles.length).toBe(1);
      const rawEnc = fs.readFileSync(path.join(tmpDir, 'users-kv', encFiles[0]), 'utf8');
      expect(rawEnc).not.toContain('Top Secret Note');

      const decrypted = vault.readUserWorkspace(created.user.id);
      expect(decrypted[STORAGE_KEYS.NOTES][0].title).toBe('Top Secret Note');
    } finally {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    }
  });

  it('normalizes pasted Supabase URLs with /rest/v1 or trailing slashes', () => {
    expect(normalizeSupabaseUrl(' https://abc.supabase.co/rest/v1/ ')).toBe(
      'https://abc.supabase.co'
    );
    expect(normalizeSupabaseUrl('https://abc.supabase.co/auth/v1')).toBe('https://abc.supabase.co');
    expect(normalizeSupabaseUrl('https://abc.supabase.co///')).toBe('https://abc.supabase.co');
    expect(normalizeSupabaseUrl('   ')).toBeUndefined();

    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co/rest/v1/');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', ' sb_publishable_test ');
    expect(getCloudSyncConfig()).toEqual({
      supabaseUrl: 'https://proj.supabase.co',
      supabaseAnonKey: 'sb_publishable_test',
      vapidPublicKey: undefined
    });
  });

  it('pushes with 401 token refresh retry and hydrates scoped keys for cross-device sync', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co/rest/v1/');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');

    const userId = '11111111-2222-3333-4444-555555555555';
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    window.localStorage.setItem(
      'karthik_playground_supabase_session_v1',
      JSON.stringify({
        access_token: 'tok_initial',
        refresh_token: 'ref_123',
        expires_at: futureExp,
        user: { id: userId, email: 'k@example.com' }
      })
    );
    setActiveUserScopeId(userId);
    await localStore.set(STORAGE_KEYS.REMINDERS, [
      { id: 'r1', title: 'Call dentist', tag: 'Today', completed: false, subReminders: [] }
    ]);

    const calls: Array<{ url: string; auth?: string }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const headers = (init?.headers ?? {}) as Record<string, string>;
      calls.push({ url, auth: headers.Authorization });

      if (url.includes('/rest/v1/playground_kv?on_conflict=user_id,key')) {
        if (headers.Authorization === 'Bearer tok_initial') {
          return new Response('JWT expired', { status: 401 });
        }
        return new Response(null, { status: 201 });
      }
      if (url.includes('/auth/v1/token?grant_type=refresh_token')) {
        return new Response(
          JSON.stringify({
            access_token: 'tok_refreshed',
            refresh_token: 'ref_456',
            expires_in: 3600
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes(`/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(userId)}`)) {
        return new Response(
          JSON.stringify([
            {
              key: STORAGE_KEYS.REMINDERS,
              value: [
                {
                  id: 'r_remote',
                  title: 'Synced from laptop',
                  tag: 'Today',
                  completed: false,
                  subReminders: []
                }
              ]
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const pushed = await pushUserWorkspaceToServer(userId);
    expect(pushed).toBe(true);
    expect(
      calls.some(
        (c) =>
          c.url.startsWith('https://proj.supabase.co/rest/v1/playground_kv') &&
          c.auth === 'Bearer tok_refreshed'
      )
    ).toBe(true);

    let scopeEventFired = false;
    const onScope = () => {
      scopeEventFired = true;
    };
    window.addEventListener('playground:storage-scope-changed', onScope);
    const hydrated = await hydrateUserWorkspaceFromServer(userId);
    window.removeEventListener('playground:storage-scope-changed', onScope);

    expect(hydrated).toBe(true);
    expect(scopeEventFired).toBe(true);
    const loaded = await localStore.get<Array<{ id: string; title: string }>>(
      STORAGE_KEYS.REMINDERS,
      []
    );
    expect(loaded[0]?.title).toBe('Synced from laptop');
  });

  it('never overwrites remote reminders when a second device only writes briefing cache or pomodoro state on refresh', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');

    const userId = '22222222-3333-4444-5555-666666666666';
    const futureExp = Math.floor(Date.now() / 1000) + 3600;
    window.localStorage.setItem(
      'karthik_playground_supabase_session_v1',
      JSON.stringify({
        access_token: 'tok_device_b',
        refresh_token: 'ref_b',
        expires_at: futureExp,
        user: { id: userId, email: 'k@example.com' }
      })
    );

    // Pre-existing stale reminder cached on Device B before Device A added "test reminder".
    const staleReminders = [
      { id: 'old_1', title: 'Previous reminder', tag: 'Today', completed: false, subReminders: [] }
    ];
    window.localStorage.setItem(
      `u_${userId}::${STORAGE_KEYS.REMINDERS}`,
      JSON.stringify(staleReminders)
    );
    setActiveUserScopeId(userId);

    // Device B mounts/refreshes: writes local BRIEFING_CACHE and updates POMODORO_STATE.
    await localStore.set(STORAGE_KEYS.BRIEFING_CACHE, {
      dateKey: '2026-12-15',
      todayPoints: [],
      tomorrowPoints: [],
      nudge: 'stale',
      source: 'local',
      fingerprint: 'old',
      generatedAt: 1
    });
    await localStore.set(STORAGE_KEYS.POMODORO_STATE, { completedFocusSessions: 2 });

    const pushedKeySets: string[][] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('/rest/v1/playground_kv?on_conflict=user_id,key')) {
        const body = JSON.parse(String(init?.body || '[]')) as Array<{ key: string }>;
        pushedKeySets.push(body.map((r) => r.key));
        return new Response(null, { status: 201 });
      }
      if (url.includes(`/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(userId)}`)) {
        return new Response(
          JSON.stringify([
            {
              key: STORAGE_KEYS.REMINDERS,
              value: [
                {
                  id: 'mac_new',
                  title: 'test reminder',
                  tag: 'General',
                  completed: false,
                  subReminders: []
                },
                ...staleReminders
              ]
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const changed = await syncUserWorkspaceNow(userId, { forceDispatch: true });
    expect(changed).toBe(true);
    // Crucial: Device B must ONLY push POMODORO_STATE (not BRIEFING_CACHE and NOT stale REMINDERS!).
    expect(pushedKeySets).toEqual([[STORAGE_KEYS.POMODORO_STATE]]);

    const after = await localStore.get<Array<{ id: string; title: string }>>(
      STORAGE_KEYS.REMINDERS,
      []
    );
    expect(after.some((r) => r.title === 'test reminder')).toBe(true);
  });

  it('uses updated_at delta cursor on incremental pulls and clears cursor cleanly', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');

    const userId = '33333333-4444-5555-6666-777777777777';
    window.localStorage.setItem(
      'karthik_playground_supabase_session_v1',
      JSON.stringify({
        access_token: 'tok_delta',
        refresh_token: 'ref_delta',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: userId, email: 'k@example.com' }
      })
    );
    setActiveUserScopeId(userId);

    const requestedUrls: string[] = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      requestedUrls.push(url);
      if (requestedUrls.length === 1) {
        return new Response(
          JSON.stringify([
            {
              key: STORAGE_KEYS.REMINDERS,
              value: [{ id: 'd1', title: 'Delta item', tag: 'Today', completed: false, subReminders: [] }],
              updated_at: '2026-12-15T08:00:00.000Z'
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(JSON.stringify([]), {
        status: 200,
        headers: { 'Content-Type': 'application/json' }
      });
    });

    await hydrateUserWorkspaceFromServer(userId);
    expect(getPullCursor(userId)).toBe('2026-12-15T08:00:00.000Z');

    // Second incremental pull appends updated_at=gt.<cursor> to skip unchanged rows.
    const changed = await hydrateUserWorkspaceFromServer(userId);
    expect(changed).toBe(false);
    expect(requestedUrls[1]).toContain('updated_at=gt.2026-12-15T08%3A00%3A00.000Z');

    // fullRefresh ignores cursor.
    await hydrateUserWorkspaceFromServer(userId, { fullRefresh: true });
    expect(requestedUrls[2]).not.toContain('updated_at=gt.');
    for (const url of requestedUrls) {
      const params = new URL(url).searchParams;
      expect(params.get('user_id')).toBe('eq.' + userId);
      expect(params.get('key')).toBe('in.(' + listCloudSyncBaseKeys().join(',') + ')');
      expect(params.get('key')).toContain(STORAGE_KEYS.NOTES);
      expect(params.get('key')).not.toContain(STORAGE_KEYS.BRIEFING_CACHE);
    }

    clearPullCursor(userId);
    expect(getPullCursor(userId)).toBeNull();
  });

  it('skips dead local bridge /api calls on remote production hostnames', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const origLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { ...origLocation, hostname: 'karthik-productivity-app.vercel.app' }
    });
    try {
      const res = await localBridgeFetch('/api/reminders', { method: 'PUT', body: '{}' });
      expect(res).toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: origLocation });
    }
  });

  it('rejects unauthenticated requests to /api/briefing when Supabase is configured', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');

    let statusCode = 0;
    let bodyOut: Record<string, unknown> = {};
    const mockRes = {
      setHeader: vi.fn(),
      status(code: number) {
        statusCode = code;
        return this;
      },
      json(data: Record<string, unknown>) {
        bodyOut = data;
      }
    };

    await briefingHandler(
      { method: 'POST', headers: {}, body: { payload: {}, fingerprint: 'fp' } },
      mockRes
    );

    expect(statusCode).toBe(401);
    expect(bodyOut.error).toMatch(/Authentication required/i);
  });

  it('merges concurrent offline reminder/note edits by id+timestamp without resurrecting trashed items', async () => {
    const mergedHistory = mergeConflictValue(
      STORAGE_KEYS.POMODORO_HISTORY,
      { '2026-12-15': { minutes: 50, sessions: 2 } },
      { '2026-12-15': { minutes: 25, sessions: 1 }, '2026-12-14': { minutes: 75, sessions: 3 } }
    ) as Record<string, { minutes: number; sessions: number }>;
    expect(mergedHistory['2026-12-15']).toEqual({ minutes: 50, sessions: 2 });
    expect(mergedHistory['2026-12-14']).toEqual({ minutes: 75, sessions: 3 });

    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');

    const userId = '44444444-5555-6666-7777-888888888888';
    window.localStorage.setItem(
      'karthik_playground_supabase_session_v1',
      JSON.stringify({
        access_token: 'tok_merge',
        refresh_token: 'ref_merge',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: userId, email: 'k@example.com' }
      })
    );
    setActiveUserScopeId(userId);

    // Local device edited offline: added rem_local and kept older rem_trashed before seeing remote trash.
    await localStore.set(STORAGE_KEYS.REMINDERS, [
      { id: 'rem_local', title: 'Local offline task', tag: 'Today', completed: false, createdAt: 200, subReminders: [] },
      { id: 'rem_trashed', title: 'Should stay trashed', tag: 'General', completed: false, createdAt: 100, subReminders: [] }
    ]);

    let pushedReminders: Array<{ id: string; title: string }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes(`/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(userId)}`)) {
        return new Response(
          JSON.stringify([
            {
              key: STORAGE_KEYS.REMINDERS_TRASH,
              value: [
                {
                  id: 'rem_trashed',
                  title: 'Should stay trashed',
                  tag: 'General',
                  completed: false,
                  deletedAt: 300,
                  subReminders: []
                }
              ],
              updated_at: '2026-12-15T08:15:00.000Z'
            },
            {
              key: STORAGE_KEYS.REMINDERS,
              value: [
                {
                  id: 'rem_remote',
                  title: 'Remote laptop task',
                  tag: 'Today',
                  completed: false,
                  createdAt: 250,
                  subReminders: []
                }
              ],
              updated_at: '2026-12-15T08:15:00.000Z'
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/rest/v1/playground_kv?on_conflict=user_id,key')) {
        const body = JSON.parse(String(init?.body || '[]')) as Array<{
          key: string;
          value: Array<{ id: string; title: string }>;
        }>;
        const remRow = body.find((r) => r.key === STORAGE_KEYS.REMINDERS);
        if (remRow) pushedReminders = remRow.value;
        return new Response(null, { status: 201 });
      }
      return new Response('Not found', { status: 404 });
    });

    await syncUserWorkspaceNow(userId, { forceDispatch: true });

    const finalLocal = await localStore.get<Array<{ id: string; title: string }>>(
      STORAGE_KEYS.REMINDERS,
      []
    );
    expect(finalLocal.map((r) => r.id)).toEqual(['rem_local', 'rem_remote']);
    expect(pushedReminders.map((r) => r.id)).toEqual(['rem_local', 'rem_remote']);
  });

  it('restores valid cached Supabase user in 0ms without /auth/v1/user calls and refreshes only when expiring', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');

    const userId = '55555555-6666-7777-8888-999999999999';
    window.localStorage.setItem(
      'karthik_playground_supabase_session_v1',
      JSON.stringify({
        access_token: 'tok_fresh',
        refresh_token: 'ref_fresh',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: {
          id: userId,
          email: 'karthik@example.com',
          user_metadata: { username: 'ks3669' }
        }
      })
    );

    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    const cached = getCachedSupabaseSessionUser();
    expect(cached?.username).toBe('ks3669');
    const sess = await supabaseAuthAdapter.getSession();
    expect(sess?.id).toBe(userId);
    expect(fetchSpy).not.toHaveBeenCalled();

    // When JWT is expiring soon (< 60s left), getSession refreshes cleanly via refresh_token.
    window.localStorage.setItem(
      'karthik_playground_supabase_session_v1',
      JSON.stringify({
        access_token: 'tok_old',
        refresh_token: 'ref_valid',
        expires_at: Math.floor(Date.now() / 1000) + 10,
        user: {
          id: userId,
          email: 'karthik@example.com',
          user_metadata: { username: 'ks3669' }
        }
      })
    );
    expect(getCachedSupabaseSessionUser()).toBeNull();

    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: 'tok_new',
          refresh_token: 'ref_new',
          expires_in: 3600,
          user: {
            id: userId,
            email: 'karthik@example.com',
            user_metadata: { username: 'ks3669' }
          }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );
    const refreshed = await supabaseAuthAdapter.getSession();
    expect(refreshed?.username).toBe('ks3669');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(String(fetchSpy.mock.calls[0]?.[0])).toContain('/auth/v1/token?grant_type=refresh_token');
  });

  it('batches rapid Notes saves locally first and waits 1.5s before pushing to cloud', async () => {
    vi.useFakeTimers();
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');

    const userId = '66666666-7777-8888-9999-000000000000';
    window.localStorage.setItem(
      'karthik_playground_supabase_session_v1',
      JSON.stringify({
        access_token: 'tok_notes',
        refresh_token: 'ref_notes',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: userId, email: 'k@example.com' }
      })
    );
    setActiveUserScopeId(userId);

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 201 }));

    await localStore.set(STORAGE_KEYS.NOTES, [
      { id: 'n1', title: 'Draft', html: '<p>Hello</p>', updatedAt: 100 }
    ]);
    // Saved locally immediately, even before cloud push fires.
    expect(window.localStorage.getItem(`u_${userId}::${STORAGE_KEYS.NOTES}`)).toContain('Draft');

    await vi.advanceTimersByTimeAsync(200);
    expect(fetchSpy).not.toHaveBeenCalled();

    // Another rapid edit resets the 1.5s cloud timer cleanly.
    await localStore.set(STORAGE_KEYS.NOTES, [
      { id: 'n1', title: 'Draft', html: '<p>Hello world</p>', updatedAt: 200 }
    ]);
    await vi.advanceTimersByTimeAsync(1200);
    expect(fetchSpy).not.toHaveBeenCalled();

    await vi.advanceTimersByTimeAsync(400);
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const postedBody = String(fetchSpy.mock.calls[0]?.[1]?.body || '');
    expect(postedBody).toContain('Hello world');
  });

  it('merges Guest reminders and notes into an existing signed-in account without overwriting account data', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');
    const userId = '77777777-8888-9999-0000-111111111111';
    window.localStorage.setItem(
      'karthik_playground_supabase_session_v1',
      JSON.stringify({
        access_token: 'tok_merge',
        refresh_token: 'ref_merge',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: userId, email: 'k@example.com' }
      })
    );

    // Seed Guest items and existing signed-in user items
    window.localStorage.setItem(
      STORAGE_KEYS.REMINDERS,
      JSON.stringify([{ id: 'rem_guest', text: 'Guest task', createdAt: 200 }])
    );
    window.localStorage.setItem(
      STORAGE_KEYS.ACCOUNT_SETTINGS,
      JSON.stringify({ palette: 'classic', homeMode: 'light' })
    );
    window.localStorage.setItem(
      `u_${userId}::${STORAGE_KEYS.REMINDERS}`,
      JSON.stringify([{ id: 'rem_cloud', text: 'Cloud task', createdAt: 100 }])
    );
    window.localStorage.setItem(
      `u_${userId}::${STORAGE_KEYS.ACCOUNT_SETTINGS}`,
      JSON.stringify({ palette: 'lavender', homeMode: 'dark' })
    );

    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(new Response(null, { status: 201 }));

    await migrateGuestWorkspaceToUser(userId, { mergeExisting: true });

    const mergedReminders = JSON.parse(
      window.localStorage.getItem(`u_${userId}::${STORAGE_KEYS.REMINDERS}`) || '[]'
    ) as Array<{ id: string }>;
    expect(mergedReminders.map((r) => r.id).sort()).toEqual(['rem_cloud', 'rem_guest']);

    // Existing account theme settings stay untouched
    const accountSettings = JSON.parse(
      window.localStorage.getItem(`u_${userId}::${STORAGE_KEYS.ACCOUNT_SETTINGS}`) || '{}'
    ) as { palette?: string };
    expect(accountSettings.palette).toBe('lavender');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
  });
});
