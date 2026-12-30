// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthTrouble } from './AuthAdapter';
import {
  applyInMemorySupabaseSession,
  clearInMemorySupabaseSession,
  getSupabaseAccessToken,
  refreshSupabaseSession,
  resendConfirmation,
  supabaseAuthAdapter,
  updateSupabaseUsername
} from './supabaseAuthAdapter';

// What the page makes of the answers to a press, and what it does when there is no answer.

const EMAIL = 'maya@example.invalid';
const PASSWORD = 'Made up 1!';
const NO_ANSWER = 'The sign-in service does not answer. Please try again in a moment.';
const NOT_REACHED = 'The sign-in service cannot be reached right now. Please try again in a few minutes.';
const TOO_OFTEN = 'Many tries in a short time. Please wait a few minutes.';
const MAY_EXIST = 'No clear answer came back, but your account may exist. Look into your mail before you try again.';
const USER = { id: 'u1', email: EMAIL, user_metadata: { username: 'maya' } };

const server = vi.fn<(url: string, request: RequestInit) => Promise<Response>>();
const signIn = () => supabaseAuthAdapter.signIn({ identifier: ` ${EMAIL.toUpperCase()} `, password: PASSWORD });
const signUp = () => supabaseAuthAdapter.signUp({ username: 'maya', email: EMAIL, password: PASSWORD });
const sendAgain = () => resendConfirmation(EMAIL);
const saveName = () => updateSupabaseUsername('maya');
const asked = () => server.mock.calls.map(([, request]) => JSON.parse(String(request.body)));
/** What went wrong after a press. */
const trouble = (press: () => Promise<unknown>) =>
  press().then(
    () => {
      throw new Error('This should not have worked.');
    },
    (err: unknown) => err
  );

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');
  vi.stubGlobal('fetch', server);
  server.mockReset();
  applyInMemorySupabaseSession({ access_token: 'jwt', expires_at: Date.now() / 1000 + 3600, user: USER });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  clearInMemorySupabaseSession();
});

describe('a server that never answers', () => {
  /** Like a real connection: it stays silent until the page hangs up. */
  const hangsUp = (request: RequestInit) =>
    new Promise<never>((_, reject) => request.signal?.addEventListener('abort', () => reject(request.signal!.reason)));
  const silent = (_: string, request: RequestInit) => hangsUp(request);
  const stopsHalfway = async (_: string, request: RequestInit) =>
    ({ ok: true, status: 200, json: () => hangsUp(request) }) as unknown as Response;

  it.each([
    ['signing in', signIn, silent, NO_ANSWER],
    ['signing in, when the answer stops halfway', signIn, stopsHalfway, NO_ANSWER],
    ['creating an account', signUp, silent, MAY_EXIST],
    ['creating an account, when the answer stops halfway', signUp, stopsHalfway, MAY_EXIST],
    ['sending the mail again', sendAgain, silent, NO_ANSWER],
    ['saving a username', saveName, silent, NO_ANSWER]
  ])('is given up after 20 seconds: %s', async (_, press, answer, words) => {
    vi.useFakeTimers();
    server.mockImplementation(answer);
    let end: unknown = 'still waiting';
    void trouble(press).then((err) => (end = err));
    await vi.advanceTimersByTimeAsync(19_900);
    expect(end).toBe('still waiting');
    await vi.advanceTimersByTimeAsync(200);
    expect(end).toBeInstanceOf(AuthTrouble);
    expect(end).toMatchObject({ kind: 'silent', message: words });
    expect(vi.getTimerCount()).toBe(0);
  });

  it('never looks like being signed out', async () => {
    vi.useFakeTimers();
    server.mockImplementation(silent);
    let end = 'still waiting';
    void refreshSupabaseSession().then(() => (end = 'given up'));
    await vi.advanceTimersByTimeAsync(120_000);
    expect(end).toBe('still waiting');
    expect(getSupabaseAccessToken()).toBe('jwt');
  });

  it('leaves no clock behind when the answer comes', async () => {
    vi.useFakeTimers();
    server.mockImplementation(async () => Response.json({ ok: true }));
    await sendAgain();
    expect(vi.getTimerCount()).toBe(0);
  });
});

describe('a connection that breaks', () => {
  beforeEach(() => void server.mockRejectedValue(new TypeError('Failed to fetch')));

  it('may have made the account all the same', async () => {
    expect(await trouble(signUp)).toMatchObject({ kind: 'silent', message: MAY_EXIST });
  });

  it('cannot have done so without any network', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    expect(await trouble(signUp)).toBeInstanceOf(TypeError);
  });

  it.each([['signing in', signIn], ['sending the mail again', sendAgain]])('is only that: %s', async (_, press) => {
    expect(await trouble(press)).toBeInstanceOf(TypeError);
  });
});

describe('an answer', () => {
  const REFUSED = { error: { code: 'refused', message: 'Refused' } };
  const says = (status: number, body: unknown) => server.mockResolvedValue(Response.json(body, { status }));

  it('leads to the mail after creating an account, and before the address is confirmed', async () => {
    says(200, { ok: true, needsConfirmation: true });
    expect(await trouble(signUp)).toMatchObject({ kind: 'confirm' });
    says(400, { error: 'Your address is not confirmed yet.', code: 'address_not_confirmed' });
    expect(await trouble(signIn)).toMatchObject({ kind: 'confirm', message: 'Your address is not confirmed yet.' });
    expect(getSupabaseAccessToken()).toBe('jwt');
  });

  it.each([
    ['taken', signUp, 409, { error: 'This username is taken.', code: 'username_taken' }],
    ['wrong', signIn, 400, { error: 'Invalid email or password.', code: 'wrong_password' }],
    ['service', signIn, 503, { error: 'In the words of our server.' }],
    ['service', signUp, 503, { error: 'In the words of our server.' }],
    ['service', sendAgain, 500, { error: 'In the words of our server.' }],
    ['service', sendAgain, 429, { error: 'In the words of our server.' }]
  ])('says what kind of trouble it is: %s', async (kind, press, status, body) => {
    says(status, body);
    const err = await trouble(press);
    expect(err).toBeInstanceOf(AuthTrouble);
    expect(err).toMatchObject({ kind, message: body.error });
  });

  it('passes on every other reason in its own words', async () => {
    says(422, { error: 'Password should be at least 12 characters.' });
    const err = await trouble(signUp);
    expect(err).not.toBeInstanceOf(AuthTrouble);
    expect(err).toMatchObject({ message: 'Password should be at least 12 characters.' });
  });

  it('that nobody can read is no yes', async () => {
    server.mockImplementation(async () => new Response('<html>'));
    for (const press of [signIn, signUp, sendAgain]) {
      expect(await trouble(press)).toMatchObject({ kind: 'service', message: NOT_REACHED });
    }
  });

  // Not our server but the host, or somebody on the way, may refuse. They do it each in their own manner.
  it.each([
    [403, REFUSED, NOT_REACHED],
    [403, '<html>', NOT_REACHED],
    [404, '', NOT_REACHED],
    [404, null, NOT_REACHED],
    [429, REFUSED, TOO_OFTEN],
    [429, 'Refused', TOO_OFTEN]
  ])('that has no sentence is nobody\'s mistake: %s %j', async (status, body, words) => {
    server.mockImplementation(async () => new Response(typeof body === 'string' ? body : JSON.stringify(body), { status }));
    for (const press of [signIn, signUp, sendAgain, saveName]) {
      expect(await trouble(press)).toMatchObject({ kind: 'service', message: words });
    }
  });

  it.each([
    ['nobody can read (500)', async () => new Response('<html>', { status: 500 })],
    ['nobody can read (504)', async () => new Response('<html>', { status: 504 })],
    ['has no sentence (500)', async () => Response.json(REFUSED, { status: 500 })],
    ['says that somebody gave up on the way', async () => Response.json({ error: NOT_REACHED, code: 'no_answer' }, { status: 503 })]
  ])('that %s leaves open whether there is an account now', async (_, answer) => {
    server.mockImplementation(answer);
    expect(await trouble(signUp)).toMatchObject({ kind: 'silent', message: MAY_EXIST });
    for (const press of [signIn, sendAgain]) expect(await trouble(press)).toMatchObject({ kind: 'silent', message: NOT_REACHED });
  });
});

it('asks for the mail with the address, and nothing else', async () => {
  server.mockImplementation(async () => Response.json({ ok: true }));
  await sendAgain();
  expect(asked()).toEqual([{ action: 'resend', email: EMAIL }]);
  expect(server.mock.calls[0][1].headers).toEqual({ 'Content-Type': 'application/json' });
});

it('takes along what to call somebody, and says it again whenever they sign in', async () => {
  const called = { ...USER, user_metadata: { username: 'maya', called: ' Maya  M. ' } };
  server.mockImplementation(async () =>
    Response.json({ ok: true, access_token: 'new', expires_at: Date.now() / 1000 + 3600, user: called }));
  const made = await supabaseAuthAdapter.signUp({ called: 'Maya M.', username: 'maya', email: EMAIL, password: PASSWORD });
  expect(made).toMatchObject({ username: 'maya', called: 'Maya M.' });
  expect(asked()).toEqual([{ action: 'signup', email: EMAIL, password: PASSWORD, username: 'maya', called: 'Maya M.' }]);
  expect(await signIn()).toMatchObject({ called: 'Maya M.' });

  expect(await updateSupabaseUsername('maya2', 'Mai')).toMatchObject({ username: 'maya2', called: 'Mai' });
  expect(asked().at(-1)).toEqual({ action: 'set-username', username: 'maya2', called: 'Mai' });
  expect(await supabaseAuthAdapter.getSession()).toMatchObject({ username: 'maya2', called: 'Mai' });
  // Nobody has to say it. Then nothing is sent, and nothing made up.
  expect(await updateSupabaseUsername('maya3')).not.toHaveProperty('called');
  expect(asked().at(-1)).toEqual({ action: 'set-username', username: 'maya3' });
});

it('still signs in', async () => {
  server.mockImplementation(async () =>
    Response.json({ ok: true, access_token: 'new', expires_at: Date.now() / 1000 + 3600, user: USER }));
  expect(await signIn()).toMatchObject({ id: 'u1', username: 'maya' });
  expect(asked()).toEqual([{ action: 'signin', email: EMAIL, password: PASSWORD }]);
  expect(getSupabaseAccessToken()).toBe('new');
});
