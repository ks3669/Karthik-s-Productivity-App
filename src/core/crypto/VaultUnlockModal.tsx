import { Fragment, lazy, Suspense, type ReactNode, useEffect, useState, useSyncExternalStore } from 'react';
import { AccountNotice } from '../auth/AccountNotice';
import { AS_TYPED } from '../auth/asTyped';
import { useAuth } from '../auth/AuthContext';
import { AuthText } from '../auth/AuthText';
import { reasonOf } from '../auth/reasonOf';
import {
  syncUserWorkspaceNow,
  uploadKeyringSlotUpdate
} from '../storage/localStore';
import {
  getCachedKeyring,
  storeUnlockedDek,
  subscribeE2eeState, getE2eeState, isVaultLockedForUser
} from './e2eeSession';
import {
  MIN_VAULT_PASSPHRASE_LENGTH,
  resetPassphraseWithRecoveryKey,
  unlockKeyringWithPassphrase,
  unlockKeyringWithRecoveryKey
} from './e2eeVault';
import { getActiveUserScopeId } from '../storage/scope';
import { isAccountLoaded, subscribeAccountLoaded } from '../storage/accountStore';
import { isCloudSyncConfigured } from '../storage/cloudSyncAdapter';
import '../auth/auth.css';

/** Few people ever need it on this screen, so it is not in the first file of the app. Without a network nothing can be deleted anyway. */
const DeleteAccount = lazy(() =>
  import('../auth/DeleteAccount').then((m) => ({ default: m.DeleteAccount }), () => ({ default: () => null }))
);

export function VaultBoundary({ children }: { children: ReactNode }) {
  const { status, user, syncStatus, signOut, syncNow } = useAuth();
  const snapshot = useSyncExternalStore(subscribeE2eeState, getE2eeState);
  const loaded = useSyncExternalStore(subscribeAccountLoaded, isAccountLoaded);
  if (status === 'loading') return <Loading usuallyShort />;
  const locked = Boolean(user && isVaultLockedForUser(user.id));
  if (!user || (!locked && (loaded || !isCloudSyncConfigured()))) {
    // For another person everything below starts afresh. So nothing that a page only holds in memory
    // can stay for the next one: a running timer, half-typed words, a question that waits.
    return <Fragment key={user?.id ?? 'guest'}>{children}</Fragment>;
  }
  if (locked && snapshot.userId === user.id && snapshot.status === 'locked') {
    return <VaultUnlockModal key={user.id} userId={user.id} />;
  }
  // Never show an account as empty just because it has not arrived yet.
  if (!locked && syncStatus.state !== 'error') return <Loading />;
  return (
    <main className="gate">
      <div role="alert">
        <h1 className="dialog-title">{locked ? 'Your vault needs a connection' : 'Your workspace could not be loaded'}</h1>
        <p className="dialog-text mb-5">{locked
          ? 'Reconnect to verify your vault. Your saved changes are still on this device.'
          : 'It is safe online, and changes saved on this device are still here. Check your connection and retry.'}</p>
        <button type="button" className="btn btn-primary btn-lg" onClick={() => void syncNow()}>Retry sync</button>
        <button type="button" className="btn btn-ghost btn-lg" onClick={() => void signOut('local')}>Sign out here</button>
      </div>
    </main>
  );
}

/** What is usually short stays without words for a second, so they do not flash by at every visit. */
function Loading({ usuallyShort = false }: { usuallyShort?: boolean }) {
  const [late, setLate] = useState(false);
  useEffect(() => {
    const timer = window.setTimeout(() => setLate(true), 1000);
    return () => window.clearTimeout(timer);
  }, []);
  return (
    <main className="gate">
      <p role="status" className="hint m-auto">{(late || !usuallyShort) && 'Loading your workspace…'}</p>
    </main>
  );
}

function VaultUnlockModal({ userId }: { userId: string }) {
  const { signOut } = useAuth();
  const [mode, setMode] = useState<'passphrase' | 'recovery'>('passphrase');
  const [passphrase, setPassphrase] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [newPassphrase, setNewPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setError(null);
    setPassphrase('');
    setRecoveryKey('');
    setNewPassphrase('');
  }, [mode]);

  const handleUnlockPassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    const keyring = getCachedKeyring(userId);
    if (!keyring) {
      setError('Keyring metadata is missing. Please sign in again.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const dek = await unlockKeyringWithPassphrase(keyring, passphrase);
      if (getActiveUserScopeId() !== userId || getCachedKeyring(userId)?.kid !== keyring.kid) return;
      await storeUnlockedDek(userId, keyring, dek);
      await syncUserWorkspaceNow(userId, { forceDispatch: true, fullRefresh: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlock vault.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    const keyring = getCachedKeyring(userId);
    if (!keyring) {
      setError('Keyring metadata is missing. Please sign in again.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      if (newPassphrase.trim()) {
        if (newPassphrase.length < MIN_VAULT_PASSPHRASE_LENGTH) {
          throw new Error(`New passphrase must be at least ${MIN_VAULT_PASSPHRASE_LENGTH} characters.`);
        }
        const updated = await resetPassphraseWithRecoveryKey(keyring, recoveryKey, newPassphrase);
        await uploadKeyringSlotUpdate(userId, updated.keyring, updated.dek);
      } else {
        const dek = await unlockKeyringWithRecoveryKey(keyring, recoveryKey);
        if (getActiveUserScopeId() !== userId || getCachedKeyring(userId)?.kid !== keyring.kid) return;
        await storeUnlockedDek(userId, keyring, dek);
      }
      await syncUserWorkspaceNow(userId, { forceDispatch: true, fullRefresh: true });
    } catch (err) {
      setError(reasonOf(err, 'Invalid recovery key.', 'Could not reach your account. Check your connection and try again.'));
    } finally {
      setBusy(false);
    }
  };

  const usesKey = mode === 'recovery';
  return (
    <main className="gate vault-unlock-card" aria-labelledby="vaultUnlockTitle">
      <div>
        <AccountNotice />
        <h1 id="vaultUnlockTitle" className="dialog-title">Unlock your private vault</h1>
        <AuthText wrong={error}>
          Your work is encrypted. Syncing waits until you unlock it on this device, so nothing is
          overwritten.
        </AuthText>

        {usesKey ? (
          <form key={mode} onSubmit={(e) => void handleUnlockRecovery(e)} className="auth-form">
            <label className="field-label">
              Recovery key
              <textarea
                rows={2}
                {...AS_TYPED}
                autoComplete="off"
                required
                autoFocus
                value={recoveryKey}
                onChange={(e) => setRecoveryKey(e.target.value)}
                placeholder="ABCD-EFGH-..."
                className="field font-mono"
              />
            </label>
            <label className="field-label">
              New vault passphrase (optional)
              <input
                type="password"
                {...AS_TYPED}
                autoComplete="new-password"
                value={newPassphrase}
                onChange={(e) => setNewPassphrase(e.target.value)}
                aria-describedby="newPassphraseHint"
                className="field"
              />
              <span id="newPassphraseHint" className="hint font-normal">
                Leave this empty to only unlock. A new one needs {MIN_VAULT_PASSPHRASE_LENGTH} or more characters.
              </span>
            </label>
            <button type="submit" disabled={busy} className="btn btn-primary btn-lg">
              {busy ? 'Checking…' : 'Unlock with recovery key'}
            </button>
          </form>
        ) : (
          <form key={mode} onSubmit={(e) => void handleUnlockPassphrase(e)} className="auth-form">
            <label className="field-label">
              Vault passphrase
              <input
                type="password"
                {...AS_TYPED}
                required
                autoFocus
                autoComplete="off"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Enter your vault passphrase"
                className="field"
              />
            </label>
            <button type="submit" disabled={busy} className="btn btn-primary btn-lg">
              {busy ? 'Unlocking…' : 'Unlock vault'}
            </button>
          </form>
        )}

        <div className="auth-ways">
          <button
            type="button"
            className="btn btn-ghost"
            disabled={busy}
            onClick={() => setMode(usesKey ? 'passphrase' : 'recovery')}
          >
            {usesKey ? 'Use the passphrase instead' : 'Forgot it? Use the recovery key'}
          </button>
          <button type="button" className="btn btn-ghost" disabled={busy} onClick={() => void signOut('local')}>
            Sign out here
          </button>
        </div>
        <Suspense fallback={null}>
          <DeleteAccount locked />
        </Suspense>
      </div>
    </main>
  );
}
