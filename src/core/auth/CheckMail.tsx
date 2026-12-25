import { useEffect, useReducer, type ReactNode } from 'react';
import { pauseLeft, type PendingMail } from './pendingMail';

const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

interface CheckMailProps {
  mail: PendingMail;
  /** What became of the last press. */
  said: ReactNode;
  busy: false | 'signin' | 'resend';
  /** Google and Microsoft, where the site has them. */
  providers: ReactNode;
  onSignIn: () => void;
  onSendAgain: () => void;
  onOtherAddress: () => void;
  onOwnAccount: () => void;
}

/**
 * The account waits for its address to be confirmed. The mail may take a while or never come, so every
 * other way on stands here too. What it says is the same for every address.
 */
export function CheckMail({ mail, said, busy, providers, onSignIn, onSendAgain, onOtherAddress, onOwnAccount }: CheckMailProps) {
  const left = pauseLeft(mail.at);
  const [, lookAgain] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    if (left <= 0) return;
    const timer = window.setTimeout(lookAgain, left);
    return () => window.clearTimeout(timer);
  });

  return (
    <>
      <p id="checkMailText" className="dialog-text auth-mail">
        {mail.at === null ? (
          <><strong>{mail.email}</strong> is not confirmed yet. Press the link in our mail, then sign in here.</>
        ) : (
          <>We sent a {mail.again && 'new '}link to <strong>{mail.email}</strong> at {clock(mail.at)}. Press it, then sign in here.</>
        )}{' '}
        It can take a few minutes. Look into spam too.
        {mail.again && ' The password from your first try counts.'}
      </p>

      <div className="auth-form">
        {/* The form is gone, so the keyboard goes on to the next step, and its words are read out with it.
            Never quite switched off, here and below: the keyboard would lose its place. */}
        <button
          type="button"
          autoFocus
          aria-describedby="checkMailText"
          aria-disabled={Boolean(busy)}
          onClick={() => {
            if (!busy) onSignIn();
          }}
          className="btn btn-primary btn-lg"
        >
          {busy === 'signin' ? 'Signing in…' : 'Sign in'}
        </button>
      </div>
      <p role="status" className="hint auth-said">
        {said || (left > 0 && 'You can send it again after a minute.')}
      </p>
      <div className="auth-ways">
        <button
          type="button"
          aria-disabled={Boolean(busy) || left > 0}
          onClick={() => {
            if (!busy && pauseLeft(mail.at) <= 0) onSendAgain();
          }}
          className="btn btn-ghost"
        >
          {busy === 'resend' ? 'Sending…' : 'Send it again'}
        </button>
        <button type="button" disabled={Boolean(busy)} onClick={onOtherAddress} className="btn btn-ghost">
          Use another address
        </button>
      </div>

      {providers && (
        <>
          <div className="auth-or">or</div>
          {providers}
        </>
      )}

      <p className="auth-foot hint">
        Do you have an account with this address already? Then no mail comes.{' '}
        <button type="button" disabled={Boolean(busy)} onClick={onOwnAccount} className="link-btn">
          Sign in instead
        </button>
        .
      </p>
    </>
  );
}
