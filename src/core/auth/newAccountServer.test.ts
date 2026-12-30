import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// @ts-expect-error ESM serverless endpoint without .d.ts
import authHandler from '../../../api/auth.js';

// What our server says to somebody who is new: after creating the account, when the mail is sent again,
// and when signing in before the address is confirmed.

const EMAIL = 'maya@example.invalid';
const NOT_REACHED = 'The sign-in service cannot be reached right now. Please try again in a few minutes.';
const TOO_OFTEN = 'Many tries in a short time. Please wait a few minutes.';
const NO_MAIL = 'No mail can be sent right now, so your account is not ready. Please try again in an hour.';

const service = vi.fn();
let caller = 0;

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');
  service.mockReset();
  vi.stubGlobal('fetch', service);
  caller += 1;
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

/** Asks our server the way the page does, and gives back everything that the browser would see. */
async function ask(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  const answer = { status: 200, body: null as unknown, headers: {} as Record<string, string> };
  await authHandler(
    {
      method: 'POST',
      headers: {
        host: 'app.example.com',
        origin: 'https://app.example.com',
        'x-forwarded-for': `10.0.0.${caller}`,
        ...headers
      },
      body
    },
    {
      status(code: number) {
        answer.status = code;
        return this;
      },
      setHeader(name: string, value: string) {
        answer.headers[name.toLowerCase()] = value;
      },
      json(payload: unknown) {
        answer.body = payload;
      }
    }
  );
  return answer;
}

const says = (status: number, body: unknown) => service.mockResolvedValue(Response.json(body, { status }));
const signUp = () => ask({ action: 'signup', email: EMAIL, password: 'Password1!', username: 'maya' });
const signIn = () => ask({ action: 'signin', email: EMAIL, password: 'Password1!' });
const sendAgain = (email: unknown = EMAIL) => ask({ action: 'resend', email });

describe('sending the mail again', () => {
  const answers: Array<[string, number, unknown]> = [
    ['is done', 200, {}],
    ['was too soon', 429, {
      code: 429, error_code: 'over_email_send_rate_limit',
      msg: 'For security purposes, you can only request this after 43 seconds.'
    }],
    ['is over the limit of the hour', 429, { code: 429, error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded' }],
    ['did not work', 500, { code: 500, error_code: 'unexpected_failure', msg: 'Error sending confirmation email' }],
    ['is not allowed for the address', 400, { code: 400, error_code: 'email_address_not_authorized', msg: 'Email address not authorized' }],
    ['took too long', 504, null]
  ];

  it.each(answers)('gives the same answer when it %s', async (_, status, body) => {
    says(status, body);
    const answer = await sendAgain();
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ ok: true });
    expect(answer.headers).toEqual({ 'x-content-type-options': 'nosniff', 'cache-control': 'no-store' });
  });

  it('asks for the mail of a new account, and for nothing else', async () => {
    says(200, {});
    await sendAgain('  Maya@Example.invalid ');
    expect(service).toHaveBeenCalledTimes(1);
    const [url, request] = service.mock.calls[0];
    expect(url).toBe('https://proj.supabase.co/auth/v1/resend');
    expect(request.method).toBe('POST');
    expect(JSON.parse(request.body)).toEqual({ type: 'signup', email: EMAIL });
  });

  it.each([undefined, '', 'maya', 'maya@example', { email: EMAIL }, [EMAIL]])('refuses %j as an address', async (email) => {
    const answer = await ask({ action: 'resend', email });
    expect(answer.status).toBe(400);
    expect(answer.body).toEqual({ error: 'Email is required.' });
    expect(service).not.toHaveBeenCalled();
  });

  it('refuses another website', async () => {
    const answer = await ask({ action: 'resend', email: EMAIL }, { origin: 'https://other.example.com' });
    expect(answer.status).toBe(403);
    expect(service).not.toHaveBeenCalled();
  });

  // The project is restricted or asleep. Then it answers every question like this, whatever the address.
  it.each([402, 540])('says so when nobody is there to send it (%s)', async (status) => {
    says(status, { message: 'Restricted' });
    const answer = await sendAgain();
    expect(answer.status).toBe(503);
    expect(answer.body).toEqual({ error: NOT_REACHED });
  });

  it('says so when the service cannot be reached', async () => {
    service.mockRejectedValue(new TypeError('fetch failed'));
    const answer = await sendAgain();
    expect(answer.status).toBe(500);
    expect(answer.body).toEqual({ error: NOT_REACHED });
  });

  it('counts how often one caller asks, whatever the address', async () => {
    service.mockImplementation(async () => Response.json({}));
    for (let i = 0; i < 10; i += 1) expect((await sendAgain(`person${i}@example.invalid`)).status).toBe(200);
    const answer = await sendAgain();
    expect(answer.status).toBe(429);
    expect(answer.body).toEqual({ error: TOO_OFTEN });
    expect(service).toHaveBeenCalledTimes(10);
    caller += 1;
    expect((await sendAgain()).status).toBe(200);
  });
});

describe('creating an account', () => {
  it.each([
    ['a new address', 200, { id: 'u1', email: EMAIL, created_at: '2026-12-25T02:00:00Z', user_metadata: { username: 'maya' } }],
    ['an address that is tried a second time', 200, { id: 'u0', email: EMAIL, created_at: '2026-11-01T02:00:00Z', user_metadata: { username: 'first' } }],
    ['a second press within a minute', 429, {
      code: 429, error_code: 'over_email_send_rate_limit',
      msg: 'For security purposes, you can only request this after 1 second.'
    }]
  ])('says only that a mail is on its way for %s', async (_, status, body) => {
    says(status, body);
    const answer = await signUp();
    expect(answer.status).toBe(200);
    expect(answer.body).toEqual({ ok: true, needsConfirmation: true });
    expect(answer.headers['set-cookie']).toBeUndefined();
  });

  it('signs in at once where addresses need no confirmation', async () => {
    says(200, { access_token: 'jwt', refresh_token: 'rt', expires_in: 3600, user: { id: 'u1', email: EMAIL, user_metadata: { username: 'maya' } } });
    const answer = await signUp();
    expect(answer.body).toMatchObject({ ok: true, needsConfirmation: false, access_token: 'jwt', user: { id: 'u1' } });
    expect(answer.headers['set-cookie']).toContain('pg_sb_rt=rt');
  });

  it('saves what to call somebody with the account, cleaned, and tells it to nobody else', async () => {
    const saved = () => JSON.parse(service.mock.lastCall![1].body as string).data;
    says(200, { access_token: 'jwt', refresh_token: 'rt', expires_in: 3600, user: { id: 'u1', email: EMAIL, user_metadata: { username: 'maya', called: 'Maya M.', other: 'x' } } });
    const answer = await ask({ action: 'signup', email: EMAIL, password: 'Password1!', username: 'maya', called: '  Maya\n M. ' });
    expect(saved()).toEqual({ username: 'maya', called: 'Maya M.' });
    expect((answer.body as { user: { user_metadata: object } }).user.user_metadata).toEqual({ username: 'maya', called: 'Maya M.' });
    for (const called of [undefined, '', '  ', 7, ['Maya']]) {
      await ask({ action: 'signup', email: EMAIL, password: 'Password1!', username: 'maya', called });
      expect(saved()).toEqual({ username: 'maya' });
    }

    says(200, { id: 'u1', email: EMAIL });
    const named = await ask({ action: 'set-username', username: 'maya', called: 'Maya' }, { authorization: 'Bearer sample' });
    expect(saved()).toEqual({ username: 'maya', called: 'Maya' });
    expect((named.body as { user: { user_metadata: object } }).user.user_metadata).toEqual({ username: 'maya', called: 'Maya' });
  });

  it('says that the username is taken', async () => {
    says(500, { code: 500, error_code: 'unexpected_failure', msg: 'Database error saving new user' });
    const answer = await signUp();
    expect(answer.status).toBe(409);
    expect(answer.body).toEqual({ error: 'This username is taken. Please choose another one.', code: 'username_taken' });
  });

  it.each([
    ['the limit of the hour is reached', 429, { error_code: 'over_email_send_rate_limit', msg: 'email rate limit exceeded' }],
    ['the mail service is down', 500, { error_code: 'unexpected_failure', msg: 'Error sending confirmation email' }],
    ['this address may not get mail', 400, { error_code: 'email_address_not_authorized', msg: 'Email address not authorized' }]
  ])('does not promise a mail when %s', async (_, status, body) => {
    says(status, body);
    const answer = await signUp();
    expect(answer.status).toBe(503);
    expect(answer.body).toEqual({ error: NO_MAIL });
  });

  it('keeps the reasons that a person can do something about', async () => {
    says(422, { code: 422, error_code: 'weak_password', msg: 'Password should be at least 12 characters.' });
    const answer = await signUp();
    expect(answer.status).toBe(422);
    expect(answer.body).toEqual({ error: 'Password should be at least 12 characters.' });
  });

  it('says that the service cannot be reached after a 500', async () => {
    service.mockResolvedValue(new Response('<html>', { status: 500 }));
    expect(await signUp()).toMatchObject({ status: 503, body: { error: NOT_REACHED } });
    says(500, { code: 500, error_code: 'unexpected_failure', msg: 'Database error finding user' });
    expect((await signUp()).body).toEqual({ error: NOT_REACHED });
  });

  it.each([502, 503, 504, 520, 524])('does not know what became of the account after a %s', async (status) => {
    service.mockResolvedValue(new Response('<html>', { status }));
    const answer = await signUp();
    expect(answer.status).toBe(503);
    expect(answer.body).toEqual({ error: NOT_REACHED, code: 'no_answer' });
  });
});

describe('signing in', () => {
  it.each([
    [{ code: 400, error_code: 'email_not_confirmed', msg: 'Email not confirmed' }],
    [{ error: 'invalid_grant', error_description: 'Email not confirmed' }]
  ])('marks an address that is not confirmed yet: %j', async (body) => {
    says(400, body);
    const answer = await signIn();
    expect(answer.status).toBe(400);
    expect(answer.body).toEqual({
      error: 'Your address is not confirmed yet. Press the link in the mail first.',
      code: 'address_not_confirmed'
    });
  });

  it('says that the password is wrong only when it is', async () => {
    const wrong = { error: 'Invalid email or password.', code: 'wrong_password' };
    says(400, { code: 400, error_code: 'invalid_credentials', msg: 'Invalid login credentials' });
    expect(await signIn()).toMatchObject({ status: 400, body: wrong });
    says(403, { code: 403, error_code: 'user_banned', msg: 'User is banned' });
    expect((await signIn()).body).toEqual({ error: 'User is banned' });
  });

  it.each([['signing in', signIn], ['creating an account', signUp]])('asks for patience after too many tries: %s', async (_, press) => {
    says(429, { code: 429, error_code: 'over_request_rate_limit', msg: 'Request rate limit reached' });
    expect(await press()).toMatchObject({ status: 429, body: { error: TOO_OFTEN } });
  });

  it('says the same after a fault of the service, whatever its words', async () => {
    says(500, { code: 500, error_code: 'unexpected_failure', msg: 'Database error querying schema' });
    const answer = await signIn();
    expect(answer.status).toBe(503);
    expect(answer.body).toEqual({ error: NOT_REACHED });
  });

  it.each([200, 500, 502, 503, 504, 520])('says that the service cannot be reached after an unreadable %s', async (status) => {
    service.mockResolvedValue(new Response('<html>', { status }));
    const answer = await signIn();
    expect(answer.status).toBe(503);
    expect(answer.body).toEqual({ error: NOT_REACHED });
  });
});

// Pressing the link in a mail opens a session at the service. Nobody here uses it.
describe('the session of a link', () => {
  const end = (more = {}, headers: Record<string, string> = { authorization: 'Bearer made.up.key' }) =>
    ask({ action: 'end-link', ...more }, { cookie: 'pg_sb_rt=somebody', ...headers });

  it.each([{}, { scope: 'global' }])('ends alone, and whoever is signed in here stays signed in: %j', async (more) => {
    service.mockResolvedValue(new Response(null, { status: 204 }));
    const answer = await end(more);
    expect([answer.status, answer.body]).toEqual([200, { ok: true, confirmed: true }]);
    expect(answer.headers['set-cookie']).toBeUndefined();
    expect(service).toHaveBeenCalledTimes(1);
    const [url, request] = service.mock.calls[0];
    expect(url).toBe('https://proj.supabase.co/auth/v1/logout?scope=local');
    expect(request).toEqual({ method: 'POST', headers: { apikey: 'anon_key_123', Authorization: 'Bearer made.up.key' } });
  });

  it('stays when the service cannot be reached, and nothing else happens', async () => {
    service.mockRejectedValue(new TypeError('fetch failed'));
    const answer = await end();
    expect([answer.status, answer.body]).toEqual([200, { ok: true, confirmed: false }]);
    expect(answer.headers['set-cookie']).toBeUndefined();
  });

  it('is not touched by another website, or without its key', async () => {
    expect((await end({}, { authorization: 'Bearer made.up.key', origin: 'https://other.example.com' })).status).toBe(403);
    expect((await end({}, {})).body).toEqual({ ok: true, confirmed: false });
    expect(service).not.toHaveBeenCalled();
  });
});

// Something in front of the service may refuse without asking it, for example because our plan is used up.
// Then nobody typed anything wrong.
describe.each([['signing in', signIn], ['creating an account', signUp]])('a refusal without a reason: %s', (_, press) => {
  it.each([
    [401, { message: 'No key', hint: 'Look at the key' }],
    [402, { message: 'Restricted' }],
    [402, { msg: 'Restricted' }],
    [400, { msg: { reason: 'Restricted' } }],
    [403, null],
    [404, '']
  ])('says that the service cannot be reached: %s %j', async (status, body) => {
    service.mockResolvedValue(new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
    const answer = await press();
    expect(answer.status).toBe(503);
    expect(answer.body).toEqual({ error: NOT_REACHED });
  });

  it('asks for patience when it is a limit', async () => {
    service.mockResolvedValue(new Response('<html>', { status: 429 }));
    expect(await press()).toMatchObject({ status: 429, body: { error: TOO_OFTEN } });
  });
});

describe('account action dispatch', () => {
  it.each(['constructor', 'toString', '__proto__', 'unknown'])('rejects unsupported action %s', async action => {
    expect(await ask({ action })).toMatchObject({ status: 400, body: { error: 'Unsupported auth action' } });
    expect(service).not.toHaveBeenCalled();
  });

  it('rejects a username update without a bearer token even with a refresh cookie', async () => {
    const answer = await ask({ action: 'set-username', username: 'maya' }, { cookie: 'pg_sb_rt=example' });
    expect(answer).toMatchObject({ status: 401, body: { error: 'Authentication required.' } });
    expect(service).not.toHaveBeenCalled();
  });

  it('converts a rejected username request into a service error without replacing a session', async () => {
    service.mockRejectedValueOnce(new Error('offline'));
    const answer = await ask({ action: 'set-username', username: 'maya' }, { authorization: 'Bearer sample' });
    expect(answer).toMatchObject({ status: 500, body: { error: NOT_REACHED } });
    expect(answer.headers['set-cookie']).toBeUndefined();
  });
});
