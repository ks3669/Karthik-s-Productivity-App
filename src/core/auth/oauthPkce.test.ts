import crypto from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error ESM server handler without .d.ts
import oauthHandler from '../../../api/auth-oauth.js';
import {
  buildPkceStateCookie,
  generatePkcePair,
  isVerifiedOAuthUser,
  PKCE_COOKIE_NAME,
  PKCE_TTL_SECONDS,
  REFRESH_COOKIE_NAME,
  resolveAllowedRedirectTo
// @ts-expect-error ESM server helper without .d.ts
} from '../../../local-notifier/oauthPkce.mjs';

function makeMockRes() {
  const headers: Record<string, string | string[]> = {};
  let statusCode = 200;
  let body: Record<string, unknown> = {};
  const res = {
    setHeader(k: string, v: string | string[]) {
      headers[k.toLowerCase()] = v;
    },
    status(code: number) {
      statusCode = code;
      return res;
    },
    json(payload: Record<string, unknown>) {
      body = payload;
      return res;
    }
  };
  return {
    res,
    headers,
    get statusCode() {
      return statusCode;
    },
    get body() {
      return body;
    }
  };
}

function cookiePair(setCookie: string | string[] | undefined, name: string): string {
  const list = Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
  const found = list.find((c) => c.startsWith(`${name}=`));
  return found ? found.split(';')[0] : '';
}

function extractSetCookies(setCookie: string | string[] | undefined): string[] {
  return Array.isArray(setCookie) ? setCookie : setCookie ? [setCookie] : [];
}

describe('OAuth PKCE helpers (local-notifier/oauthPkce.mjs)', () => {
  it('generates valid S256 PKCE pairs', () => {
    const { verifier, challenge, method } = generatePkcePair();
    expect(method).toBe('S256');
    const expected = crypto
      .createHash('sha256')
      .update(verifier)
      .digest('base64')
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/, '');
    expect(challenge).toBe(expected);
  });

  it('strictly allowlists redirect URLs and blocks open redirects', () => {
    const req = { headers: { host: 'karthik-productivity-app.vercel.app', 'x-forwarded-proto': 'https' } };
    expect(resolveAllowedRedirectTo(req, undefined)).toBe(
      'https://karthik-productivity-app.vercel.app/auth/callback'
    );
    expect(
      resolveAllowedRedirectTo(req, 'https://karthik-productivity-app.vercel.app/auth/callback')
    ).toBe('https://karthik-productivity-app.vercel.app/auth/callback');
    expect(resolveAllowedRedirectTo(req, 'https://evil.example/auth/callback')).toBeNull();
    expect(resolveAllowedRedirectTo(req, '//evil.example/auth/callback')).toBeNull();
    expect(resolveAllowedRedirectTo(req, 'javascript:alert(1)')).toBeNull();
    expect(
      resolveAllowedRedirectTo(req, 'https://karthik-productivity-app.vercel.app/other-path')
    ).toBeNull();
  });

  it('rejects unverified emails and Azure unverified xms_edov claims', () => {
    expect(
      isVerifiedOAuthUser({ id: 'u1', email: 'a@b.com', email_confirmed_at: '2026-01-01T00:00:00Z' }, 'google')
    ).toBe(true);
    expect(isVerifiedOAuthUser({ id: 'u1', email: 'a@b.com' }, 'google')).toBe(false);
    expect(
      isVerifiedOAuthUser(
        {
          id: 'u1',
          email: 'a@corp.com',
          email_confirmed_at: '2026-01-01T00:00:00Z',
          identities: [{ provider: 'azure', identity_data: { xms_edov: false } }]
        },
        'azure'
      )
    ).toBe(false);
    expect(
      isVerifiedOAuthUser(
        {
          id: 'u1',
          email: 'a@corp.com',
          email_confirmed_at: '2026-01-01T00:00:00Z',
          identities: [{ provider: 'azure', identity_data: { xms_edov: true } }]
        },
        'azure'
      )
    ).toBe(true);
    expect(
      isVerifiedOAuthUser(
        {
          id: 'u1',
          email: 'a@corp.com',
          email_confirmed_at: '2026-01-01T00:00:00Z',
          identities: [{ provider: 'azure', identity_data: { xms_edov: '1' } }]
        },
        'azure'
      )
    ).toBe(true);
    expect(
      isVerifiedOAuthUser(
        {
          id: 'u1',
          email: 'a@corp.com',
          email_confirmed_at: '2026-01-01T00:00:00Z',
          identities: [{ provider: 'azure', identity_data: { xms_edov: '0' } }]
        },
        'azure'
      )
    ).toBe(false);
    expect(
      isVerifiedOAuthUser(
        {
          id: 'u1',
          email: 'a@corp.com',
          email_confirmed_at: '2026-01-01T00:00:00Z',
          user_metadata: { xms_edov: 0 }
        },
        'azure'
      )
    ).toBe(false);
    expect(
      isVerifiedOAuthUser(
        {
          id: 'u1',
          email: 'a@corp.com',
          email_confirmed_at: '2026-01-01T00:00:00Z',
          user_metadata: { email_verified: false }
        },
        'azure'
      )
    ).toBe(false);
    expect(
      isVerifiedOAuthUser(
        { id: 'u1', email: 'a@outlook.com', email_confirmed_at: '2026-01-01T00:00:00Z' },
        'azure'
      )
    ).toBe(true);
  });
});

describe('api/auth-oauth handler', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function stubEnv() {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://demo.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon-test-key');
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('VERCEL', '');
  }

  it('blocks cross-site CSRF POSTs, GET, and unsupported providers', async () => {
    stubEnv();

    const getRes = makeMockRes();
    await oauthHandler({ method: 'GET', headers: {} }, getRes.res);
    expect(getRes.statusCode).toBe(405);

    const csrfRes = makeMockRes();
    await oauthHandler(
      { method: 'POST', headers: { 'sec-fetch-site': 'cross-site' }, body: { action: 'start', provider: 'google' } },
      csrfRes.res
    );
    expect(csrfRes.statusCode).toBe(403);

    const badProviderRes = makeMockRes();
    await oauthHandler(
      {
        method: 'POST',
        headers: { host: 'app.local', 'x-real-ip': '10.0.0.1' },
        body: { action: 'start', provider: 'github' }
      },
      badProviderRes.res
    );
    expect(badProviderRes.statusCode).toBe(400);
  });

  it('starts PKCE flow with identity-only scopes and sets HttpOnly single-use state cookie', async () => {
    stubEnv();
    const res = makeMockRes();
    await oauthHandler(
      {
        method: 'POST',
        headers: { host: 'karthik-productivity-app.vercel.app', 'x-forwarded-proto': 'https', 'x-real-ip': '10.0.0.2' },
        body: { action: 'start', provider: 'google' }
      },
      res.res
    );
    expect(res.statusCode).toBe(200);
    expect(res.body.ok).toBe(true);
    const url = new URL(String(res.body.authorizeUrl));
    expect(url.origin).toBe('https://demo.supabase.co');
    expect(url.searchParams.get('provider')).toBe('google');
    expect(url.searchParams.get('scopes')).toBe('openid email profile');
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');
    expect(url.searchParams.get('code_challenge')).toBeTruthy();

    const setCookie = String(res.headers['set-cookie']);
    expect(setCookie).toContain(`${PKCE_COOKIE_NAME}=`);
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Path=/api/auth-oauth');
    expect(setCookie).toContain('Secure');
  });

  it('asks Google to show its account chooser on every sign-in, including repeat sign-ins', async () => {
    stubEnv();
    // The second request carries the cookies a returning user would have.
    for (const cookie of ['', `${REFRESH_COOKIE_NAME}=existing-session`]) {
      const res = makeMockRes();
      await oauthHandler(
        {
          method: 'POST',
          headers: { host: 'app.example', 'x-forwarded-proto': 'https', 'x-real-ip': '10.0.0.20', cookie },
          body: { action: 'start', provider: 'google' }
        },
        res.res
      );
      expect(res.statusCode).toBe(200);
      const url = new URL(String(res.body.authorizeUrl));
      expect(url.searchParams.getAll('prompt')).toEqual(['select_account']);
    }
  });

  it('ignores a browser-supplied prompt and leaves Microsoft sign-in unchanged', async () => {
    stubEnv();
    const start = async (provider: string) => {
      const res = makeMockRes();
      await oauthHandler(
        {
          method: 'POST',
          headers: { host: 'app.example', 'x-forwarded-proto': 'https', 'x-real-ip': '10.0.0.21' },
          body: { action: 'start', provider, prompt: 'none' }
        },
        res.res
      );
      expect(res.statusCode).toBe(200);
      return new URL(String(res.body.authorizeUrl)).searchParams;
    };
    expect((await start('google')).getAll('prompt')).toEqual(['select_account']);
    expect((await start('azure')).has('prompt')).toBe(false);
  });

  it('rejects forged state or expired PKCE cookies and clears the cookie', async () => {
    stubEnv();
    const forgedCookie = buildPkceStateCookie(
      { headers: { 'x-forwarded-proto': 'https' } },
      { state: 'real-state', verifier: 'ver-1', provider: 'google', issuedAt: Date.now() }
    );
    const forgedRes = makeMockRes();
    await oauthHandler(
      {
        method: 'POST',
        headers: { cookie: forgedCookie.split(';')[0], 'x-real-ip': '10.0.0.3' },
        body: { action: 'exchange', code: 'abc', state: 'attacker-state' }
      },
      forgedRes.res
    );
    expect(forgedRes.statusCode).toBe(403);
    expect(String(forgedRes.headers['set-cookie'])).toContain('Max-Age=0');

    const expiredCookie = buildPkceStateCookie(
      { headers: { 'x-forwarded-proto': 'https' } },
      {
        state: 'ok-state',
        verifier: 'ver-1',
        provider: 'google',
        issuedAt: Date.now() - (PKCE_TTL_SECONDS + 30) * 1000
      }
    );
    const expiredRes = makeMockRes();
    await oauthHandler(
      {
        method: 'POST',
        headers: { cookie: expiredCookie.split(';')[0], 'x-real-ip': '10.0.0.4' },
        body: { action: 'exchange', code: 'abc', state: 'ok-state' }
      },
      expiredRes.res
    );
    expect(expiredRes.statusCode).toBe(403);
    expect(String(expiredRes.headers['set-cookie'])).toContain('Max-Age=0');
  });

  /** Goes to the provider and comes back as this person. */
  async function comeBackFrom(provider: string, user: Record<string, unknown>) {
    stubEnv();
    const headers = { host: 'app.example', 'x-forwarded-proto': 'https', 'x-real-ip': '10.0.0.5' };
    const startRes = makeMockRes();
    await oauthHandler({ method: 'POST', headers, body: { action: 'start', provider } }, startRes.res);
    const authUrl = new URL(String(startRes.body.authorizeUrl));
    const redirectBack = new URL(String(authUrl.searchParams.get('redirect_to')));
    const state = String(redirectBack.searchParams.get('oauth_state'));
    const cookie = cookiePair(startRes.headers['set-cookie'], PKCE_COOKIE_NAME);

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({
      access_token: 'sb-access-123',
      refresh_token: 'sb-refresh-secret',
      provider_token: 'ms-provider-secret',
      provider_refresh_token: 'ms-provider-refresh-secret',
      expires_in: 3600,
      user: { id: 'user-1', email: 'ann@example.invalid', email_confirmed_at: '2026-01-01T00:00:00Z', ...user }
    }));
    const exRes = makeMockRes();
    await oauthHandler({ method: 'POST', headers: { ...headers, cookie }, body: { action: 'exchange', code: 'auth-code-999', state } }, exRes.res);
    return exRes;
  }

  it.each<[string, string, Record<string, unknown>]>([
    ['an address that Google has not confirmed', 'google', { email_confirmed_at: null }],
    ['no address', 'google', { email: '' }],
    ['a Microsoft address that anybody could have typed', 'azure', { identities: [{ provider: 'azure', identity_data: { xms_edov: false } }] }]
  ])('lets nobody in with %s', async (_, provider, user) => {
    const { statusCode, body, headers } = await comeBackFrom(provider, user);
    expect(statusCode).toBe(403);
    expect(JSON.stringify([body, headers])).not.toMatch(/sb-access|sb-refresh|ms-provider/);
    expect(extractSetCookies(headers['set-cookie']).every((cookie) => cookie.includes('Max-Age=0'))).toBe(true);
  });

  it('exchanges PKCE code server-side, strips provider & refresh tokens, and sets HttpOnly pg_sb_rt', async () => {
    const exRes = await comeBackFrom('azure', {
      user_metadata: { full_name: 'Ann' }, identities: [{ provider: 'azure', identity_data: { xms_edov: true } }]
    });
    expect(exRes.statusCode).toBe(200);
    expect(exRes.body.access_token).toBe('sb-access-123');
    expect(exRes.body.refresh_token).toBeUndefined();
    expect(exRes.body.provider_token).toBeUndefined();
    expect(exRes.body.provider_refresh_token).toBeUndefined();
    expect((exRes.body.user as { user_metadata?: unknown })?.user_metadata).toBeUndefined();

    const setCookies = extractSetCookies(exRes.headers['set-cookie']);
    expect(setCookies.some((c) => c.startsWith(`${PKCE_COOKIE_NAME}=;`) && c.includes('Max-Age=0'))).toBe(true);
    const rtCookie = setCookies.find((c) => c.startsWith(`${REFRESH_COOKIE_NAME}=`)) ?? '';
    expect(rtCookie).toContain('HttpOnly');
    expect(rtCookie).toContain('SameSite=Lax');
    expect(rtCookie).toContain('Path=/api/auth');
    expect(rtCookie).toContain('Secure');
  });
});
