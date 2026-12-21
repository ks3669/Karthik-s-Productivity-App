import { useEffect, useRef, useState } from 'react';
import { Check, Eye, EyeOff, Lock, Shield, X } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import { useFocusTrap } from '../ui/useFocusTrap';
import { useAuth } from './AuthContext';
import { evaluatePasswordStrength } from './crypto';

export function AuthModal() {
  const {
    modalOpen,
    modalTab,
    providerName,
    closeAuthModal,
    openAuthModal,
    signIn,
    signUp
  } = useAuth();

  const cardRef = useRef<HTMLDivElement | null>(null);
  const backdropPressedRef = useRef(false);
  useFocusTrap(cardRef, modalOpen);

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [migrateGuestData, setMigrateGuestData] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!modalOpen) return;
    setErrorMsg(null);
    setPassword('');
    setMigrateGuestData(false);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeAuthModal();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [modalOpen, modalTab, closeAuthModal]);

  const strength = evaluatePasswordStrength(password);

  const handleSignInSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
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
      {modalOpen && (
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
            if (startedOnBackdrop && e.target === e.currentTarget) {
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

            {errorMsg && (
              <div className="auth-error-banner" role="alert">
                {errorMsg}
              </div>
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
                    <span className="block text-[0.72rem] opacity-75 font-normal">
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
                    <span className="block text-[0.72rem] opacity-75 font-normal">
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
                  ? 'Sessions use HttpOnly refresh cookies over HTTPS with Postgres Row-Level Security (not end-to-end encryption).'
                  : 'Shared Local Vault: Salted PBKDF2-SHA256 (150k rounds) + AES-256-GCM encryption across local browsers.'}
              </span>
            </div>
          </m.div>
        </m.div>
      )}
    </AnimatePresence>
  );
}
