// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../storage/scope';
import {
  ACCOUNT_DELETED_EVENT, checkAccountStillExists, DeletionError, forgetDeletion, getIdentityMethods,
  readToken, rememberDeletion, requestAccountDeletion, takeDeletion
} from './accountDeletion';
import { applyInMemorySupabaseSession, clearInMemorySupabaseSession } from './supabaseAuthAdapter';

const ANN = 'aaaaaaaa-0000-4000-8000-000000000001';
const BEN = 'bbbbbbbb-0000-4000-8000-000000000002';
const request = vi.fn<typeof fetch>();
const encode = (value: object) => btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(value))))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const signIn = (uid: string, claims: object = {}) => applyInMemorySupabaseSession({
  access_token: `e30.${encode({ sub: uid, ...claims })}.x`, expires_in: 3600,
  user: { id: uid, email: 'person@example.invalid', user_metadata: { username: 'person' } }
});
const error = (status: number, body: object) => Response.json(body, { status });
const gone = () => error(403, { code: 'user_not_found' });

beforeEach(() => {
  vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock-key');
  vi.stubGlobal('fetch', request.mockReset());
  sessionStorage.clear();
  signIn(ANN);
  setActiveUserScopeId(ANN);
});
afterEach(() => {
  setActiveUserScopeId(null);
  clearInMemorySupabaseSession();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('ways to prove who is asking', () => {
  it.each([null, '', 'missing', 'empty..payload', 'bad.%.payload'])('ignores incomplete session tokens (%j)', token => {
    expect(readToken(token)).toEqual({});
  });

  it.each([
    [{ providers: ['email'] }, ['password']],
    [{ providers: ['google'] }, ['google']],
    [{ provider: 'email', providers: ['email', 'google', 'azure'] }, ['password', 'google', 'azure']],
    [{ provider: 'google' }, ['google']]
  ])('follows the token: %j', (app_metadata, expected) => {
    signIn(ANN, { app_metadata, name: 'Zoë 😀' });
    expect(getIdentityMethods()).toEqual(expected);
  });

  it.each([{}, { app_metadata: null }, { app_metadata: { providers: ['github'] } }])(
    'offers everything the site has when the token does not say: %j', (claims) => {
      vi.stubEnv('VITE_OAUTH_GOOGLE_ENABLED', 'true');
      signIn(ANN, claims);
      expect(getIdentityMethods()).toEqual(['password', 'google']);
    });
});

describe('leaving to sign in again', () => {
  it('is remembered once, for ten minutes', () => {
    vi.useFakeTimers();
    rememberDeletion(ANN);
    expect(takeDeletion()).toBe(ANN);
    expect(takeDeletion()).toBeNull();
    rememberDeletion(ANN);
    vi.advanceTimersByTime(10 * 60 * 1000);
    expect(takeDeletion()).toBeNull();
    rememberDeletion(ANN);
    forgetDeletion();
    expect(takeDeletion()).toBeNull();
  });

  it.each(['nonsense', '5', '{}', `{"uid":"${ANN}"}`, '{"uid":7,"at":1}'])('ignores damaged storage: %s', (saved) => {
    sessionStorage.setItem('karthik_pg_delete_account_v1', saved);
    expect(takeDeletion()).toBeNull();
  });
});

describe('asking the server', () => {
  const failure = () => requestAccountDeletion(ANN).then(() => null, (reason: DeletionError) => reason);

  it('names no account and succeeds only on a clear yes', async () => {
    request.mockResolvedValueOnce(Response.json(true));
    await requestAccountDeletion(ANN);
    const [url, init] = request.mock.calls[0];
    expect(url).toBe('https://mock.supabase.co/rest/v1/rpc/delete_my_account');
    expect(init?.body).toBe('{}');
    request.mockResolvedValueOnce(Response.json(false));
    expect((await failure())?.message).toMatch(/may or may not/);
  });

  it('sends nothing when the session belongs to another account', async () => {
    signIn(BEN);
    expect((await failure())?.message).toMatch(/Nothing was deleted/);
    signIn(ANN);
    setActiveUserScopeId(BEN);
    expect((await failure())?.message).toMatch(/Nothing was deleted/);
    expect(request).not.toHaveBeenCalled();
  });

  it.each([
    [400, { code: 'P0001', message: 'fresh_sign_in_required' }, /10 minutes.*Nothing was deleted/, true],
    [401, { code: 'PGRST301', message: 'JWT expired' }, /Nothing was deleted/, true],
    [404, { code: 'PGRST202', message: 'x' }, /not available yet/, false],
    [400, { code: 'P0001', message: 'account_unavailable' }, /Nothing was deleted/, false],
    [500, { code: '40P01', message: 'deadlock detected' }, /Nothing was deleted/, false],
    [502, {}, /may or may not/, false],
    [503, { code: 'PGRST001', message: 'x' }, /may or may not/, false],
    [500, { code: '57P01', message: 'x' }, /may or may not/, false]
  ])('explains %i %j', async (status, body, text, again) => {
    request.mockResolvedValueOnce(error(status, body));
    const reason = await failure();
    expect(reason).toBeInstanceOf(DeletionError);
    expect(reason?.message).toMatch(text);
    expect(reason?.signInAgain).toBe(again);
    expect(reason?.message).not.toMatch(/deadlock|P0001|JWT/);
  });

  it('checks whether the account is gone when the reply is lost', async () => {
    request.mockRejectedValueOnce(new TypeError('lost')).mockResolvedValueOnce(gone());
    await requestAccountDeletion(ANN);
    request.mockRejectedValueOnce(new TypeError('lost')).mockResolvedValueOnce(Response.json({ id: ANN }));
    expect((await failure())?.message).toMatch(/may or may not/);
    request.mockRejectedValue(new TypeError('offline'));
    expect((await failure())?.message).toMatch(/may or may not/);
  });
});

describe('an account deleted on another device', () => {
  const heard = vi.fn();
  beforeEach(() => { heard.mockReset(); window.addEventListener(ACCOUNT_DELETED_EVENT, heard); });
  afterEach(() => window.removeEventListener(ACCOUNT_DELETED_EVENT, heard));

  it('is reported only when the server says the user does not exist', async () => {
    vi.useFakeTimers();
    const answers = [Response.json({ id: ANN }), error(403, { code: 'session_not_found' }),
      error(403, { code: 'user_banned' }), error(500, { code: 'user_not_found' }), new Response('no', { status: 403 })];
    for (const answer of answers) {
      vi.advanceTimersByTime(6 * 60 * 1000);
      request.mockResolvedValueOnce(answer);
      await checkAccountStillExists(ANN);
    }
    expect(request).toHaveBeenCalledTimes(answers.length);
    expect(heard).not.toHaveBeenCalled();
    // Repeated refusals do not cause repeated requests.
    await checkAccountStillExists(ANN);
    expect(request).toHaveBeenCalledTimes(answers.length);
    vi.advanceTimersByTime(6 * 60 * 1000);
    request.mockResolvedValueOnce(error(403, { code: 403, error_code: 'user_not_found' }));
    await checkAccountStillExists(ANN);
    expect(heard).toHaveBeenCalledTimes(1);
    expect((heard.mock.calls[0][0] as CustomEvent).detail).toEqual({ userId: ANN });
  });

  it('never asks about an account other than the signed-in one', async () => {
    await checkAccountStillExists(BEN);
    expect(request).not.toHaveBeenCalled();
  });
});
