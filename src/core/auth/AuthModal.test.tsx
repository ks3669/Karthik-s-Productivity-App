// @vitest-environment jsdom
import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { AuthModal } from './AuthModal';

const app = vi.hoisted(() => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  startOAuth: vi.fn(),
  saveName: vi.fn(),
  signOut: vi.fn(),
  needsName: false,
  oauthError: null as string | null,
  show: (_side: 'signin' | 'signup' | null) => {}
}));
vi.mock('./AuthContext', () => ({
  useAuth: () => {
    const [side, show] = useState<'signin' | 'signup' | null>(null);
    app.show = show;
    return {
      status: app.needsName ? 'authenticated' : 'guest',
      user: app.needsName ? { needsUsername: true } : null,
      providerName: 'supabase',
      modalOpen: side !== null,
      modalTab: side ?? 'signin',
      oauthError: app.oauthError,
      clearOAuthError: () => (app.oauthError = null),
      closeAuthModal: () => show(null),
      openAuthModal: show,
      signIn: app.signIn,
      signUp: app.signUp,
      startOAuth: app.startOAuth,
      completeUsernameSetup: app.saveName,
      signOut: app.signOut
    };
  }
}));
vi.mock('../ui/Dialog', () => ({
  Dialog: ({ title, children, onClose, closeLabel }: { title: string; children: ReactNode; onClose: () => void; closeLabel?: string }) => (
    <section aria-label={title}>
      {children}
      {closeLabel && <button type="button" onClick={onClose}>{closeLabel}</button>}
    </section>
  )
}));

const PASSWORD = 'Made up 1!';
let host: HTMLElement;
let root: Root;
const show = (side: 'signin' | 'signup' | null) => act(async () => app.show(side));
const title = () => host.querySelector('section')?.getAttribute('aria-label');
const words = () => host.querySelector('.auth-text > [role="alert"]') ?? host.querySelector('.auth-text > p:not(.invisible)')!;
const button = (name: string) => [...host.querySelectorAll('button')].find((one) => one.textContent === name)!;
const press = (name: string) => act(async () => button(name).click());
const field = (name: string) =>
  [...host.querySelectorAll('input')].find((one) => one.labels![0].textContent!.startsWith(name))!;
const type = (name: string, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(field(name), value);
    field(name).dispatchEvent(new Event('input', { bubbles: true }));
  });
const signUpAs = async (name: string, email = 'ann@example.invalid') => {
  await show('signup');
  await type('Username', name);
  await type('Email', email);
  await type('Password', PASSWORD);
};

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  Element.prototype.scrollIntoView = vi.fn();
  Object.assign(app, { needsName: false, oauthError: null });
  for (const one of [app.signIn, app.signUp, app.startOAuth, app.saveName, app.signOut]) one.mockReset().mockResolvedValue(undefined);
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  await act(async () => root.render(<AuthModal />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('forgets the password, the tick and the answer with the other side, but not the address', async () => {
  app.signIn.mockRejectedValue(new Error('Invalid email or password.'));
  await show('signin');
  await type('Email', 'ann@example.invalid');
  await type('Password', PASSWORD);
  await act(async () => field('Bring the notes').click());
  await press('Sign in');
  expect(app.signIn).toHaveBeenCalledExactlyOnceWith({ identifier: 'ann@example.invalid', password: PASSWORD, migrateGuestData: true });
  expect(words().textContent).toBe('Invalid email or password.');
  expect([words().getAttribute('role'), words().className]).toEqual(['alert', 'is-wrong']);

  const isFresh = () => {
    expect(words().textContent).toBe('Your notes and reminders on all your devices.');
    expect([field('Password').value, field('Bring the notes').checked]).toEqual(['', false]);
  };
  await press('Create an account');
  expect(title()).toBe('Create your account');
  isFresh();
  await press('Sign in');
  expect(title()).toBe('Welcome back');
  isFresh();
  expect(field('Email').value).toBe('ann@example.invalid');
  await press('Close');
  expect(host.innerHTML).toBe('');
  await show('signin');
  expect(field('Email').value).toBe('ann@example.invalid');
});

it('goes over to signing in once the account is made, and keeps what was typed', async () => {
  app.signUp.mockRejectedValue(new Error('Account created. Please confirm your email, then click Sign in.'));
  await signUpAs('ann');
  await act(async () => field('Bring the notes').click());
  await press('Create account');
  expect(title()).toBe('Almost done');
  // Good news is not red.
  expect(words().textContent).toBe('Account created. Please confirm your email, then click Sign in.');
  expect([words().getAttribute('role'), words().className]).toEqual(['alert', 'is-done']);

  app.signIn.mockRejectedValueOnce(new Error('Email not confirmed'));
  await press('Sign in');
  expect(words().textContent).toBe('Email not confirmed');
  await press('Sign in');
  expect(app.signIn).toHaveBeenLastCalledWith({ identifier: 'ann@example.invalid', password: PASSWORD, migrateGuestData: true });

  // There is a way back, for example after a typing mistake in the address.
  await press('Create an account');
  expect(title()).toBe('Create your account');
  expect(words().textContent).toBe('Your notes and reminders on all your devices.');
});

it('takes no old trouble along from "Almost done" to a new account', async () => {
  app.signUp.mockRejectedValue(new Error('Account created. Please confirm your email, then click Sign in.'));
  await signUpAs('ann');
  await press('Create account');
  app.signIn.mockRejectedValueOnce(new Error('Email not confirmed'));
  await press('Sign in');
  expect(words().textContent).toBe('Email not confirmed');
  await press('Create an account');
  expect(title()).toBe('Create your account');
  expect(words().textContent).toBe('Your notes and reminders on all your devices.');
  expect([field('Email').value, field('Password').value]).toEqual(['ann@example.invalid', '']);
});

it('marks the field that has to be changed, and only that one', async () => {
  const marked = () => [...host.querySelectorAll('[aria-invalid="true"]')].map((one) => (one as HTMLInputElement).labels![0].firstChild!.textContent);
  app.signUp.mockRejectedValue(new Error('Username can only use letters, numbers, underscores, hyphens, or dots.'));
  await signUpAs('Ann Smith');
  expect(marked()).toEqual([]);
  await press('Create account');
  expect(marked()).toEqual(['Username']);
  await type('Username', 'ann');
  expect(marked()).toEqual([]);
  app.signUp.mockRejectedValue(new Error('Please enter a valid email address.'));
  await type('Email', 'ann@example');
  await press('Create account');
  expect(marked()).toEqual(['Email']);
});

it('lists what the new password still needs, and waits for all of it', async () => {
  await show('signup');
  const needs = () => host.querySelector('#passwordRules')!.textContent;
  expect(needs()).toBe('Needs 8 characters, a capital letter, a small letter, a number, a symbol like ! or #.');
  await type('Password', 'madeup!');
  expect(needs()).toBe('Still needs 8 characters, a capital letter, a number.');
  expect(button('Create account').disabled).toBe(true);
  await type('Password', PASSWORD);
  expect(needs()).toBe('That is a strong password.');
  expect(button('Create account').disabled).toBe(false);
});

it('says in plain words that there is no connection', async () => {
  app.signIn.mockRejectedValue(new TypeError('Failed to fetch'));
  await show('signin');
  await press('Sign in');
  expect(app.signIn).not.toHaveBeenCalled(); // The browser points out empty fields by itself.
  await type('Email', 'ann@example.invalid');
  await type('Password', PASSWORD);
  await press('Sign in');
  expect(words().textContent).toBe('Could not reach the sign-in service. Check your connection and try again.');
});

it('offers Google and Microsoft where the site has them, and takes the tick along', async () => {
  await show('signin');
  expect(host.textContent).not.toContain('Continue with');
  await show(null);
  vi.stubEnv('VITE_OAUTH_GOOGLE_ENABLED', 'true');
  vi.stubEnv('VITE_OAUTH_AZURE_ENABLED', 'true');
  await show('signup');
  await act(async () => field('Bring the notes').click());
  let fail = (_reason: Error) => {};
  app.startOAuth.mockReturnValue(new Promise((_, reject) => (fail = reject)));
  await press('Continue with Google');
  expect(app.startOAuth).toHaveBeenCalledExactlyOnceWith('google', { migrateGuestData: true });
  expect([button('Redirecting…').disabled, button('Continue with Microsoft').disabled]).toEqual([true, true]);
  await act(async () => fail(new Error('Could not start sign-in. Please try again.')));
  expect(words().textContent).toBe('Could not start sign-in. Please try again.');
  expect([button('Continue with Google').disabled, button('Continue with Microsoft').disabled]).toEqual([false, false]);
});

it('shows why the way back from Google or Microsoft failed', async () => {
  app.oauthError = 'Sign-in was canceled.';
  await show('signin');
  expect([title(), words().getAttribute('role'), words().textContent]).toEqual(['Welcome back', 'alert', 'Sign-in was canceled.']);
});

it('asks for a name until there is one, and the only other way is signing out', async () => {
  app.needsName = true;
  await act(async () => root.render(<AuthModal />));
  expect(title()).toBe('Choose your username');
  expect([...host.querySelectorAll('button')].map((one) => one.textContent)).toEqual(['Save username', 'Sign out']);
  await type('Username', 'a');
  await press('Save username');
  expect(words().textContent).toBe('Username must be at least 3 characters.');
  expect(field('Username').getAttribute('aria-invalid')).toBe('true');
  expect(app.saveName).not.toHaveBeenCalled();

  app.saveName.mockRejectedValueOnce(new Error('That username is already taken. Please choose another.'));
  await type('Username', ' ann ');
  await press('Save username');
  expect(app.saveName).toHaveBeenCalledExactlyOnceWith('ann');
  expect(words().textContent).toBe('That username is already taken. Please choose another.');
  await press('Sign out');
  expect(app.signOut).toHaveBeenCalledExactlyOnceWith('local');
});
