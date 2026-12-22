import { useEffect, useRef, useState } from 'react';
import { Check, Eye, EyeOff, Lock, Shield, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { useFocusTrap } from '../ui/useFocusTrap';
import { useAuth } from './AuthContext';
import { evaluatePasswordStrength, validateUsername } from './crypto';
import { getEnabledOAuthProviders, type OAuthProviderId } from './oauthClient';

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

  const cardRef = useRef<HTMLDivElement | null>(null);
  const backdropPressedRef = useRef(false);
  useFocusTrap(cardRef, isDialogOpen);

  const [username, setUsername] = useState('');
  const [onboardingUsername, setOnboardingUsername] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [migrateGuestData, setMigrateGuestData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [oauthBusy, setOauthBusy] = useState<OAuthProviderId | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const enabledOAuthProviders =
    providerName === 'supabase' ? getEnabledOAuthProviders() : [];

  useEffect(() => {
    if (!isDialogOpen) return;
    setErrorMsg(null);
    setPassword('');
    setMigrateGuestData(false);
    setOauthBusy(null);
    if (needsUsernameSetup) {
      setOnboardingUsername('');
      return;
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAuthModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isDialogOpen, needsUsernameSetup, modalTab, closeAuthModal]);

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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save username.');
    } finally {
      setBusy(false);
    }
  };

  const strength = evaluatePasswordStrength(password);

  const handleOAuthClick = async (provider: OAuthProviderId) => {
    setErrorMsg(null);
    clearOAuthError();
    setOauthBusy(provider);
    try {
      await startOAuth(provider, { migrateGuestData });
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Unable to start sign-in. Please try again.'
      );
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
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setBusy(false);
    }
  };

  const handleSignUpSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    clearOAuthError();
    if (!strength.valid) {
      setErrorMsg('Please satisfy all 5 strong password requirements below.');
      return;
    }
    setBusy(true);
    try {
      await signUp({ username, email, password, migrateGuestData });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AnimatePresence>
      {isDialogOpen && (
        <m.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.14 }}
          className="rem-modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-labelledby="authModalHeading"
          onPointerDown={(e) => {
            backdropPressedRef.current = e.target === e.currentTarget;
          }}
          onClick={(e) => {
            const startedOnBackdrop = backdropPressedRef.current;
            backdropPressedRef.current = false;
            if (!needsUsernameSetup && startedOnBackdrop && e.target === e.currentTarget) {
              closeAuthModal();
            }
          }}
        >
          <m.div
            ref={cardRef}
            initial={{ opacity: 0, scale: 0.96, y: 8 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 8 }}
            transition={{ duration: 0.16, ease: 'easeOut' }}
            className="auth-modal-card"
            onClick={(e) => e.stopPropagation()}
          >
            {needsUsernameSetup ? (
              <>
                <div className="mb-4">
                  <h2 id="authModalHeading" className="auth-modal-title">
                    Choose your username
                  </h2>
                  <p className="auth-modal-sub">
                    Pick a unique handle for your account and shared notes.
                  </p>
                </div>

                {displayedError && (
                  <div className="auth-error-banner" role="alert">
                    {displayedError}
                  </div>
                )}

                <form onSubmit={handleOnboardingSubmit} className="auth-form">
                  <label className="auth-field-label">
                    <span>Username</span>
                    <input
                      type="text"
                      required
                      autoFocus
                      autoComplete="username"
                      value={onboardingUsername}
                      onChange={(e) => setOnboardingUsername(e.target.value)}
                      placeholder="alex_dev"
                      className="auth-input"
                    />
                    <span className="text-[0.72rem] opacity-75 font-normal">
                      3–24 characters: letters, numbers, underscores, hyphens, or dots.
                    </span>
                  </label>

                  <button type="submit" disabled={busy} className="auth-submit-btn">
                    <Shield size={14} aria-hidden="true" />
                    <span>{busy ? 'Saving...' : 'Save Username'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void signOut('local')}
                    className="auth-oauth-btn"
                  >
                    Sign Out
                  </button>
                </form>
              </>
            ) : (
            <>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div>
                <h2 id="authModalHeading" className="auth-modal-title">
                  {modalTab === 'signin' ? 'Welcome back' : 'Create your account'}
                </h2>
                <p className="auth-modal-sub">
                  {modalTab === 'signin'
                    ? providerName === 'supabase'
                      ? 'Sign in to sync your personal workspace across devices.'
                      : 'Sign in to unlock your local vault.'
                    : 'Keep your notes, reminders, and focus stats isolated to your account.'}
                </p>
              </div>
              <button
                type="button"
                aria-label="Close authentication modal"
                onClick={closeAuthModal}
                className="auth-close-btn"
              >
                <X size={16} aria-hidden="true" />
              </button>
            </div>

            <div className="auth-tabs" role="tablist" aria-label="Account mode">
              <button
                type="button"
                role="tab"
                aria-selected={modalTab === 'signin'}
                onClick={() => openAuthModal('signin')}
                className={`auth-tab-btn${modalTab === 'signin' ? ' active' : ''}`}
              >
                Sign In
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={modalTab === 'signup'}
                onClick={() => openAuthModal('signup')}
                className={`auth-tab-btn${modalTab === 'signup' ? ' active' : ''}`}
              >
                Sign Up
              </button>
            </div>

            {displayedError && (
              <div className="auth-error-banner" role="alert">
                {displayedError}
              </div>
            )}

            {enabledOAuthProviders.length > 0 && (
              <>
                <div className="auth-oauth-group">
                  {enabledOAuthProviders.includes('google') && (
                    <button
                      type="button"
                      className="auth-oauth-btn"
                      disabled={busy || oauthBusy !== null}
                      onClick={() => void handleOAuthClick('google')}
                    >
                      <GoogleMark />
                      <span>
                        {oauthBusy === 'google' ? 'Redirecting...' : 'Continue with Google'}
                      </span>
                    </button>
                  )}
                  {enabledOAuthProviders.includes('azure') && (
                    <button
                      type="button"
                      className="auth-oauth-btn"
                      disabled={busy || oauthBusy !== null}
                      onClick={() => void handleOAuthClick('azure')}
                    >
                      <MicrosoftMark />
                      <span>
                        {oauthBusy === 'azure' ? 'Redirecting...' : 'Continue with Microsoft'}
                      </span>
                    </button>
                  )}
                </div>
                <div className="auth-oauth-divider" role="presentation">
                  <span>or continue with email</span>
                </div>
              </>
            )}

            {modalTab === 'signin' ? (
              <form onSubmit={handleSignInSubmit} className="auth-form">
                <label className="auth-field-label">
                  <span>{providerName === 'supabase' ? 'Email' : 'Username or Email'}</span>
                  <input
                    type={providerName === 'supabase' ? 'email' : 'text'}
                    required
                    autoComplete={providerName === 'supabase' ? 'email' : 'username'}
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={
                      providerName === 'supabase'
                        ? 'alex@example.com'
                        : 'alex or alex@example.com'
                    }
                    className="auth-input"
                  />
                </label>

                <label className="auth-field-label">
                  <span>Password</span>
                  <div className="auth-password-wrap">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="current-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter your password"
                      className="auth-input pr-10"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((v) => !v)}
                      className="auth-eye-btn"
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </label>

                <label className="auth-checkbox-row">
                  <input
                    type="checkbox"
                    checked={migrateGuestData}
                    onChange={(e) => setMigrateGuestData(e.target.checked)}
                  />
                  <span>
                    Import notes &amp; reminders you created before signing in
                    <span className="auth-checkbox-sub">
                      Off by default — leave unchecked to load only your saved account.
                    </span>
                  </span>
                </label>

                <button type="submit" disabled={busy} className="auth-submit-btn">
                  <Lock size={14} aria-hidden="true" />
                  <span>{busy ? 'Verifying...' : 'Sign In'}</span>
                </button>
              </form>
            ) : (
              <form onSubmit={handleSignUpSubmit} className="auth-form">
                <label className="auth-field-label">
                  <span>Username</span>
                  <input
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="alex_dev"
                    className="auth-input"
                  />
                </label>

                <label className="auth-field-label">
                  <span>Email</span>
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="alex@example.com"
                    className="auth-input"
                  />
                </label>

                <label className="auth-field-label">
                  <span>Strong Password</span>
                  <div className="auth-password-wrap">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      autoComplete="new-password"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="At least 8 chars, mixed case, number & symbol"
                      className="auth-input pr-10"
                    />
                    <button
                      type="button"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      onClick={() => setShowPassword((v) => !v)}
                      className="auth-eye-btn"
                    >
                      {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                    </button>
                  </div>
                </label>

                {/* Live Password Strength Indicator */}
                <div className="auth-strength-box">
                  <div className="flex items-center justify-between text-[0.74rem] font-semibold mb-1.5">
                    <span>Password Strength</span>
                    <span className={`auth-strength-label score-${strength.score}`}>
                      {strength.label}
                    </span>
                  </div>
                  <div className="auth-strength-bars" aria-hidden="true">
                    {[1, 2, 3, 4, 5].map((step) => (
                      <span
                        key={step}
                        className={`auth-strength-bar${strength.score >= step ? ` filled score-${strength.score}` : ''}`}
                      />
                    ))}
                  </div>
                  <ul className="auth-rule-grid">
                    {(
                      [
                        ['minLength', '8+ characters'],
                        ['hasUpper', 'Uppercase (A-Z)'],
                        ['hasLower', 'Lowercase (a-z)'],
                        ['hasNumber', 'Number (0-9)'],
                        ['hasSymbol', 'Symbol (!@#$...)']
                      ] as const
                    ).map(([key, label]) => {
                      const ok = strength.rules[key];
                      return (
                        <li key={key} className={`auth-rule-item${ok ? ' met' : ''}`}>
                          <Check size={11} aria-hidden="true" />
                          <span>{label}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>

                <label className="auth-checkbox-row">
                  <input
                    type="checkbox"
                    checked={migrateGuestData}
                    onChange={(e) => setMigrateGuestData(e.target.checked)}
                  />
                  <span>
                    Import notes &amp; reminders you created before signing in
                    <span className="auth-checkbox-sub">
                      Off by default — leave unchecked to start with a clean account.
                    </span>
                  </span>
                </label>

                <button
                  type="submit"
                  disabled={busy || !strength.valid}
                  className="auth-submit-btn"
                >
                  <Shield size={14} aria-hidden="true" />
                  <span>
                    {busy
                      ? providerName === 'supabase'
                        ? 'Creating Account...'
                        : 'Encrypting Vault...'
                      : providerName === 'supabase'
                        ? 'Create Account'
                        : 'Create Encrypted Account'}
                  </span>
                </button>
              </form>
            )}

            <div className="auth-security-footer">
              <Shield size={12} className="shrink-0" aria-hidden="true" />
              <span>
                {providerName === 'supabase'
                  ? 'Sessions use HttpOnly refresh cookies over HTTPS with Postgres Row-Level Security (not end-to-end encryption). '
                  : 'Shared Local Vault: Salted PBKDF2-SHA256 (150k rounds) + AES-256-GCM encryption across local browsers. '}
                <a href="/privacy" target="_blank" rel="noopener noreferrer">
                  Privacy Policy
                </a>
              </span>
            </div>
            </>
            )}
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
