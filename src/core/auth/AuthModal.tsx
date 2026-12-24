import { useEffect, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { Dialog } from '../ui/Dialog';
import { AS_TYPED } from './asTyped';
import { useAuth } from './AuthContext';
import { AuthText } from './AuthText';
import { evaluatePasswordStrength, validateEmail, validateUsername } from './crypto';
import { getEnabledOAuthProviders, type OAuthProviderId } from './oauthClient';
import { PasswordField } from './PasswordField';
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

/** Without a connection a browser only says "Failed to fetch" or "Load failed". */
function reasonOf(error: unknown, otherwise: string): string {
  if (error instanceof TypeError) return 'Could not reach the sign-in service. Check your connection and try again.';
  return error instanceof Error ? error.message : otherwise;
}

export function AuthModal() {
  const {
    status,
    user,
    modalOpen,
    modalTab,
    providerName,
    oauthError,
    clearOAuthError,
    closeAuthModal,
    openAuthModal,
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
  const [migrateGuestData, setMigrateGuestData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<OAuthProviderId | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // The account is made, but the address has to be confirmed first. What is left to do is signing in,
  // so the window goes over to that side and keeps what was typed.
  const [created, setCreated] = useState<string | null>(null);
  const isSignUp = modalTab === 'signup' && !created;
  const enabledOAuthProviders = isCloud ? getEnabledOAuthProviders() : [];

  useEffect(() => {
    if (!isDialogOpen) return;
    setErrorMsg(null);
    setCreated(null);
    setPassword('');
    setMigrateGuestData(false);
    setOauthBusy(null);
    if (needsUsernameSetup) setOnboardingUsername('');
  }, [isDialogOpen, needsUsernameSetup, modalTab]);

  const handleOnboardingSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    const check = validateUsername(onboardingUsername);
    if (!check.valid) {
      setErrorMsg(check.error || 'Please enter a valid username.');
      return;
    }
    setBusy(true);
    try {
      await completeUsernameSetup(check.value);
    } catch (err) {
      setErrorMsg(reasonOf(err, 'Unable to save username.'));
    } finally {
      setBusy(false);
    }
  };

  const strength = evaluatePasswordStrength(password);
  const missing = PASSWORD_RULES.filter(([rule]) => !strength.rules[rule]).map(([, words]) => words);

  const handleOAuthClick = async (provider: OAuthProviderId) => {
    setErrorMsg(null);
    clearOAuthError();
    setOauthBusy(provider);
    try {
      await startOAuth(provider, { migrateGuestData });
    } catch (err) {
      setErrorMsg(reasonOf(err, 'Unable to start sign-in. Please try again.'));
      setOauthBusy(null);
    }
  };

  const displayedError = errorMsg || oauthError;

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    clearOAuthError();
    setBusy(true);
    try {
      await signIn({ identifier, password, migrateGuestData });
    } catch (err) {
      setErrorMsg(reasonOf(err, 'Unable to sign in.'));
    } finally {
      setBusy(false);
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    clearOAuthError();
    if (!strength.valid) {
      setErrorMsg(`Your password still needs ${missing.join(', ')}.`);
      return;
    }
    setBusy(true);
    try {
      await signUp({ username, email, password, migrateGuestData });
    } catch (err) {
      const reason = reasonOf(err, 'Unable to create account.');
      if (reason.startsWith('Account created.')) {
        setIdentifier(email);
        setCreated(reason);
      } else {
        setErrorMsg(reason);
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {isDialogOpen && (needsUsernameSetup ? (
        // There is no way around this one except signing out, because shared notes need a name.
        <Dialog key="username" title="Choose your username" titleId="authModalHeading" onClose={() => {}}>
          <AuthText wrong={displayedError}>People you share notes with see this name.</AuthText>
          <form onSubmit={handleOnboardingSubmit} className="auth-form">
            <UsernameField
              value={onboardingUsername}
              onChange={setOnboardingUsername}
              autoFocus
              wrong={Boolean(errorMsg) && !validateUsername(onboardingUsername).valid}
            />
            <button type="submit" disabled={busy} className="btn btn-primary btn-lg">
              {busy ? 'Saving…' : 'Save username'}
            </button>
          </form>
          <p className="auth-foot hint">
            <button type="button" disabled={busy} onClick={() => void signOut('local')} className="link-btn">
              Sign out
            </button>
          </p>
        </Dialog>
      ) : (
        <Dialog
          key="sign-in"
          title={isSignUp ? 'Create your account' : created ? 'Almost done' : 'Welcome back'}
          titleId="authModalHeading"
          onClose={closeAuthModal}
          closeLabel="Close"
        >
          <AuthText wrong={displayedError} done={created}>
            {isCloud ? 'Your notes and reminders on all your devices.' : 'Your notes and reminders, kept apart from other people here.'}
          </AuthText>

          {enabledOAuthProviders.length > 0 && (
            <>
              <div className="auth-providers">
                {PROVIDER_BUTTONS.filter(({ id }) => enabledOAuthProviders.includes(id)).map(({ id, label, Mark }) => (
                  <button
                    key={id}
                    type="button"
                    className="btn btn-lg"
                    disabled={busy || oauthBusy !== null}
                    onClick={() => void handleOAuthClick(id)}
                  >
                    <Mark />
                    {oauthBusy === id ? 'Redirecting…' : label}
                  </button>
                ))}
              </div>
              <div className="auth-or">or with email</div>
            </>
          )}

          <form key={isSignUp ? 'up' : 'in'} onSubmit={isSignUp ? handleSignUpSubmit : handleSignInSubmit} className="auth-form">
            {isSignUp ? (
              <>
                <UsernameField value={username} onChange={setUsername} wrong={Boolean(errorMsg) && !validateUsername(username).valid} />
                <label className="field-label">
                  Email
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    aria-invalid={Boolean(errorMsg) && !validateEmail(email).valid}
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
                checked={migrateGuestData}
                onChange={(e) => setMigrateGuestData(e.target.checked)}
              />
              <span>
                Bring the notes and reminders I made before signing in
                <span className="hint block">Leave this off to see only what is in your account.</span>
              </span>
            </label>

            {/* The button of the other side is gone, so the keyboard goes on to the next step. */}
            <button
              type="submit"
              autoFocus={Boolean(created)}
              disabled={busy || (isSignUp && !strength.valid)}
              className="btn btn-primary btn-lg"
            >
              {isSignUp ? (busy ? 'Creating your account…' : 'Create account') : busy ? 'Signing in…' : 'Sign in'}
            </button>
          </form>

          <p className="auth-foot hint">
            {isSignUp ? 'Already have an account?' : 'New here?'}{' '}
            <button
              type="button"
              className="link-btn"
              onClick={() => {
                setCreated(null);
                openAuthModal(isSignUp ? 'signin' : 'signup');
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
        </Dialog>
      ))}
    </AnimatePresence>
  );
}
