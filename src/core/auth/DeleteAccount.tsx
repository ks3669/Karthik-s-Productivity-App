import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Trash2 } from 'lucide-react';
import { runExport } from '../export/runExport';
import { useAuth } from './AuthContext';
import { DeletionError, getIdentityMethods, type IdentityMethod } from './accountDeletion';
import './deleteAccount.css';

const PROVIDERS = { google: 'Google', azure: 'Microsoft' } as const;
const plain = (name: string) => name.trim().replace(/^@/, '').toLowerCase();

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
      setError(reason instanceof Error ? reason.message : 'Something went wrong. Nothing was deleted.');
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
    const name = await runExport('all', format).catch(() => {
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
    <h2 ref={headingRef} tabIndex={-1} className="settings-card-title flex items-center gap-2">
      <Trash2 size={17} aria-hidden="true" /> Delete my account
    </h2>
  );
  if (step === 'closed') {
    return (
      <section className="delete-account" aria-label="Delete my account">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <div>
            {heading}
            <p className="settings-card-sub mb-0">
              {locked ? 'If you can no longer unlock your vault, you can still delete the account.'
                : 'See what will be deleted before you decide.'}
            </p>
          </div>
          <button ref={openerRef} type="button" className="doc-tool-btn" onClick={() => setOpen(true)}>Delete my account…</button>
        </div>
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
        <li><strong>Notes you own and shared disappear for everyone you shared them with.</strong></li>
        <li>Lines you typed in other people’s notes stay there, without a link to you. The owner may see one
          notice with your username, which is deleted once they have read it.</li>
        <li>Your sign-in, email address and username are deleted. Changes that were not uploaded yet are lost.</li>
      </ul>
      {locked ? (
        <p>Your vault is locked, so a backup is not possible here. To make one, unlock your vault first.</p>
      ) : (
        <div className="delete-account-row">
          <button type="button" className="doc-tool-btn" disabled={busy} onClick={() => void download('md')}>
            Download backup to read (.md)
          </button>
          <button type="button" className="doc-tool-btn" disabled={busy} onClick={() => void download('json')}>
            Download backup (.json)
          </button>
          <small role="status">{backup || 'A backup holds your notes and reminders, without the Recycle Bin or notes shared with you.'}</small>
        </div>
      )}
      {error && <p className="e2ee-error" role="alert">{error}</p>}

      {identityConfirmed ? (
        <form onSubmit={deleteForever}>
          <label>
            <span>To delete this account, type your username: <strong>{user.username}</strong></span>
            <input className="auth-input" value={typed} onChange={(event) => setTyped(event.target.value)}
              autoFocus required disabled={busy} autoComplete="off" autoCapitalize="none" spellCheck={false} />
          </label>
          <div className="delete-account-row">
            <button type="submit" className="delete-account-final" disabled={busy}>
              {busy ? 'Deleting…' : 'Delete forever'}
            </button>
            <button type="button" className="doc-tool-btn" disabled={busy} onClick={close}>Cancel</button>
          </div>
        </form>
      ) : methods ? (
        <form onSubmit={signInWithPassword}>
          <p>First, sign in again so we know it is you. Nothing is deleted yet.</p>
          {methods.includes('password') && (
            <label>
              <span>Password for {user.email}</span>
              <input className="auth-input" type="password" value={password} autoFocus required disabled={busy}
                autoComplete="current-password" onChange={(event) => setPassword(event.target.value)} />
            </label>
          )}
          <div className="delete-account-row">
            {methods.includes('password') && (
              <button type="submit" className="doc-tool-btn" disabled={busy}>
                {busy ? 'Checking…' : 'Confirm it is me'}
              </button>
            )}
            {(['google', 'azure'] as const).filter((name) => methods.includes(name)).map((name) => (
              <button key={name} type="button" className="doc-tool-btn" disabled={busy}
                onClick={() => void run(() => confirmIdentityWith(name))}>
                Continue with {PROVIDERS[name]}
              </button>
            ))}
            <button type="button" className="doc-tool-btn" disabled={busy} onClick={close}>Cancel</button>
          </div>
        </form>
      ) : (
        <div className="delete-account-row">
          <button type="button" className="doc-tool-btn" onClick={() => { setError(''); setMethods(getIdentityMethods()); }}>
            Continue
          </button>
          <button type="button" className="doc-tool-btn" onClick={close}>Keep my account</button>
        </div>
      )}
    </section>
  );
}
