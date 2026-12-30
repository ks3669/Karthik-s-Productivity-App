import { useState, type FormEventHandler, type RefObject } from 'react';
import { AS_TYPED } from './asTyped';
import { CalledField } from './CalledField';
import { evaluatePasswordStrength, validateEmail, validateUsername } from './crypto';
import { movesTo, type GuestWork } from './guestWork';
import type { MailLink } from './mailLink';
import { PasswordField } from './PasswordField';
import { UsernameField } from './UsernameField';

const PASSWORD_RULES = [
  ['minLength', '8 characters'],
  ['hasUpper', 'a capital letter'],
  ['hasLower', 'a small letter'],
  ['hasNumber', 'a number'],
  ['hasSymbol', 'a symbol like ! or #']
] as const;

export type Busy = false | 'signin' | 'resend' | 'other';

/** Keep the fields mounted in AuthModal while the form is replaced by the mail prompt. */
export function useAuthFields(isSignUp: boolean, waitingEmail?: string) {
  const [called, setCalled] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [tick, setTick] = useState<GuestWork>(false);
  const strength = evaluatePasswordStrength(password);
  const missing = PASSWORD_RULES.filter(([rule]) => !strength.rules[rule]).map(([, words]) => words);
  // A remembered tick is on only as long as the window is about its address.
  const migrateGuestData = movesTo(tick, waitingEmail ?? (isSignUp ? email : identifier)) && tick;
  return {
    called, setCalled, username, setUsername, email, setEmail, identifier, setIdentifier, password, setPassword,
    setTick, migrateGuestData, validPassword: strength.valid, missing
  };
}

interface FormState {
  busy: Busy;
  isCloud: boolean;
  isSignUp: boolean;
}

interface AuthFormProps extends FormState {
  form: RefObject<HTMLFormElement | null>;
  isWrong: boolean;
  fields: ReturnType<typeof useAuthFields>;
  onSubmit: FormEventHandler<HTMLFormElement>;
}

export function AuthForm({ form, isSignUp, isCloud, isWrong, fields, busy, onSubmit }: AuthFormProps) {
  const {
    called, setCalled, username, setUsername, email, setEmail, identifier, setIdentifier, password, setPassword,
    validPassword, missing, migrateGuestData, setTick
  } = fields;
  return (
    <form ref={form} key={isSignUp ? 'up' : 'in'} onSubmit={onSubmit} className="auth-form">
      {isSignUp ? (
        <>
          <CalledField value={called} onChange={setCalled} />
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
            {validPassword ? 'That is a strong password.' : `${password ? 'Still needs' : 'Needs'} ${missing.join(', ')}.`}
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
        disabled={Boolean(busy) || (isSignUp && !validPassword)}
        className="btn btn-primary btn-lg"
      >
        {isSignUp ? (busy ? 'Creating your account…' : 'Create account') : busy === 'signin' ? 'Signing in…' : 'Sign in'}
      </button>
    </form>
  );
}

interface FooterProps extends FormState {
  mailLink: MailLink | null;
  sendNewLink: () => void;
  onSwitch: () => void;
}

export function AuthFooter({ isCloud, isSignUp, busy, mailLink, sendNewLink, onSwitch }: FooterProps) {
  return (
    <>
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
          onClick={onSwitch}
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
  );
}
