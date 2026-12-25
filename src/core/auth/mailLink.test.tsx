// @vitest-environment jsdom
// Somebody presses the link in our mail, or comes back to a page that still waits for that mail.
import { readFileSync } from 'node:fs';
import { act, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as store from '../storage/localStore';
import { setActiveUserScopeId } from '../storage/scope';
import type { AuthUser } from './AuthAdapter';
import { AuthProvider, useAuth } from './AuthContext';
import { takeMailLink } from './mailLink';
import { keepPendingMail, readPendingMail, type PendingMail } from './pendingMail';
import * as channel from './sessionChannel';
import * as supabase from './supabaseAuthAdapter';

const headScript = readFileSync('public/link-init.js', 'utf8');
/** Opens the page at this address, the way the browser does it: first of all the script in the head. */
const arrive = (address: string) => {
  history.replaceState({}, '', address);
  new Function(headScript)();
};
const address = () => location.pathname + location.search + location.hash;
const KEYS = 'access_token=made.up.token&expires_at=1&expires_in=3600&refresh_token=made-up-key&token_type=bearer';
const OLD = 'error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid+or+has+expired&sb=';
const MAIL: PendingMail = { email: 'maya@example.invalid', at: Date.now(), again: false, bring: true, open: true };

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => {
  delete document.documentElement.dataset.mailLink;
  history.replaceState({}, '', '/');
  vi.restoreAllMocks();
});

describe('the first script of the page', () => {
  it.each([
    [`/#${KEYS}&type=signup`, 'confirmed'],
    [`/#${KEYS}&type=signup&sb=`, 'confirmed'],
    [`/#${KEYS}&type=recovery`, null],
    [`/#${KEYS}&type=email_change`, null],
    [`/#${KEYS}&type=magiclink`, null],
    [`/#${KEYS}&type=invite`, null],
    [`/#${KEYS}`, null],
    [`/#${OLD}`, 'old'],
    ['/#error=server_error&error_code=unexpected_failure&error_description=x', 'failed'],
    ['/#error=access_denied&error_description=x', 'failed'],
    ['/#message=Confirmation+link+accepted.+Please+proceed&sb=', null],
    ['/#type=signup&sb=', null],
    [`/#notes&${KEYS}&type=signup`, 'confirmed']
  ])('takes everything behind the # away: %s', (link, word) => {
    const [length, log] = [history.length, vi.spyOn(console, 'log')];
    const save = vi.spyOn(Storage.prototype, 'setItem');
    const send = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response());
    arrive(link);
    expect([address(), history.length, history.state]).toEqual(['/', length, null]);
    expect(document.documentElement.outerHTML).not.toContain('made');
    expect([takeMailLink(), takeMailLink()]).toEqual([word, null]);
    for (const spy of [log, save]) expect(spy).not.toHaveBeenCalled();
    // The link has opened a session as well. Our own server ends it, and that is all that is ever done with its key.
    expect(send.mock.calls).toEqual(link.includes('access_token') ? [['/api/auth', {
      method: 'POST',
      keepalive: true,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer made.up.token' },
      body: '{"action":"end-link"}'
    }]] : []);
  });

  it('says its word also when our server cannot be reached', async () => {
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new TypeError('Failed to fetch'));
    arrive(`/#${KEYS}&type=signup`);
    await new Promise((resolve) => setTimeout(resolve));
    expect([address(), takeMailLink()]).toEqual(['/', 'confirmed']);
  });

  it.each(['/', '/#settings', '/#notes', '/#', '/?view=1#pomodoro', '/auth/callback?code=x&oauth_state=y',
    '/auth/callback?error=access_denied#error=access_denied&error_code=x', `/auth/callback#${KEYS}`])('leaves %s alone', (link) => {
    history.replaceState({ ours: 1 }, '', link);
    const before = [address(), history.state];
    const send = vi.spyOn(globalThis, 'fetch');
    new Function(headScript)();
    expect([address(), history.state]).toEqual(before);
    expect(send).not.toHaveBeenCalled();
    expect(takeMailLink()).toBeNull();
  });

  it('keeps the rest of the address', () => {
    arrive(`/?from=mail#${KEYS}&type=signup`);
    expect(address()).toBe('/?from=mail');
  });

  it('is the first script there is, and the browser waits for it', () => {
    const page = new DOMParser().parseFromString(readFileSync('index.html', 'utf8'), 'text/html');
    const [first] = page.querySelectorAll('script');
    expect(first.outerHTML).toBe('<script src="/link-init.js"></script>');
    expect(page.head.contains(first)).toBe(true);
  });

  it('takes no word that it does not know', () => {
    document.documentElement.dataset.mailLink = 'something else';
    expect(takeMailLink()).toBeNull();
  });
});

describe('the app after that', () => {
  let root: Root;
  let auth: ReturnType<typeof useAuth>;
  let receive: (event: channel.AuthSessionEvent) => void;
  const { supabaseAuthAdapter: adapter } = supabase;
  const account = (id: string): AuthUser => ({ id, email: `${id}@example.invalid`, username: id, createdAt: 1, provider: 'supabase' });
  const Probe = () => {
    auth = useAuth();
    return null;
  };
  const start = () => act(async () => root.render(<StrictMode><AuthProvider><Probe /></AuthProvider></StrictMode>));
  const seen = () => [auth.status, auth.modalOpen, auth.mailLink, auth.accountNotice];

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('fetch', vi.fn(async () => Response.json({}, { status: 401 })));
    vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock-key');
    vi.spyOn(channel, 'subscribeAuthEvents').mockImplementation((listener) => {
      receive = listener;
      return () => {};
    });
    vi.spyOn(channel, 'broadcastAuthEvent').mockImplementation(() => {});
    vi.spyOn(store, 'hydrateUserWorkspaceFromServer').mockResolvedValue(false);
    vi.spyOn(store, 'syncUserWorkspaceNow').mockResolvedValue(false);
    vi.spyOn(adapter, 'getSession').mockResolvedValue(null);
    vi.spyOn(adapter, 'signIn').mockResolvedValue(account('maya'));
    root = createRoot(document.createElement('div'));
  });
  afterEach(async () => {
    await act(async () => root.unmount());
    setActiveUserScopeId(null);
    supabase.clearInMemorySupabaseSession();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it.each([
    ['confirmed', `/#${KEYS}&type=signup`],
    ['old', `/#${OLD}`],
    ['failed', '/#error=server_error&error_code=unexpected_failure']
  ])('opens the window for a guest: %s', async (word, link) => {
    arrive(link);
    await start();
    expect(seen()).toEqual(['guest', true, word, null]);
    // Nobody is signed in by the link itself.
    expect([auth.user, supabase.getSupabaseAccessToken()]).toEqual([null, null]);
    await act(async () => auth.closeAuthModal());
    expect(seen()).toEqual(['guest', false, null, null]);
    await act(async () => auth.openAuthModal());
    expect(seen()).toEqual(['guest', true, null, null]);
  });

  it('waits for no mail any more when the link opens in the same tab', async () => {
    keepPendingMail(MAIL);
    arrive(`/#${KEYS}&type=signup`);
    await start();
    expect(seen()).toEqual(['guest', true, 'confirmed', null]);
    expect(readPendingMail()).toEqual({ ...MAIL, open: false, confirmed: true });
    await act(async () => root.unmount());
    root = createRoot(document.createElement('div'));
    await start();
    expect(seen()).toEqual(['guest', false, null, null]);
  });

  it('still waits after a link that is too old', async () => {
    keepPendingMail(MAIL);
    arrive(`/#${OLD}`);
    await start();
    expect([auth.mailLink, readPendingMail()]).toEqual(['old', MAIL]);
  });

  it.each([
    ['confirmed', `/#${KEYS}&type=signup`, 'The new address is confirmed. To use that account, sign out here first.'],
    ['old', `/#${OLD}`, null],
    ['a new password', `/#${KEYS}&type=recovery`, null]
  ])('leaves somebody who is signed in at their work: %s', async (_, link, notice) => {
    vi.mocked(adapter.getSession).mockResolvedValue(account('ann'));
    arrive(link);
    await start();
    expect(seen()).toEqual(['authenticated', false, null, notice]);
    expect(auth.user?.id).toBe('ann');
  });

  it.each([
    ['another kind of link', `/#${KEYS}&type=recovery`],
    ['an ordinary visit', '/#notes']
  ])('opens nothing by itself after %s', async (_, link) => {
    arrive(link);
    await start();
    expect(seen()).toEqual(['guest', false, null, null]);
  });

  it('opens "Check your mail" again after a reload, but only when it was on the screen', async () => {
    keepPendingMail({ ...MAIL, open: false });
    await start();
    expect(seen()).toEqual(['guest', false, null, null]);
    await act(async () => root.unmount());
    keepPendingMail(MAIL);
    root = createRoot(document.createElement('div'));
    await start();
    expect(seen()).toEqual(['guest', true, null, null]);
    expect(readPendingMail()).toEqual(MAIL);
  });

  it('forgets the address after signing in', async () => {
    keepPendingMail(MAIL);
    await start();
    await act(async () => auth.signIn({ identifier: MAIL.email, password: 'made up' }));
    expect(seen()).toEqual(['authenticated', false, null, null]);
    expect(readPendingMail()).toBeNull();
    expect(JSON.stringify({ ...sessionStorage })).not.toContain('maya');
  });

  it('closes the window when they sign in in another tab, where the link opened', async () => {
    keepPendingMail(MAIL);
    await start();
    expect(auth.modalOpen).toBe(true);
    vi.mocked(adapter.getSession).mockResolvedValue(account('maya'));
    await act(async () => receive({ type: 'signed-in', userId: 'maya' }));
    expect(seen()).toEqual(['authenticated', false, null, null]);
    expect(readPendingMail()).toBeNull();
  });

  it('leaves the word to Google when signing in there did not work', async () => {
    keepPendingMail(MAIL);
    history.replaceState({}, '', '/auth/callback?error=access_denied&oauth_state=x');
    await start();
    expect([auth.modalOpen, auth.oauthError, auth.mailLink]).toEqual([true, 'Sign-in was canceled.', null]);
  });
});

describe('what the tab keeps', () => {
  const KEY = 'karthik_pg_pending_mail_v1';
  afterEach(() => void vi.useRealTimers());

  it('is forgotten after a day', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    keepPendingMail(MAIL);
    vi.setSystemTime(Date.now() + 23 * 3600_000);
    expect(readPendingMail()).toEqual(MAIL);
    vi.setSystemTime(Date.now() + 2 * 3600_000);
    expect(readPendingMail()).toBeNull();
  });

  it.each(['', '{', 'null', '[]', '7', '{"since":NOW}', '{"email":5,"since":NOW}', '{"email":"maya@example.invalid"}'])('is nothing when it cannot be read: %s', (saved) => {
    sessionStorage.setItem(KEY, saved.replace('NOW', String(Date.now())));
    expect(readPendingMail()).toBeNull();
  });

  it('needs no storage to work', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('full', 'QuotaExceededError');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('no', 'SecurityError');
    });
    expect(() => keepPendingMail(MAIL)).not.toThrow();
    expect(readPendingMail()).toBeNull();
  });
});
