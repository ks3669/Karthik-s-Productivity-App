import { useEffect, useState } from 'react';
import { KeyRound, Lock, LogOut } from 'lucide-react';
import { useAuth } from '../auth/AuthContext';
import {
  hydrateUserWorkspaceFromServer,
  uploadKeyringSlotUpdate
} from '../storage/localStore';
import {
  getCachedKeyring,
  storeUnlockedDek,
  subscribeE2eeState,
  type E2eeStateSnapshot
} from './e2eeSession';
import {
  MIN_VAULT_PASSPHRASE_LENGTH,
  resetPassphraseWithRecoveryKey,
  unlockKeyringWithPassphrase,
  unlockKeyringWithRecoveryKey
} from './e2eeVault';
import './e2ee.css';

export function VaultUnlockModal() {
  const { status, user, signOut } = useAuth();
  const [e2ee, setE2ee] = useState<E2eeStateSnapshot>({
    userId: null,
    status: 'unencrypted',
    kid: null
  });
  const [mode, setMode] = useState<'passphrase' | 'recovery'>('passphrase');
  const [passphrase, setPassphrase] = useState('');
  const [recoveryKey, setRecoveryKey] = useState('');
  const [newPassphrase, setNewPassphrase] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => subscribeE2eeState(setE2ee), []);

  const isLocked =
    status === 'authenticated' &&
    Boolean(user?.id) &&
    e2ee.userId === user?.id &&
    e2ee.status === 'locked';

  useEffect(() => {
    if (!isLocked) return;
    setError(null);
    setPassphrase('');
    setRecoveryKey('');
    setNewPassphrase('');
  }, [isLocked, mode]);

  if (!isLocked || !user) return null;

  const handleUnlockPassphrase = async (e: React.FormEvent) => {
    e.preventDefault();
    const keyring = getCachedKeyring(user.id);
    if (!keyring) {
      setError('Keyring metadata is missing. Please sign in again.');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const dek = await unlockKeyringWithPassphrase(keyring, passphrase);
      await storeUnlockedDek(user.id, keyring, dek);
      await hydrateUserWorkspaceFromServer(user.id, { forceDispatch: true, fullRefresh: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not unlock vault.');
    } finally {
      setBusy(false);
    }
  };

  const handleUnlockRecovery = async (e: React.FormEvent) => {
    e.preventDefault();
    const keyring = getCachedKeyring(user.id);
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
        await uploadKeyringSlotUpdate(user.id, updated.keyring, updated.dek);
      } else {
        const dek = await unlockKeyringWithRecoveryKey(keyring, recoveryKey);
        await storeUnlockedDek(user.id, keyring, dek);
      }
      await hydrateUserWorkspaceFromServer(user.id, { forceDispatch: true, fullRefresh: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Invalid recovery key.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="rem-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="vaultUnlockTitle"
    >
      <div className="auth-modal-card">
        <div className="mb-4">
          <h2 id="vaultUnlockTitle" className="auth-modal-title flex items-center gap-2">
            <Lock size={18} aria-hidden="true" />
            <span>Unlock Encrypted Vault</span>
          </h2>
          <p className="auth-modal-sub">
            Your workspace is end-to-end encrypted. Cloud sync is paused until you unlock on this
            device so your encrypted notes are never overwritten.
          </p>
        </div>

        <div className="auth-tabs" role="tablist" aria-label="Unlock method">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'passphrase'}
            onClick={() => setMode('passphrase')}
            className={`auth-tab-btn${mode === 'passphrase' ? ' active' : ''}`}
          >
            Vault Passphrase
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'recovery'}
            onClick={() => setMode('recovery')}
            className={`auth-tab-btn${mode === 'recovery' ? ' active' : ''}`}
          >
            Recovery Key
          </button>
        </div>

        {error && (
          <div className="e2ee-error mb-3" role="alert">
            {error}
          </div>
        )}

        {mode === 'passphrase' ? (
          <form onSubmit={(e) => void handleUnlockPassphrase(e)} className="auth-form">
            <label className="auth-field-label">
              <span>Vault Passphrase</span>
              <input
                type="password"
                required
                autoFocus
                autoComplete="off"
                value={passphrase}
                onChange={(e) => setPassphrase(e.target.value)}
                placeholder="Enter your vault passphrase"
                className="auth-input"
              />
            </label>
            <button type="submit" disabled={busy} className="auth-submit-btn">
              <Lock size={14} aria-hidden="true" />
              <span>{busy ? 'Unlocking...' : 'Unlock Vault'}</span>
            </button>
          </form>
        ) : (
          <form onSubmit={(e) => void handleUnlockRecovery(e)} className="auth-form">
            <label className="auth-field-label">
              <span>Recovery Key</span>
              <textarea
                rows={2}
                required
                autoFocus
                value={recoveryKey}
                onChange={(e) => setRecoveryKey(e.target.value)}
                placeholder="ABCD-EFGH-..."
                className="auth-input font-mono text-[0.8rem]"
              />
            </label>
            <label className="auth-field-label">
              <span>New Vault Passphrase (optional)</span>
              <input
                type="password"
                autoComplete="new-password"
                value={newPassphrase}
                onChange={(e) => setNewPassphrase(e.target.value)}
                placeholder={`Leave blank to unlock only (${MIN_VAULT_PASSPHRASE_LENGTH}+ chars to reset)`}
                className="auth-input"
              />
            </label>
            <button type="submit" disabled={busy} className="auth-submit-btn">
              <KeyRound size={14} aria-hidden="true" />
              <span>{busy ? 'Verifying...' : 'Unlock with Recovery Key'}</span>
            </button>
          </form>
        )}

        <button
          type="button"
          disabled={busy}
          onClick={() => void signOut('local')}
          className="auth-oauth-btn mt-3"
        >
          <LogOut size={14} aria-hidden="true" />
          <span>Sign out here</span>
        </button>
      </div>
    </div>
  );
}
