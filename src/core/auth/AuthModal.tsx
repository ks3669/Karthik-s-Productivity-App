import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence } from 'motion/react';
import { Dialog } from '../ui/Dialog';
import { AS_TYPED } from './asTyped';
import { AuthTrouble } from './AuthAdapter';
import { useAuth } from './AuthContext';
import { AuthText } from './AuthText';
import { CheckMail } from './CheckMail';
import { evaluatePasswordStrength, validateEmail, validateUsername } from './crypto';
import { movesTo, type GuestWork } from './guestWork';
import { getEnabledOAuthProviders, type OAuthProviderId } from './oauthClient';
import { PasswordField } from './PasswordField';
import { justSentTo, keepPendingMail, readPendingMail, type PendingMail } from './pendingMail';
import { reasonOf } from './reasonOf';
import { resendConfirmation } from './supabaseAuthAdapter';
import { UsernameField } from './UsernameField';
import './auth.css';

function GoogleMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65Z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.07 7.93-2.9l-3.87-3c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.71-4.95H1.29v3.1A12 12 0 0 0 12 24Z"
      />
      <path
        fill="#FBBC05"
        d="M5.29 14.3A7.2 7.2 0 0 1 4.91 12c0-.8.14-1.57.38-2.3v-3.1H1.29A12 12 0 0 0 0 12c0 1.94.46 3.77 1.29 5.4l4-3.1Z"
      />
      <path
        fill="#EA4335"
        d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.94 1.19 15.24 0 12 0A12 12 0 0 0 1.29 6.6l4 3.1C6.23 6.86 8.88 4.75 12 4.75Z"
      />
    </svg>
  );
}

function MicrosoftMark() {
  return (
    <svg width="16" height="16" viewBox="0 0 21 21" aria-hidden="true">
      <rect x="1" y="1" width="9" height="9" fill="#F25022" />
      <rect x="11" y="1" width="9" height="9" fill="#7FBA00" />
      <rect x="1" y="11" width="9" height="9" fill="#00A4EF" />
      <rect x="11" y="11" width="9" height="9" fill="#FFB900" />
    </svg>
  );
}

const PASSWORD_RULES = [
  ['minLength', '8 characters'],
  ['hasUpper', 'a capital letter'],
  ['hasLower', 'a small letter'],
  ['hasNumber', 'a number'],
  ['hasSymbol', 'a symbol like ! or #']
] as const;

const PROVIDER_BUTTONS: Array<{ id: OAuthProviderId; label: string; Mark: () => React.ReactNode }> = [
  { id: 'google', label: 'Continue with Google', Mark: GoogleMark },
  { id: 'azure', label: 'Continue with Microsoft', Mark: MicrosoftMark }
];

const TRY_SIGNING_IN = 'Your address may be confirmed, so try to sign in first.';
const FROM_THE_MAIL = {
  confirmed: { tone: 'done', words: 'Your address is confirmed. Sign in now.' },
  old: { tone: 'told', words: `This link is too old or was used already. ${TRY_SIGNING_IN}` },
  failed: { tone: 'told', words: `This link did not work. ${TRY_SIGNING_IN}` }
} as const;

const STILL_LOADING = 'You are signed in, and your work is still loading. With a slow connection this can take a few minutes.';
const LONG_WAIT_MS = 25_000;

/** What the window says about the last try. */
interface Answer {
  tone: 'wrong' | 'done' | 'told';
  words: ReactNode;
}

const answerTo = (err: unknown, otherwise: string): Answer => ({
  // A service that has a problem is nobody's mistake.
  tone: err instanceof AuthTrouble && err.kind !== 'wrong' ? 'told' : 'wrong',
  words: reasonOf(err, otherwise)
});
const isTrouble = (err: unknown, kind: AuthTrouble['kind']) => err instanceof AuthTrouble && err.kind === kind;

/** Most likely nobody has this one. If somebody does, the next try offers another. */
const similarName = (name: string) => `${name.trim().slice(0, 22)}${10 + Math.floor(Math.random() * 90)}`;

export function AuthModal() {
  const {
    status,
    user,
    modalOpen,
    modalTab,
    mailLink,
    providerName,
    oauthError,
    clearOAuthError,
    closeAuthModal,
    signIn,
    signUp,
    startOAuth,
    completeUsernameSetup,
    signOut
  } = useAuth();

  const needsUsernameSetup =
    status === 'authenticated' && Boolean(user?.needsUsername);
  const isDialogOpen = modalOpen || needsUsernameSetup;
  const isCloud = providerName === 'supabase';

  const [username, setUsername] = useState('');
  const [onboardingUsername, setOnboardingUsername] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [tick, setTick] = useState<GuestWork>(false);
  const [busy, setBusy] = useState<false | 'signin' | 'resend' | 'other'>(false);
  const [oauthBusy, setOauthBusy] = useState<OAuthProviderId | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [side, setSide] = useState<'signin' | 'signup'>('signin');
  /** The account waits for its address to be confirmed. Then "Check your mail" stands here, not a form. */
  const [waiting, setWaiting] = useState<PendingMail | null>(null);
  /** Where the keyboard goes next, once it is there. */
  const [nextField, setNextField] = useState<'username' | 'email' | 'current-password' | null>(null);
  const isSignUp = side === 'signup';
  /** A remembered tick is on only as long as the window is about its address. */
  const migrateGuestData = movesTo(tick, waiting?.email ?? (isSignUp ? email : identifier)) && tick;
  const enabledOAuthProviders = isCloud ? getEnabledOAuthProviders() : [];

  const startAnew = (next: 'signin' | 'signup') => {
    setSide(next);
    setWaiting(null);
    setAnswer(null);
    setPassword('');
    setTick(false);
    setOauthBusy(null);
  };

  // Every opening starts anew, before anything of the last time can be seen.
  const opening = needsUsernameSetup ? 'username' : modalOpen ? modalTab : null;
  const [opened, setOpened] = useState<typeof opening>(null);
  if (opening !== opened) {
    setOpened(opening);
    if (opening) {
      startAnew(opening === 'signup' && !mailLink ? 'signup' : 'signin');
      setOnboardingUsername('');
      const mail = readPendingMail();
      if (mail) {
        setIdentifier(mail.email);
        setTick(mail.bring && mail.email);
      }
      if (mailLink) {
        setAnswer(FROM_THE_MAIL[mailLink]);
        setNextField(mail ? 'current-password' : 'email');
      } else if (!oauthError && !mail?.confirmed) setWaiting(mail);
    }
  }

  const form = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (!nextField) return;
    form.current?.querySelector<HTMLInputElement>(`[autocomplete="${nextField}"]`)?.focus();
    setNextField(null);
  }, [nextField]);

  // The password was right, because a question to the service ends sooner. Now the work itself is on its way.
  useEffect(() => {
    if (busy !== 'signin') return;
    const timer = window.setTimeout(() => setAnswer({ tone: 'told', words: STILL_LOADING }), LONG_WAIT_MS);
    return () => window.clearTimeout(timer);
  }, [busy]);

  const showMail = (sent: Pick<PendingMail, 'email' | 'at' | 'again'>) => {
    const mail = { ...sent, bring: Boolean(migrateGuestData), open: true };
    keepPendingMail(mail);
    setWaiting(mail);
    setIdentifier(mail.email);
    setTick(mail.bring && mail.email);
  };

  /** Goes from "Check your mail" back to a form. What was typed is still there. */
  const leaveMail = (next: 'signin' | 'signup') => {
    if (waiting) {
      keepPendingMail({ ...waiting, open: false });
      setEmail(waiting.email);
    }
    setWaiting(null);
    setAnswer(null);
    setPassword('');
    setSide(next);
    setNextField(next === 'signup' ? 'email' : 'current-password');
  };

  const close = () => {
    if (waiting) keepPendingMail({ ...waiting, open: false });
    closeAuthModal();
  };

  const handleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnswer(null);
    const check = validateUsername(onboardingUsername);
    if (!check.valid) {
      setAnswer({ tone: 'wrong', words: check.error || 'Please enter a valid username.' });
      return;
    }
    setBusy('other');
    try {
      await completeUsernameSetup(check.value);
    } catch (err) {
      setAnswer(answerTo(err, 'Unable to save username.'));
    } finally {
      setBusy(false);
    }
  };

  const strength = evaluatePasswordStrength(password);
  const missing = PASSWORD_RULES.filter(([rule]) => !strength.rules[rule]).map(([, words]) => words);

  const handleOAuthClick = async (provider: OAuthProviderId) => {
    setAnswer(null);
    clearOAuthError();
    setOauthBusy(provider);
    try {
      await startOAuth(provider, { migrateGuestData });
    } catch (err) {
      setAnswer(answerTo(err, 'Unable to start sign-in. Please try again.'));
      setOauthBusy(null);
    }
  };

  /** From the form, and from "Check your mail" with what is still filled in. */
  const enter = async () => {
    setAnswer(null);
    clearOAuthError();
    setBusy('signin');
    try {
      await signIn({ identifier, password, migrateGuestData });
    } catch (err) {
      const address = validateEmail(identifier).value;
      const mail = readPendingMail();
      const isNew = mail?.email === address;
      if (isTrouble(err, 'confirm')) {
        if (waiting) setAnswer({ tone: 'told', words: 'Not confirmed yet. Press the link in the mail first.' });
        showMail({ email: address, at: isNew ? mail.at : null, again: isNew && mail.again });
      } else {
        const isPassword = isTrouble(err, 'wrong');
        if (waiting && isPassword) leaveMail('signin');
        const said = answerTo(err, 'Unable to sign in.');
        setAnswer(isPassword && (isNew || mailLink)
          ? { ...said, words: `${said.words} If you signed up twice, the first password counts.` }
          : said);
      }
    } finally {
      setBusy(false);
    }
  };

  const sendAgain = async (address: string) => {
    setAnswer(null);
    setBusy('resend');
    const justSent = justSentTo(address);
    try {
      await resendConfirmation(address);
      const mail = readPendingMail();
      showMail({ email: address, at: justSent ?? Date.now(), again: mail?.email === address && mail.again });
      if (waiting) setAnswer({ tone: 'told', words: 'Sent again.' });
    } catch (err) {
      setAnswer(answerTo(err, 'The mail could not be sent. Please try again in a moment.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSignInSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void enter();
  };

  /** An old link does not say for whom it was, so the address comes from the field. */
  const sendNewLink = () => {
    if (busy) return;
    const address = validateEmail(identifier);
    if (address.valid) {
      void sendAgain(address.value);
      return;
    }
    setAnswer({ tone: 'told', words: 'Type your address first. Then we can send you a new link.' });
    setNextField('email');
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAnswer(null);
    clearOAuthError();
    if (!strength.valid) {
      setAnswer({ tone: 'wrong', words: `Your password still needs ${missing.join(', ')}.` });
      return;
    }
    setBusy('other');
    const address = validateEmail(email).value;
    const before = readPendingMail();
    const justSent = justSentTo(address);
    try {
      await signUp({ username, email, password, migrateGuestData });
    } catch (err) {
      if (isTrouble(err, 'confirm')) {
        showMail({ email: address, at: justSent ?? Date.now(), again: before?.email === address });
      } else if (isTrouble(err, 'taken')) {
        const free = similarName(username);
        setAnswer({
          tone: 'told',
          words: (
            <>
              This username is taken{before && ', maybe by your first try'}. Please choose another one. How about{' '}
              <button
                type="button"
                className="link-btn"
                onClick={() => {
                  setUsername(free);
                  setAnswer(null);
                  // This button goes away, so the keyboard goes on to the next step.
                  form.current?.querySelector<HTMLButtonElement>('[type="submit"]')?.focus();
                }}
              >
                {free}
              </button>
              ?
            </>
          )
        });
        setNextField('username');
      } else {
        setAnswer(answerTo(err, 'Unable to create account.'));
      }
    } finally {
      setBusy(false);
    }
  };

  const providers = enabledOAuthProviders.length > 0 && (
    <div className="auth-providers">
      {PROVIDER_BUTTONS.filter(({ id }) => enabledOAuthProviders.includes(id)).map(({ id, label, Mark }) => (
        <button
          key={id}
          type="button"
          className="btn btn-lg"
          disabled={Boolean(busy) || oauthBusy !== null}
          onClick={() => void handleOAuthClick(id)}
        >
          <Mark />
          {oauthBusy === id ? 'Redirecting…' : label}
        </button>
      ))}
    </div>
  );
  const isWrong = answer?.tone === 'wrong';
  const answers = {
    wrong: isWrong ? String(answer.words) : oauthError,
    done: answer?.tone === 'done' ? String(answer.words) : null,
    told: answer?.tone === 'told' ? answer.words : null
  };

  return (
    <AnimatePresence>
      {isDialogOpen && (needsUsernameSetup ? (
        // There is no way around this one except signing out, because shared notes need a name.
        <Dialog key="username" title="Choose your username" titleId="authModalHeading" onClose={() => {}}>
          <AuthText {...answers}>People you share notes with see this name.</AuthText>
          <form onSubmit={handleOnboardingSubmit} className="auth-form">
            <UsernameField
              value={onboardingUsername}
              onChange={setOnboardingUsername}
              autoFocus
              wrong={isWrong && !validateUsername(onboardingUsername).valid}
            />
            <button type="submit" disabled={Boolean(busy)} className="btn btn-primary btn-lg">
              {busy ? 'Saving…' : 'Save username'}
            </button>
          </form>
          <p className="auth-foot hint">
            <button type="button" disabled={Boolean(busy)} onClick={() => void signOut('local')} className="link-btn">
              Sign out
            </button>
          </p>
        </Dialog>
      ) : (
        <Dialog
          key="sign-in"
          title={waiting ? 'Check your mail' : isSignUp ? 'Create your account' : mailLink ? 'Almost done' : 'Welcome back'}
          titleId="authModalHeading"
          onClose={close}
          closeLabel="Close"
        >
          {waiting ? (
            <CheckMail
              mail={waiting}
              said={answer?.words}
              busy={busy === 'other' ? false : busy}
              providers={providers}
              // After a reload the password is gone, so there is one more thing to type.
              onSignIn={() => void (password ? enter() : leaveMail('signin'))}
              onSendAgain={() => void sendAgain(waiting.email)}
              onOtherAddress={() => leaveMail('signup')}
              onOwnAccount={() => leaveMail('signin')}
            />
          ) : (
            <>
              <AuthText {...answers}>
                {isCloud ? 'Your notes and reminders on all your devices.' : 'Your notes and reminders, kept apart from other people here.'}
              </AuthText>

              {providers && (
                <>
                  {providers}
                  <div className="auth-or">or with email</div>
                </>
              )}

              <form ref={form} key={isSignUp ? 'up' : 'in'} onSubmit={isSignUp ? handleSignUpSubmit : handleSignInSubmit} className="auth-form">
                {isSignUp ? (
                  <>
                    <UsernameField value={username} onChange={setUsername} wrong={isWrong && !validateUsername(username).valid} />
                    <label className="field-label">
                      Email
                      <input
                        type="email"
                        required
                        autoComplete="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        aria-invalid={isWrong && !validateEmail(email).valid}
                        className="field"
                      />
                    </label>
                  </>
                ) : (
                  <label className="field-label">
                    {isCloud ? 'Email' : 'Username or email'}
                    <input
                      type={isCloud ? 'email' : 'text'}
                      {...AS_TYPED}
                      required
                      autoComplete={isCloud ? 'email' : 'username'}
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      className="field"
                    />
                  </label>
                )}

                <div>
                  <PasswordField
                    label="Password"
                    isNew={isSignUp}
                    value={password}
                    onChange={setPassword}
                    describedBy={isSignUp ? 'passwordRules' : undefined}
                  />
                  {/* Shorter with every rule that is met, instead of a list with check marks. */}
                  {isSignUp && (
                    <p id="passwordRules" className="hint auth-rules" aria-live="polite">
                      {strength.valid ? 'That is a strong password.' : `${password ? 'Still needs' : 'Needs'} ${missing.join(', ')}.`}
                    </p>
                  )}
                </div>

                <label className="auth-check">
                  <input
                    type="checkbox"
                    className="tick"
                    checked={Boolean(migrateGuestData)}
                    onChange={(e) => setTick(e.target.checked)}
                  />
                  <span>
                    Bring the notes and reminders I made before signing in
                    <span className="hint block">Leave this off to see only what is in your account.</span>
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={Boolean(busy) || (isSignUp && !strength.valid)}
                  className="btn btn-primary btn-lg"
                >
                  {isSignUp ? (busy ? 'Creating your account…' : 'Create account') : busy === 'signin' ? 'Signing in…' : 'Sign in'}
                </button>
              </form>

              {!isSignUp && mailLink && mailLink !== 'confirmed' && (
                <div className="auth-ways">
                  <button type="button" aria-disabled={Boolean(busy)} onClick={sendNewLink} className="btn btn-ghost">
                    {busy === 'resend' ? 'Sending…' : 'Send me a new link'}
                  </button>
                </div>
              )}

              <p className="auth-foot hint">
                {isSignUp ? 'Already have an account?' : 'New here?'}{' '}
                <button
                  type="button"
                  className="link-btn"
                  onClick={() => {
                    clearOAuthError();
                    startAnew(isSignUp ? 'signin' : 'signup');
                  }}
                >
                  {isSignUp ? 'Sign in' : 'Create an account'}
                </button>
              </p>
              <p className="auth-foot hint">
                {isCloud
                  ? 'Your work is saved online so it can sync. It is not end-to-end encrypted unless you turn that on in Settings.'
                  : 'This account is kept on this computer, encrypted with your password.'}{' '}
                <a href="/privacy" target="_blank" rel="noopener noreferrer" className="link-btn">
                  Privacy Policy
                </a>
              </p>
            </>
          )}
        </Dialog>
      ))}
    </AnimatePresence>
  );
}
