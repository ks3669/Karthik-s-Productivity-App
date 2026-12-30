// @vitest-environment jsdom
import { act, useState, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthTrouble } from './AuthAdapter';
import { AuthModal } from './AuthModal';
import type { MailLink } from './mailLink';
import { keepPendingMail, readPendingMail } from './pendingMail';

const app = vi.hoisted(() => ({
  signIn: vi.fn(),
  signUp: vi.fn(),
  sendAgain: vi.fn(),
  startOAuth: vi.fn(),
  saveName: vi.fn(),
  signOut: vi.fn(),
  needsName: false,
  oauthError: null as string | null,
  mailLink: null as MailLink | null,
  show: (_side: 'signin' | 'signup' | null) => {}
}));
vi.mock('./supabaseAuthAdapter', () => ({ resendConfirmation: app.sendAgain }));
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
      mailLink: app.mailLink,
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
  sessionStorage.clear();
  Object.assign(app, { needsName: false, oauthError: null, mailLink: null });
  for (const one of [app.signIn, app.signUp, app.sendAgain, app.startOAuth, app.saveName, app.signOut]) one.mockReset().mockResolvedValue(undefined);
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

const CONFIRM = new AuthTrouble('confirm', 'Your address is not confirmed yet. Press the link in the mail first.');
const WRONG = new AuthTrouble('wrong', 'Invalid email or password.');
const said = () => host.querySelector('[role="status"]')?.textContent;
const mailText = () => host.querySelector('#checkMailText')?.textContent;
const hasKeyboard = (name: string) => expect(document.activeElement).toBe(button(name) ?? field(name));
const time = (at = Date.now()) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
/** Like loading the page anew: only what is in the tab's storage is left. */
const reload = async () => {
  act(() => root.unmount());
  root = createRoot(host);
  await act(async () => root.render(<AuthModal />));
};

describe('waiting for the mail', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    vi.setSystemTime(new Date('2026-12-25T10:15:00'));
    app.signUp.mockRejectedValue(CONFIRM);
    app.signIn.mockRejectedValue(CONFIRM);
  });
  afterEach(() => void vi.useRealTimers());
  const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const makeAccount = async (name = 'ann', email = 'ann@example.invalid') => {
    await signUpAs(name, email);
    await act(async () => field('Bring the notes').click());
    await press('Create account');
  };

  it('says where the mail went and shows every way on', async () => {
    await makeAccount('ann', ' Ann@Example.invalid');
    expect(title()).toBe('Check your mail');
    expect(mailText()).toBe(`We sent a link to ann@example.invalid at ${time()}. Press it, then sign in here. ` +
      'It can take a few minutes. Look into spam too.');
    expect([...host.querySelectorAll('button')].map((one) => one.textContent))
      .toEqual(['Sign in', 'Send it again', 'Use another address', 'Sign in instead', 'Close']);
    expect(host.textContent).toContain('Do you have an account with this address already? Then no mail comes. Sign in instead.');
    expect(host.querySelector('form, input, .is-wrong')).toBeNull();
    hasKeyboard('Sign in');
    expect(button('Sign in').getAttribute('aria-describedby')).toBe('checkMailText');
  });

  it('signs in with one press, and the work of the guest comes along', async () => {
    await makeAccount();
    await press('Sign in');
    const sent = { identifier: 'ann@example.invalid', password: PASSWORD, migrateGuestData: 'ann@example.invalid' };
    expect(app.signIn).toHaveBeenCalledExactlyOnceWith(sent);
    expect([title(), said()]).toEqual(['Check your mail', 'Not confirmed yet. Press the link in the mail first.']);
    app.signIn.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    await press('Sign in');
    expect([title(), said()]).toEqual(['Check your mail', 'Could not reach the sign-in service. Check your connection and try again.']);
    expect(host.querySelector('.is-wrong')).toBeNull();
    app.signIn.mockResolvedValueOnce(undefined);
    await press('Sign in');
    expect(app.signIn).toHaveBeenCalledTimes(3);
    expect(app.signIn).toHaveBeenLastCalledWith(sent);
  });

  it('leaves the keyboard on the button while signing in', async () => {
    await makeAccount();
    let answer = (_: Error) => {};
    app.signIn.mockReturnValueOnce(new Promise((_, reject) => (answer = reject)));
    await press('Sign in');
    // A button that is switched off loses the keyboard, and the next press on Enter would go nowhere.
    expect([button('Signing in…').disabled, button('Signing in…').getAttribute('aria-disabled')]).toEqual([false, 'true']);
    await press('Signing in…');
    expect(app.signIn).toHaveBeenCalledTimes(1);
    await act(async () => answer(CONFIRM));
    hasKeyboard('Sign in');
    expect(button('Sign in').getAttribute('aria-disabled')).toBe('false');
  });

  it.each([
    ['with "Create account"', async () => {
      await makeAccount();
      return async () => {
        await press('Use another address');
        await type('Password', PASSWORD);
        await press('Create account');
      };
    }],
    ['after an old link', async () => {
      app.mailLink = 'old';
      await show('signin');
      await type('Email', 'ann@example.invalid');
      await press('Send me a new link');
      return async () => {
        await press('Sign in');
        await press('Send me a new link');
      };
    }]
  ])('names the first mail as long as no other one can follow it: %s', async (_, send) => {
    vi.setSystemTime(new Date('2026-12-25T10:15:40'));
    const askAgain = await send();
    const first = time();
    await later(40_000);
    expect(time()).not.toBe(first);
    await askAgain();
    expect(mailText()).toContain(`link to ann@example.invalid at ${first}. `);
    await later(20_100);
    expect(button('Send it again').getAttribute('aria-disabled')).toBe('false');
    await askAgain();
    expect(mailText()).toContain(`link to ann@example.invalid at ${time()}. `);
  });

  it('sends the mail again after a minute by our own clock', async () => {
    await makeAccount();
    const waits = () => button('Send it again').getAttribute('aria-disabled');
    expect([waits(), said()]).toEqual(['true', 'You can send it again after a minute.']);
    await later(59_900);
    await press('Send it again');
    expect([waits(), app.sendAgain.mock.calls.length]).toEqual(['true', 0]);
    await later(200);
    expect([waits(), said()]).toEqual(['false', '']);

    let answer = () => {};
    app.sendAgain.mockReturnValueOnce(new Promise<void>((resolve) => (answer = resolve)));
    await act(async () => button('Send it again').focus());
    await press('Send it again');
    expect(app.sendAgain).toHaveBeenCalledExactlyOnceWith('ann@example.invalid');
    await press('Sending…');
    expect(app.sendAgain).toHaveBeenCalledTimes(1);
    const signInWaits = () => button('Sign in').getAttribute('aria-disabled');
    await press('Sign in');
    expect([signInWaits(), app.signIn.mock.calls.length]).toEqual(['true', 0]);
    await act(async () => answer());
    expect([said(), waits(), signInWaits()]).toEqual(['Sent again.', 'true', 'false']);
    expect(mailText()).toContain(` at ${time()}. `);
    hasKeyboard('Send it again');
    await later(60_000);
    expect(waits()).toBe('false');

    // Trouble starts no new minute, and the words are the ones of the trouble.
    app.sendAgain.mockRejectedValueOnce(new AuthTrouble('service', 'The sign-in service does not answer. Please try again in a moment.'));
    await press('Send it again');
    expect([said(), waits()]).toEqual(['The sign-in service does not answer. Please try again in a moment.', 'false']);
  });

  it('goes back for another address with everything but the password', async () => {
    await makeAccount();
    await press('Use another address');
    expect(title()).toBe('Create your account');
    expect(['Username', 'Email', 'Password'].map((name) => field(name).value)).toEqual(['ann', 'ann@example.invalid', '']);
    expect(field('Bring the notes').checked).toBe(true);
    expect(words().textContent).toBe('Your notes and reminders on all your devices.');
    hasKeyboard('Email');
  });

  it('knows that the first password counts when the same address is tried twice', async () => {
    vi.setSystemTime(new Date('2026-12-25T10:15:40'));
    await makeAccount();
    await press('Use another address');
    await type('Password', 'Another 2!');
    await press('Create account');
    expect(mailText()).toBe(`We sent a new link to ann@example.invalid at ${time()}. Press it, then sign in here. ` +
      'It can take a few minutes. Look into spam too. The password from your first try counts.');
    // Another address has no first try, and its own time.
    await later(30_000);
    await press('Use another address');
    await type('Email', 'lee@example.invalid');
    await type('Password', PASSWORD);
    await press('Create account');
    expect(mailText()).toContain(`We sent a link to lee@example.invalid at ${time()}. `);
    expect(mailText()).not.toContain('first try');
  });

  it('asks for the password again when it was the wrong one', async () => {
    await makeAccount();
    app.signIn.mockRejectedValueOnce(WRONG);
    await press('Sign in');
    expect(title()).toBe('Welcome back');
    expect(words().textContent).toBe('Invalid email or password. If you signed up twice, the first password counts.');
    expect([field('Email').value, field('Password').value, field('Bring the notes').checked]).toEqual(['ann@example.invalid', '', true]);
    hasKeyboard('Password');
  });

  it('is there again after a reload, with the address, the tick and the rest of the minute, but no password', async () => {
    await makeAccount();
    await later(40_000);
    expect(JSON.stringify({ ...sessionStorage, ...localStorage })).not.toContain(PASSWORD);
    const sent = time(Date.now() - 40_000);
    await reload();
    await show('signin');
    expect([title(), mailText()!.includes(`ann@example.invalid at ${sent}.`)]).toEqual(['Check your mail', true]);
    expect(button('Send it again').getAttribute('aria-disabled')).toBe('true');
    await later(20_100);
    expect(button('Send it again').getAttribute('aria-disabled')).toBe('false');

    // One thing is left to type.
    await press('Sign in');
    expect(app.signIn).not.toHaveBeenCalled();
    expect([title(), field('Email').value, field('Password').value, field('Bring the notes').checked])
      .toEqual(['Welcome back', 'ann@example.invalid', '', true]);
    hasKeyboard('Password');
  });

  it('comes back by itself only while it is on the screen', async () => {
    const isOpen = () => readPendingMail()!.open;
    await makeAccount();
    expect(isOpen()).toBe(true);
    await press('Close');
    expect(isOpen()).toBe(false);
    await show('signup');
    expect(title()).toBe('Check your mail');
    await press('Sign in instead');
    expect(title()).toBe('Welcome back');
    hasKeyboard('Password');
  });

  it.each(['Use another address', 'Sign in instead'])('does not come back by itself after another way on: %s', async (way) => {
    await makeAccount();
    await press(way);
    expect(readPendingMail()).toMatchObject({ email: 'ann@example.invalid', open: false });
  });

  it('is where signing in leads before the address is confirmed', async () => {
    await show('signin');
    await type('Email', ' Ann@example.invalid ');
    await type('Password', PASSWORD);
    await press('Sign in');
    expect(title()).toBe('Check your mail');
    expect(mailText()).toBe('ann@example.invalid is not confirmed yet. Press the link in our mail, then sign in here. ' +
      'It can take a few minutes. Look into spam too.');
    // Nothing was sent from here, so there is nothing to wait for.
    expect([button('Send it again').getAttribute('aria-disabled'), said()]).toEqual(['false', '']);
    await press('Use another address');
    expect([title(), field('Email').value]).toEqual(['Create your account', 'ann@example.invalid']);
  });

  it('keeps the minute when signing in leads back to it', async () => {
    await makeAccount();
    await press('Sign in instead');
    await type('Password', PASSWORD);
    await press('Sign in');
    expect(mailText()).toContain(`We sent a link to ann@example.invalid at ${time()}.`);
    expect(button('Send it again').getAttribute('aria-disabled')).toBe('true');
  });

  it('offers Google where the site has it, and takes the tick along for this one address', async () => {
    vi.stubEnv('VITE_OAUTH_GOOGLE_ENABLED', 'true');
    await makeAccount();
    app.startOAuth.mockRejectedValue(new Error('Could not start sign-in. Please try again.'));
    await press('Continue with Google');
    expect(app.startOAuth).toHaveBeenCalledExactlyOnceWith('google', { migrateGuestData: 'ann@example.invalid' });
    expect([title(), said()]).toEqual(['Check your mail', 'Could not start sign-in. Please try again.']);

    // From the form it is what can be seen there.
    await press('Sign in instead');
    await press('Continue with Google');
    expect(app.startOAuth).toHaveBeenLastCalledWith('google', { migrateGuestData: 'ann@example.invalid' });
    await type('Email', 'lee@example.invalid');
    await press('Continue with Google');
    expect(app.startOAuth).toHaveBeenLastCalledWith('google', { migrateGuestData: false });

    // Without a form it is still the address of the mail, also when the page was loaded anew.
    await reload();
    await show('signup');
    expect(title()).toBe('Check your mail');
    await press('Continue with Google');
    expect(app.startOAuth).toHaveBeenLastCalledWith('google', { migrateGuestData: 'ann@example.invalid' });
  });

  describe('the tick belongs to the address it was set for', () => {
    const tick = () => field('Bring the notes').checked;
    const comeBack = {
      'at once': async () => {},
      'after closing the window': async () => {
        await press('Close');
        await show('signin');
      },
      'after a reload': async () => {
        await reload();
        await show('signin');
      }
    };

    it.each(
      Object.keys(comeBack).flatMap((when) => [[when, 'Sign in instead'], [when, 'Use another address']])
    )('and is off for another one, %s: %s', async (when, way) => {
      await makeAccount();
      await comeBack[when as keyof typeof comeBack]();
      await press(way);
      expect([field('Email').value, tick()]).toEqual(['ann@example.invalid', true]);
      await type('Email', 'lee@example.invalid');
      expect(tick()).toBe(false);
      if (title() === 'Create your account') await type('Username', 'lee');
      await type('Password', PASSWORD);
      const send = title() === 'Create your account' ? app.signUp : app.signIn;
      await press(send === app.signUp ? 'Create account' : 'Sign in');
      expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ migrateGuestData: false }));
      // The other address waits for its own mail now, without a tick.
      expect([title(), readPendingMail()]).toMatchObject(['Check your mail', { email: 'lee@example.invalid', bring: false }]);
      await press('Sign in');
      expect(app.signIn).toHaveBeenLastCalledWith({ identifier: 'lee@example.invalid', password: PASSWORD, migrateGuestData: false });
    });

    it('and is off for another one that asks for a new link', async () => {
      keepPendingMail({ email: 'ann@example.invalid', at: null, again: false, bring: true, open: false });
      app.mailLink = 'old';
      await show('signin');
      expect(tick()).toBe(true);
      await type('Email', 'lee@example.invalid');
      expect(tick()).toBe(false);
      await press('Send me a new link');
      expect([title(), readPendingMail()]).toMatchObject(['Check your mail', { email: 'lee@example.invalid', bring: false }]);
    });

    it('and is there again when this address is typed once more', async () => {
      await makeAccount();
      await press('Sign in instead');
      await type('Email', 'lee@example.invalid');
      await type('Email', ' Ann@Example.invalid ');
      expect(tick()).toBe(true);
      await type('Password', PASSWORD);
      await press('Sign in');
      expect(app.signIn).toHaveBeenLastCalledWith(expect.objectContaining({ migrateGuestData: 'ann@example.invalid' }));
      expect(readPendingMail()).toMatchObject({ email: 'ann@example.invalid', bring: true });
    });

    it('and can be taken away', async () => {
      await makeAccount();
      await press('Sign in instead');
      await act(async () => field('Bring the notes').click());
      expect(tick()).toBe(false);
      await type('Password', PASSWORD);
      await press('Sign in');
      expect(app.signIn).toHaveBeenLastCalledWith(expect.objectContaining({ migrateGuestData: false }));
      expect(readPendingMail()).toMatchObject({ email: 'ann@example.invalid', bring: false });
      await press('Sign in instead');
      expect(tick()).toBe(false);
    });

    it('but whoever sets it by hand sees it stay on, for every address', async () => {
      await makeAccount();
      await press('Sign in instead');
      await type('Email', 'lee@example.invalid');
      await act(async () => field('Bring the notes').click());
      await type('Email', 'kim@example.invalid');
      expect(tick()).toBe(true);
      await type('Password', PASSWORD);
      await press('Sign in');
      expect(app.signIn).toHaveBeenLastCalledWith(expect.objectContaining({ migrateGuestData: true }));
      expect(readPendingMail()).toMatchObject({ email: 'kim@example.invalid', bring: true });
    });
  });

  it('steps aside when the way back from Google has something to say', async () => {
    await makeAccount();
    await reload();
    app.oauthError = 'Sign-in was canceled.';
    await show('signin');
    expect([title(), words().textContent, field('Email').value]).toEqual(['Welcome back', 'Sign-in was canceled.', 'ann@example.invalid']);
  });
});

describe('what to call somebody', () => {
  const about = 'What should we call you?';

  it('is asked first, and goes along with the new account', async () => {
    await signUpAs('ann');
    expect([...host.querySelectorAll('input')].map((one) => one.autocomplete)).toEqual(['given-name', 'username', 'email', 'new-password', '']);
    await type(about, '  Ann   Lee ');
    await press('Create account');
    expect(app.signUp).toHaveBeenCalledExactlyOnceWith({ called: 'Ann Lee', username: 'ann', email: 'ann@example.invalid', password: PASSWORD, migrateGuestData: false });
  });

  it('is still there after a mistake somewhere else, and is not asked when signing in', async () => {
    app.signUp.mockRejectedValueOnce(new Error('User already registered'));
    await signUpAs('ann');
    await type(about, 'Ann');
    await press('Create account');
    expect(field(about).value).toBe('Ann');
    await press('Sign in');
    expect(field(about)).toBeUndefined();
  });

  it('can stay empty', async () => {
    await signUpAs('ann');
    expect(field(about).required).toBe(false);
    await press('Create account');
    expect(app.signUp.mock.calls[0]![0].called).toBeUndefined();
  });
});

describe('a username that is taken', () => {
  const TAKEN = new AuthTrouble('taken', 'This username is taken. Please choose another one.');
  beforeEach(() => void vi.spyOn(Math, 'random').mockReturnValue(0.42));
  afterEach(() => void vi.restoreAllMocks());

  it('is nobody\'s mistake, and another one is offered', async () => {
    app.signUp.mockRejectedValueOnce(TAKEN);
    await signUpAs('ann');
    await press('Create account');
    expect(words().textContent).toBe('This username is taken. Please choose another one. How about ann47?');
    expect(words().className).toBe('is-told');
    expect(host.querySelector('[aria-invalid="true"]')).toBeNull();
    hasKeyboard('Username');
    await press('ann47');
    expect([field('Username').value, field('Password').value]).toEqual(['ann47', PASSWORD]);
    hasKeyboard('Create account');
    await press('Create account');
    expect(app.signUp).toHaveBeenLastCalledWith({ username: 'ann47', email: 'ann@example.invalid', password: PASSWORD, migrateGuestData: false });
  });

  it('may be taken by the first try with another address', async () => {
    app.signUp.mockRejectedValueOnce(CONFIRM).mockRejectedValueOnce(TAKEN);
    await signUpAs('ann', 'ann@exmple.invalid');
    await press('Create account');
    await press('Use another address');
    await type('Email', 'ann@example.invalid');
    await type('Password', PASSWORD);
    await press('Create account');
    expect(words().textContent).toBe('This username is taken, maybe by your first try. Please choose another one. How about ann47?');
  });

  it('gets an offer that is short enough', async () => {
    app.signUp.mockRejectedValueOnce(TAKEN);
    await signUpAs('a'.repeat(24));
    await press('Create account');
    await press(`${'a'.repeat(22)}47`);
    expect(field('Username').value).toHaveLength(24);
  });
});

describe('a link from the mail', () => {
  it('says that the address is confirmed, with the form ready', async () => {
    app.mailLink = 'confirmed';
    await show('signup');
    expect([title(), words().textContent, words().className]).toEqual(['Almost done', 'Your address is confirmed. Sign in now.', 'is-done']);
    expect([field('Email').value, field('Password').value]).toEqual(['', '']);
    hasKeyboard('Email');
    expect(host.textContent).not.toContain('Send me a new link');
    await type('Email', 'ann@example.invalid');
    await type('Password', PASSWORD);
    app.signIn.mockRejectedValueOnce(WRONG);
    await press('Sign in');
    expect(words().textContent).toBe('Invalid email or password. If you signed up twice, the first password counts.');
    expect(field('Password').value).toBe(PASSWORD);
  });

  it('already knows the address and the tick when it opens in the same tab', async () => {
    keepPendingMail({ email: 'ann@example.invalid', at: Date.now(), again: false, bring: true, open: true });
    app.mailLink = 'confirmed';
    await show('signin');
    expect([title(), field('Email').value, field('Bring the notes').checked]).toEqual(['Almost done', 'ann@example.invalid', true]);
    hasKeyboard('Password');
  });

  it('is remembered when the window is opened again', async () => {
    keepPendingMail({ email: 'ann@example.invalid', at: Date.now(), again: false, bring: true, open: false, confirmed: true });
    await show('signup');
    expect(title()).toBe('Create your account');
    await show('signin');
    expect([title(), field('Email').value, field('Bring the notes').checked]).toEqual(['Welcome back', 'ann@example.invalid', true]);
  });

  it.each([
    ['old', 'This link is too old or was used already. Your address may be confirmed, so try to sign in first.'],
    ['failed', 'This link did not work. Your address may be confirmed, so try to sign in first.']
  ] as const)('that does not work (%s) leads to signing in first, and to a new one second', async (link, sentence) => {
    app.mailLink = link;
    await show('signin');
    expect([title(), words().textContent, words().className]).toEqual(['Almost done', sentence, 'is-told']);
    const buttons = [...host.querySelectorAll('button')].map((one) => one.textContent);
    expect(buttons.indexOf('Sign in')).toBeGreaterThan(-1);
    expect(buttons.indexOf('Send me a new link')).toBeGreaterThan(buttons.indexOf('Sign in'));

    // The link does not say for whom it was.
    await press('Send me a new link');
    expect(app.sendAgain).not.toHaveBeenCalled();
    expect([words().textContent, words().className]).toEqual(['Type your address first. Then we can send you a new link.', 'is-told']);
    hasKeyboard('Email');
    await type('Email', 'ann@example');
    await press('Send me a new link');
    expect(app.sendAgain).not.toHaveBeenCalled();
    await type('Email', ' Ann@Example.invalid');

    // Trouble on the way. The keyboard keeps its place, and the next press is a new try.
    let answer = (_: Error) => {};
    app.sendAgain.mockReturnValueOnce(new Promise((_, reject) => (answer = reject)));
    await press('Send me a new link');
    expect([button('Sending…').disabled, button('Sending…').getAttribute('aria-disabled')]).toEqual([false, 'true']);
    await press('Sending…');
    expect(app.sendAgain).toHaveBeenCalledExactlyOnceWith('ann@example.invalid');
    const trouble = 'The sign-in service does not answer. Please try again in a moment.';
    await act(async () => answer(new AuthTrouble('silent', trouble)));
    expect([title(), words().textContent, words().className]).toEqual(['Almost done', trouble, 'is-told']);
    await press('Send me a new link');
    expect(app.sendAgain).toHaveBeenCalledTimes(2);
    expect(app.sendAgain).toHaveBeenLastCalledWith('ann@example.invalid');
    expect([title(), said()]).toEqual(['Check your mail', 'You can send it again after a minute.']);
    expect(mailText()).toContain(`We sent a link to ann@example.invalid at ${time()}.`);
  });
});

it.each(['service', 'silent'] as const)('shows trouble of the service as nobody\'s mistake: %s', async (kind) => {
  const sentence = 'The sign-in service does not answer. Please try again in a moment.';
  app.signIn.mockRejectedValueOnce(new AuthTrouble(kind, sentence));
  await show('signin');
  await type('Email', 'ann@example.invalid');
  await type('Password', PASSWORD);
  await press('Sign in');
  expect([words().textContent, words().className, field('Password').value]).toEqual([sentence, 'is-told', PASSWORD]);
  expect(button('Sign in').disabled).toBe(false);
});

it('says why it takes long when the work itself is on its way', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  const later = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
  const usual = 'Your notes and reminders on all your devices.';
  const long = 'You are signed in, and your work is still loading. With a slow connection this can take a few minutes.';
  let answer = (_: Error) => {};
  app.signIn.mockImplementation(() => new Promise((_, reject) => (answer = reject)));
  await show('signin');
  await type('Email', 'ann@example.invalid');
  await type('Password', PASSWORD);
  await press('Sign in');
  await later(24_900);
  expect(words().textContent).toBe(usual);
  await later(200);
  expect([words().textContent, words().className, button('Signing in…').disabled]).toEqual([long, 'is-told', true]);

  // An answer ends the waiting, and no old sentence comes later.
  const changed = 'Your account changed in another tab. Please sign in again.';
  await act(async () => answer(new Error(changed)));
  expect([words().textContent, button('Sign in').disabled]).toEqual([changed, false]);
  await press('Sign in');
  await later(5_000);
  await act(async () => answer(new Error(changed)));
  await later(60_000);
  expect(words().textContent).toBe(changed);
  vi.useRealTimers();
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
  expect(app.saveName).toHaveBeenCalledExactlyOnceWith('ann', '');
  expect(words().textContent).toBe('That username is already taken. Please choose another.');
  // Whoever comes with Google or Microsoft is asked here what to call them.
  await type('What should we call you?', 'Ann ');
  await press('Save username');
  expect(app.saveName).toHaveBeenLastCalledWith('ann', 'Ann');
  await press('Sign out');
  expect(app.signOut).toHaveBeenCalledExactlyOnceWith('local');
});
