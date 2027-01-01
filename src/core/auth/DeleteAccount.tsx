import { useEffect, useRef, useState, type FormEvent } from 'react';
import { AS_TYPED } from './asTyped';
import { useAuth } from './AuthContext';
import { AuthText } from './AuthText';
import { DeletionError, getIdentityMethods, type IdentityMethod } from './accountDeletion';
import './auth.css';

const PROVIDERS = { google: 'Google', azure: 'Microsoft' } as const;
const plain = (name: string) => name.trim().replace(/^@/, '').toLowerCase();

/** This screen can be the first one, for a vault that is locked. So only the button loads the export. */
async function makeBackup(format: 'json' | 'md'): Promise<string> {
  const { runExport } = await import('../export/runExport');
  return (await runExport('all', format)).name;
}

/**
 * Explains what deletion does, checks who is asking, then deletes. `locked` is for a vault
 * that cannot be opened, where there is nothing readable to download.
 */
export function DeleteAccount({ locked = false }: { locked?: boolean }) {
  const { user, identityConfirmed, confirmIdentity, confirmIdentityWith, cancelDeletion, deleteAccount } = useAuth();
  const [open, setOpen] = useState(false);
  const [methods, setMethods] = useState<IdentityMethod[] | null>(null);
  const [password, setPassword] = useState('');
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [backup, setBackup] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const step = identityConfirmed ? 'type' : !open ? 'closed' : methods ? 'sign-in' : 'read';
  const shownStep = useRef(step);
  // Each step removes the button that was pressed, so keyboard and screen reader users need a new
  // place to continue from. A step with a text box moves there by itself.
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    if (step === 'closed') openerRef.current?.focus();
    else if (step === 'read' || (step === 'sign-in' && !methods?.includes('password'))) headingRef.current?.focus();
  }, [step, methods]);
  if (user?.provider !== 'supabase') return null;

  async function run(work: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (reason) {
      if (reason instanceof DeletionError && reason.signInAgain) {
        cancelDeletion();
        setOpen(true); // After returning from Google, only the confirmed sign-in kept it open.
        setMethods(getIdentityMethods());
      }
      // Without a connection a browser only says "Failed to fetch". The last step has its own words for
      // that, because there the account may be gone already.
      if (reason instanceof TypeError && !identityConfirmed) {
        setError('Could not reach your account. Nothing was deleted. Check your connection and try again.');
      } else {
        setError(reason instanceof Error ? reason.message : 'Something went wrong. Nothing was deleted.');
      }
    } finally {
      setBusy(false);
    }
  }

  function close() {
    cancelDeletion();
    setOpen(false);
    setMethods(null);
    setPassword('');
    setTyped('');
    setError('');
    setBackup('');
  }

  const download = (format: 'json' | 'md') => run(async () => {
    const name = await makeBackup(format).catch(() => {
      throw new Error('The backup could not be made. Nothing was deleted. Try again.');
    });
    setBackup(`Downloaded ${name}. Check that you can open it.`);
  });

  const signInWithPassword = (event: FormEvent) => {
    event.preventDefault();
    void run(async () => {
      await confirmIdentity(password);
      setPassword('');
    });
  };

  const deleteForever = (event: FormEvent) => {
    event.preventDefault();
    if (plain(typed) !== plain(user.username)) {
      setError(`That does not match your username, @${user.username}. Nothing was deleted.`);
      return;
    }
    void run(deleteAccount);
  };

  const heading = (
    <h2 ref={headingRef} tabIndex={-1}>Delete my account</h2>
  );
  if (step === 'closed') {
    return (
      <section className="delete-account delete-account-closed" aria-label="Delete my account">
        <div>
          {heading}
          <p className="hint">
            {locked ? 'If you can no longer unlock your vault, you can still delete the account.'
              : 'See what will be deleted before you decide.'}
          </p>
        </div>
        <button ref={openerRef} type="button" className="btn" onClick={() => setOpen(true)}>Delete my account…</button>
      </section>
    );
  }

  return (
    <section className="delete-account" aria-label="Delete my account">
      {heading}
      <p><strong>This is immediate and cannot be undone.</strong> We cannot bring anything back.</p>
      <ul>
        <li>Your notes, reminders, Recycle Bin, timer history, settings and picture are deleted.
          Your other devices close the account or sign you out the next time they connect.</li>
        <li>Your bank statements in Finance are only on this device, and they are deleted here too.</li>
        <li><strong>Notes you own and shared disappear for everyone you shared them with.</strong></li>
        <li>Lines you typed in other people’s notes stay there, without a link to you. The owner may see one
          notice with your username, which is deleted once they have read it.</li>
        <li>Your sign-in, email address, username and the name we call you are deleted. Changes that were not uploaded yet are lost.</li>
      </ul>
      {!locked && (
        <div className="delete-account-row">
          <button type="button" className="btn" disabled={busy} onClick={() => void download('md')}>
            Download backup to read (.md)
          </button>
          <button type="button" className="btn" disabled={busy} onClick={() => void download('json')}>
            Download backup (.json)
          </button>
        </div>
      )}
      {/* Right above every step, where an answer is seen. */}
      <AuthText wrong={error} done={backup}>
        {locked ? 'Your vault is locked, so a backup is not possible here. To make one, unlock your vault first.'
          : 'A backup holds your notes and reminders, without the Recycle Bin or notes shared with you. It does not hold statements. Export those on the Finance page first.'}
      </AuthText>

      {identityConfirmed ? (
        <form onSubmit={deleteForever}>
          <label className="field-label">
            <span className="font-normal">To delete this account, type your username: <strong>{user.username}</strong></span>
            <input className="field" value={typed} onChange={(event) => setTyped(event.target.value)}
              {...AS_TYPED} autoFocus required disabled={busy} autoComplete="off" />
          </label>
          <div className="delete-account-row">
            <button type="submit" className="btn btn-danger" disabled={busy}>
              {busy ? 'Deleting…' : 'Delete forever'}
            </button>
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={close}>Cancel</button>
          </div>
        </form>
      ) : methods ? (
        <form onSubmit={signInWithPassword}>
          <p>First, sign in again so we know it is you. Nothing is deleted yet.</p>
          {methods.includes('password') && (
            <label className="field-label">
              <span className="font-normal">Password for {user.email}</span>
              <input className="field" type="password" {...AS_TYPED} value={password} autoFocus required disabled={busy}
                autoComplete="current-password" onChange={(event) => setPassword(event.target.value)} />
            </label>
          )}
          <div className="delete-account-row">
            {methods.includes('password') && (
              <button type="submit" className="btn" disabled={busy}>
                {busy ? 'Checking…' : 'Confirm it is me'}
              </button>
            )}
            {(['google', 'azure'] as const).filter((name) => methods.includes(name)).map((name) => (
              <button key={name} type="button" className="btn" disabled={busy}
                onClick={() => void run(() => confirmIdentityWith(name))}>
                Continue with {PROVIDERS[name]}
              </button>
            ))}
            <button type="button" className="btn btn-ghost" disabled={busy} onClick={close}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="delete-account-row">
          <button type="button" className="btn" onClick={() => { setError(''); setMethods(getIdentityMethods()); }}>
            Continue
          </button>
          <button type="button" className="btn btn-ghost" onClick={close}>Keep my account</button>
        </div>
      )}
    </section>
  );
}
