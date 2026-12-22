// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error ESM serverless endpoint without .d.ts
import authHandler from '../../../api/auth.js';
// @ts-expect-error ESM server helper without .d.ts
import { createProtectedPostHandler, isSameOriginRequest } from '../../../local-notifier/authGuard.mjs';
import { broadcastAuthEvent, subscribeAuthEvents } from './sessionChannel';
import {
  clearInMemorySupabaseSession,
  getSupabaseAccessToken,
  supabaseAuthAdapter
} from './supabaseAuthAdapter';

interface MockRes {
  statusCode: number;
  headers: Record<string, string>;
  body: unknown;
  status: (code: number) => MockRes;
  setHeader: (name: string, val: string) => void;
  json: (payload: unknown) => void;
}

function createMockRes(): MockRes {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    status(code: number) {
      this.statusCode = code;
      return this;
    },
    setHeader(name: string, val: string) {
      this.headers[name.toLowerCase()] = val;
    },
    json(payload: unknown) {
      this.body = payload;
    }
  };
}

const SAME_ORIGIN_HEADERS = {
  host: 'karthik-productivity-app.vercel.app',
  origin: 'https://karthik-productivity-app.vercel.app',
  'x-forwarded-proto': 'https'
};

describe('Stage B security: HttpOnly cookie BFF, CSRF Origin checks & cross-tab channel', () => {
  const prevEnv = { ...process.env };

  beforeEach(() => {
    process.env.VITE_SUPABASE_URL = 'https://proj.supabase.co';
    process.env.VITE_SUPABASE_ANON_KEY = 'anon_key_123';
    process.env.VERCEL = '1';
    window.localStorage.clear();
    clearInMemorySupabaseSession();
  });

  afterEach(() => {
    process.env = { ...prevEnv };
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    clearInMemorySupabaseSession();
  });

  it('sets an HttpOnly Secure SameSite=Lax cookie on signin and strips refresh_token from JSON', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          access_token: 'short_jwt',
          refresh_token: 'secret_rt_1',
          expires_in: 3600,
          user: { id: 'u1', email: 'u1@example.com', user_metadata: { username: 'Alpha' } }
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )
    );

    const res = createMockRes();
    await authHandler(
      {
        method: 'POST',
        headers: SAME_ORIGIN_HEADERS,
        body: { action: 'signin', email: 'u1@example.com', password: 'Password1!' }
      },
      res
    );

    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-content-type-options']).toBe('nosniff');

    const cookie = res.headers['set-cookie'];
    expect(cookie).toContain('pg_sb_rt=secret_rt_1');
    expect(cookie).toContain('HttpOnly');
    expect(cookie).toContain('SameSite=Lax');
    expect(cookie).toContain('Secure');
    expect(cookie).toContain('Path=/api/auth');

    const body = res.body as Record<string, unknown>;
    expect(body.access_token).toBe('short_jwt');
    expect('refresh_token' in body).toBe(false);
    expect(JSON.stringify(body)).not.toContain('secret_rt_1');
  });

  it('rotates HttpOnly refresh cookie, migrates legacyRefreshToken, and preserves cookie on 503 outage', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            access_token: 'jwt_migrated',
            refresh_token: 'rt_rotated',
            expires_in: 3600
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      )
      .mockResolvedValueOnce(new Response(null, { status: 503 }));

    const migrated = createMockRes();
    await authHandler(
      {
        method: 'POST',
        headers: SAME_ORIGIN_HEADERS,
        body: { action: 'refresh', legacyRefreshToken: 'rt_legacy' }
      },
      migrated
    );
    expect(migrated.statusCode).toBe(200);
    expect(migrated.headers['set-cookie']).toContain('pg_sb_rt=rt_rotated');
    expect(JSON.stringify(migrated.body)).not.toContain('rt_rotated');

    const outage = createMockRes();
    await authHandler(
      {
        method: 'POST',
        headers: { ...SAME_ORIGIN_HEADERS, cookie: 'pg_sb_rt=rt_rotated' },
        body: { action: 'refresh' }
      },
      outage
    );
    expect(outage.statusCode).toBe(503);
    expect(outage.headers['set-cookie']).toBeUndefined();
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it('clears the HttpOnly cookie on expired 401 refresh and allowlists signout scope', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(new Response(null, { status: 401 }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    const expired = createMockRes();
    await authHandler(
      {
        method: 'POST',
        headers: { ...SAME_ORIGIN_HEADERS, cookie: 'pg_sb_rt=bad_rt' },
        body: { action: 'refresh' }
      },
      expired
    );
    expect(expired.statusCode).toBe(401);
    expect(expired.headers['set-cookie']).toContain('Max-Age=0');

    const logout = createMockRes();
    await authHandler(
      {
        method: 'POST',
        headers: { ...SAME_ORIGIN_HEADERS, authorization: 'Bearer tok_abc' },
        body: { action: 'signout', scope: 'evil&inject=1' }
      },
      logout
    );
    expect(logout.statusCode).toBe(200);
    expect(logout.headers['set-cookie']).toContain('Max-Age=0');
    expect((logout.body as { confirmed: boolean }).confirmed).toBe(true);
    expect(String(fetchSpy.mock.calls[1][0])).toBe(
      'https://proj.supabase.co/auth/v1/logout?scope=global'
    );
  });

  it('blocks mismatched Origin CSRF requests, non-POST methods, and missing prod env config', async () => {
    expect(
      isSameOriginRequest({
        headers: { host: 'app.example.com', origin: 'https://evil.example.com' }
      })
    ).toBe(false);
    expect(
      isSameOriginRequest({
        headers: { host: 'app.example.com', origin: 'not-a-valid-url' }
      })
    ).toBe(false);
    expect(
      isSameOriginRequest({
        headers: { 'x-forwarded-host': 'app.example.com, proxy', origin: 'https://app.example.com' }
      })
    ).toBe(true);

    const getRes = createMockRes();
    await authHandler({ method: 'GET', headers: SAME_ORIGIN_HEADERS }, getRes);
    expect(getRes.statusCode).toBe(405);

    const csrfRes = createMockRes();
    await authHandler(
      {
        method: 'POST',
        headers: { host: 'app.example.com', origin: 'https://evil.example.com' },
        body: { action: 'refresh' }
      },
      csrfRes
    );
    expect(csrfRes.statusCode).toBe(403);

    const guarded = createProtectedPostHandler({
      async handle({ res }: { res: MockRes }) {
        res.status(200).json({ ok: true });
      }
    });
    const guardCsrf = createMockRes();
    await guarded(
      {
        method: 'POST',
        headers: { host: 'app.example.com', origin: 'https://evil.example.com' },
        body: {}
      },
      guardCsrf
    );
    expect(guardCsrf.statusCode).toBe(403);

    delete process.env.VITE_SUPABASE_URL;
    const unconfigured = createMockRes();
    await authHandler(
      { method: 'POST', headers: SAME_ORIGIN_HEADERS, body: { action: 'refresh' } },
      unconfigured
    );
    expect(unconfigured.statusCode).toBe(503);
  });

  it('stores BFF sign-in access token in memory only and never writes tokens to localStorage', async () => {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');
    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      Response.json({
        ok: true,
        access_token: 'mem_only_jwt',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: 'u-mem', email: 'mem@example.com', user_metadata: { username: 'Mem' } }
      })
    );

    const user = await supabaseAuthAdapter.signIn({
      identifier: 'mem@example.com',
      password: 'Password1!'
    });
    expect(user.id).toBe('u-mem');
    expect(getSupabaseAccessToken()).toBe('mem_only_jwt');
    expect(window.localStorage.getItem('karthik_playground_supabase_session_v1')).toBeNull();
  });

  it('validates and updates username via authenticated set-username BFF action', async () => {
    const unauth = createMockRes();
    await authHandler(
      {
        method: 'POST',
        headers: SAME_ORIGIN_HEADERS,
        body: { action: 'set-username', username: 'new_handle' }
      },
      unauth
    );
    expect(unauth.statusCode).toBe(401);

    const invalid = createMockRes();
    await authHandler(
      {
        method: 'POST',
        headers: { ...SAME_ORIGIN_HEADERS, authorization: 'Bearer tok_abc' },
        body: { action: 'set-username', username: 'bad name!' }
      },
      invalid
    );
    expect(invalid.statusCode).toBe(400);

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ msg: 'Database error updating user' }), {
          status: 500,
          headers: { 'Content-Type': 'application/json' }
        })
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            id: 'u-oauth',
            email: 'u@example.com',
            created_at: '2026-01-01T00:00:00Z',
            user_metadata: { username: 'karthik_dev' }
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        )
      );

    const conflict = createMockRes();
    await authHandler(
      {
        method: 'POST',
        headers: { ...SAME_ORIGIN_HEADERS, authorization: 'Bearer tok_abc' },
        body: { action: 'set-username', username: 'taken_name' }
      },
      conflict
    );
    expect(conflict.statusCode).toBe(409);

    const okRes = createMockRes();
    await authHandler(
      {
        method: 'POST',
        headers: { ...SAME_ORIGIN_HEADERS, authorization: 'Bearer tok_abc' },
        body: { action: 'set-username', username: 'karthik_dev' }
      },
      okRes
    );
    expect(okRes.statusCode).toBe(200);
    expect((okRes.body as { user?: { user_metadata?: { username?: string } } }).user?.user_metadata?.username).toBe('karthik_dev');
  });

  it('broadcasts cross-tab auth events via BroadcastChannel', async () => {
    const received: Array<{ type: string; userId?: string | null }> = [];
    const unsubscribe = subscribeAuthEvents((ev) => received.push(ev));

    broadcastAuthEvent({ type: 'signed-out', userId: 'u1' });
    await new Promise((r) => setTimeout(r, 15));
    unsubscribe();

    if (typeof BroadcastChannel !== 'undefined') {
      expect(received).toEqual([{ type: 'signed-out', userId: 'u1' }]);
    }
  });
});
