import { useEffect, useState } from 'react';
import {
  lockVaultForUser,
  subscribeE2eeState,
  type E2eeStateSnapshot
} from '../../core/crypto/e2eeSession';
import {
  MIN_VAULT_PASSPHRASE_LENGTH,
  createVaultKeyring,
  type E2eeKeyring
} from '../../core/crypto/e2eeVault';
import { enableAccountE2ee, saveBeforeLeaving } from '../../core/storage/localStore';
import { SettingRow } from './SettingRow';

const VAULT_STATES = {
  unlocked: 'On',
  locked: 'Locked',
  unencrypted: 'Off',
  unknown: 'Waiting for sync'
} as const;

export function E2eeSettingsSection({ userId }: { userId: string }) {
  const [e2ee, setE2ee] = useState<E2eeStateSnapshot>({
    userId: null,
    status: 'unknown',
    kid: null
  });
  const [setupOpen, setSetupOpen] = useState(false);
  const [passphrase, setPassphrase] = useState('');
  const [confirmPassphrase, setConfirmPassphrase] = useState('');
  const [staged, setStaged] = useState<{
    keyring: E2eeKeyring;
    recoveryKey: string;
    dek: CryptoKey;
  } | null>(null);
  const [savedConfirmed, setSavedConfirmed] = useState(false);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => subscribeE2eeState(setE2ee), []);

  const isForUser = e2ee.userId === userId;
  const vaultStatus = isForUser ? e2ee.status : 'unknown';

  const handleStageKeyring = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (passphrase.length < MIN_VAULT_PASSPHRASE_LENGTH) {
      setError(`Vault passphrase must be at least ${MIN_VAULT_PASSPHRASE_LENGTH} characters.`);
      return;
    }
    if (passphrase !== confirmPassphrase) {
      setError('Passphrases do not match.');
      return;
    }
    setBusy(true);
    try {
      const next = await createVaultKeyring(passphrase);
      setStaged(next);
      setSavedConfirmed(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not prepare encryption keys.');
    } finally {
      setBusy(false);
    }
  };

  const handleCopyRecovery = async () => {
    if (!staged) return;
    try {
      await navigator.clipboard.writeText(staged.recoveryKey);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError('Could not copy automatically. Select the key above to copy.');
    }
  };

  const handleDownloadRecovery = () => {
    if (!staged) return;
    const content = [
      'Productivity Hub: recovery key for your private vault',
      '=====================================================',
      '',
      'Keep this file offline in a safe place (password manager or printed copy).',
      'If you forget your vault passphrase and lose this key too, your encrypted notes',
      'and reminders cannot be recovered by anyone, including administrators.',
      '',
      `Recovery key: ${staged.recoveryKey}`,
      `Key ID: ${staged.keyring.kid}`,
      `Created: ${new Date(staged.keyring.createdAt).toISOString()}`
    ].join('\n');
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'productivity-hub-recovery-key.txt';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleActivateE2ee = async () => {
    if (!staged || !savedConfirmed) return;
    setBusy(true);
    setError(null);
    try {
      await enableAccountE2ee(userId, { keyring: staged.keyring, dek: staged.dek });
      setStaged(null);
      setPassphrase('');
      setConfirmPassphrase('');
      setSavedConfirmed(false);
      setSetupOpen(false);
      setNotice('End-to-end encryption is now active for your private cloud sync.');
      window.setTimeout(() => setNotice(null), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not enable encryption.');
    } finally {
      setBusy(false);
    }
  };

  const handleLock = async () => {
    if (!(await saveBeforeLeaving()) && !window.confirm(
      'Your latest changes are not saved yet. If you lock now, keep this tab open and unlock the vault to finish saving them. Lock now?'
    )) return;
    await lockVaultForUser(userId);
  };

  const cancelSetup = () => {
    setStaged(null);
    setSavedConfirmed(false);
    setSetupOpen(false);
    setPassphrase('');
    setConfirmPassphrase('');
    setError(null);
  };

  return (
    <>
      <SettingRow
        name={
          <>
            Private vault <span className="count">· {VAULT_STATES[vaultStatus]}</span>
          </>
        }
        hint={
          notice ? (
            <span role="status">{notice}</span>
          ) : vaultStatus === 'unlocked' ? (
            'Your notes and reminders are encrypted on this device before they sync (end-to-end encryption, AES-256-GCM). Shared notes are not.'
          ) : (
            'End-to-end encryption: your notes and reminders are locked on this device before they sync, so only you can read them. Shared notes and your profile stay readable.'
          )
        }
      >
        {vaultStatus === 'unlocked' ? (
          <button type="button" onClick={() => void handleLock()} className="btn">
            Lock vault
          </button>
        ) : vaultStatus === 'unencrypted' && !setupOpen ? (
          <button
            type="button"
            onClick={() => {
              setSetupOpen(true);
              setError(null);
            }}
            className="btn"
          >
            Turn on vault
          </button>
        ) : null}
      </SettingRow>

      {error && (
        <p className="auth-error mt-0 mb-3" role="alert">
          {error}
        </p>
      )}

      {vaultStatus === 'unencrypted' && setupOpen && !staged && (
        <form onSubmit={(e) => void handleStageKeyring(e)} className="vault-setup">
          <p>
            <span className="font-semibold">Step 1 of 2.</span> Choose a passphrase for the vault, with{' '}
            {MIN_VAULT_PASSPHRASE_LENGTH} or more characters. It is separate from your login password, and
            you need it after every refresh and in every new tab.
          </p>
          <p className="hint">
            Sync all your devices first, and close older versions of the app. With the vault on, Smart
            Search works only on this device.
          </p>
          <input
            type="password"
            required
            autoFocus
            autoComplete="new-password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="Vault passphrase"
            aria-label="New vault passphrase"
            className="field"
          />
          <input
            type="password"
            required
            autoComplete="new-password"
            value={confirmPassphrase}
            onChange={(e) => setConfirmPassphrase(e.target.value)}
            placeholder="The same again"
            aria-label="Confirm vault passphrase"
            className="field"
          />
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busy} className="btn btn-primary">
              {busy ? 'Making your keys…' : 'Continue to recovery key'}
            </button>
            <button type="button" disabled={busy} onClick={cancelSetup} className="btn btn-ghost">
              Cancel
            </button>
          </div>
        </form>
      )}

      {vaultStatus === 'unencrypted' && staged && (
        <div className="vault-setup">
          <p>
            <span className="font-semibold">Step 2 of 2.</span> Save this recovery key somewhere offline. If you
            lose both your passphrase and this key, nobody can open your notes again, not even us.
          </p>
          <div className="vault-key" aria-label="Generated recovery key">
            {staged.recoveryKey}
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" onClick={() => void handleCopyRecovery()} className="btn">
              {copied ? 'Copied' : 'Copy key'}
            </button>
            <button type="button" onClick={handleDownloadRecovery} className="btn">
              Download .txt
            </button>
          </div>
          <label className="auth-check">
            <input
              type="checkbox"
              className="tick"
              checked={savedConfirmed}
              onChange={(e) => setSavedConfirmed(e.target.checked)}
            />
            <span>I saved my recovery key somewhere safe.</span>
          </label>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={!savedConfirmed || busy}
              onClick={() => void handleActivateE2ee()}
              className="btn btn-primary"
            >
              {busy ? 'Encrypting and syncing…' : 'Encrypt my workspace now'}
            </button>
            <button type="button" disabled={busy} onClick={cancelSetup} className="btn btn-ghost">
              Cancel
            </button>
          </div>
        </div>
      )}
    </>
  );
}
