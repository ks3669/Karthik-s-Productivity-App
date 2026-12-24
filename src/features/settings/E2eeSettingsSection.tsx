import { useEffect, useState } from 'react';
import { Check, Copy, Download, Lock, ShieldCheck, ShieldOff } from 'lucide-react';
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
import '../../core/crypto/e2ee.css';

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
      'Productivity Hub: End-to-End Encryption Recovery Key',
      '======================================================',
      '',
      'Keep this file offline in a safe place (password manager or printed copy).',
      'If you forget your Vault Passphrase AND lose this key, your encrypted notes',
      'and reminders cannot be recovered by anyone, including administrators.',
      '',
      `Recovery Key: ${staged.recoveryKey}`,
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

  return (
    <div className="e2ee-card">
      <div className="flex items-start justify-between gap-2 flex-wrap">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="settings-card-title m-0">Private Sync Encryption (E2EE)</h3>
            {vaultStatus === 'unlocked' ? (
              <span className="e2ee-badge is-encrypted">
                <ShieldCheck size={11} aria-hidden="true" />
                Encrypted Sync (E2EE)
              </span>
            ) : vaultStatus === 'locked' ? (
              <span className="e2ee-badge is-locked">
                <Lock size={11} aria-hidden="true" />
                Vault Locked
              </span>
            ) : (
              <span className="e2ee-badge is-standard">
                <ShieldOff size={11} aria-hidden="true" />
                {vaultStatus === 'unknown' ? 'Waiting for sync' : 'Standard Cloud Sync (Not E2EE)'}
              </span>
            )}
          </div>
          <p className="settings-card-sub mb-0 mt-1">
            {vaultStatus === 'unlocked'
              ? 'Your private notes and reminders are encrypted on your device (AES-256-GCM) before syncing. Shared Notes are not E2EE yet.'
              : 'Encrypt private notes and reminders before sync. Shared notes and profile details remain readable.'}
          </p>
        </div>

        {vaultStatus === 'unlocked' ? (
          <button
            type="button"
            onClick={() => void handleLock()}
            className="doc-tool-btn inline-flex items-center gap-1"
          >
            <Lock size={12} aria-hidden="true" />
            <span>Lock Vault</span>
          </button>
        ) : vaultStatus === 'unencrypted' && !setupOpen ? (
          <button
            type="button"
            onClick={() => {
              setSetupOpen(true);
              setError(null);
            }}
            className="doc-tool-btn inline-flex items-center gap-1"
          >
            <ShieldCheck size={12} aria-hidden="true" />
            <span>Enable E2EE</span>
          </button>
        ) : null}
      </div>

      {notice && (
        <div className="text-[0.78rem] font-semibold text-emerald-500" role="status">
          {notice}
        </div>
      )}

      {error && (
        <div className="e2ee-error" role="alert">
          {error}
        </div>
      )}

      {vaultStatus === 'unencrypted' && setupOpen && !staged && (
        <form onSubmit={(e) => void handleStageKeyring(e)} className="auth-form">
          <p className="text-[0.76rem] opacity-85 m-0">
            <strong>Step 1 of 2:</strong> Choose a dedicated <strong>Vault Passphrase</strong>{' '}
            ({MIN_VAULT_PASSPHRASE_LENGTH}+ characters). It is independent of your login password,
            and you’ll need it after a refresh or in a new tab. Save your recovery key. Losing both means losing access to encrypted records. Sync all devices first and close older versions of the app. With the vault on, Smart Search works only on this device.
          </p>
          <input
            type="password"
            required
            autoComplete="new-password"
            value={passphrase}
            onChange={(e) => setPassphrase(e.target.value)}
            placeholder="Vault passphrase (10+ characters)"
            aria-label="New vault passphrase"
            className="auth-input"
          />
          <input
            type="password"
            required
            autoComplete="new-password"
            value={confirmPassphrase}
            onChange={(e) => setConfirmPassphrase(e.target.value)}
            placeholder="Confirm vault passphrase"
            aria-label="Confirm vault passphrase"
            className="auth-input"
          />
          <div className="flex items-center gap-2 flex-wrap">
            <button type="submit" disabled={busy} className="doc-tool-btn">
              {busy ? 'Generating keys...' : 'Continue to Recovery Key'}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setSetupOpen(false);
                setPassphrase('');
                setConfirmPassphrase('');
                setError(null);
              }}
              className="doc-tool-btn"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {vaultStatus === 'unencrypted' && staged && (
        <div className="flex flex-col gap-2.5">
          <p className="text-[0.76rem] m-0">
            <strong>Step 2 of 2: Save your Recovery Key offline.</strong> If you lose both your
            Vault Passphrase and this key, nobody (including admins) can decrypt your data.
          </p>
          <div className="e2ee-recovery-box" aria-label="Generated recovery key">
            {staged.recoveryKey}
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => void handleCopyRecovery()}
              className="doc-tool-btn inline-flex items-center gap-1"
            >
              {copied ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
              <span>{copied ? 'Copied' : 'Copy Key'}</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadRecovery}
              className="doc-tool-btn inline-flex items-center gap-1"
            >
              <Download size={12} aria-hidden="true" />
              <span>Download .txt</span>
            </button>
          </div>
          <label className="flex items-start gap-2 text-[0.78rem] font-semibold cursor-pointer">
            <input
              type="checkbox"
              checked={savedConfirmed}
              onChange={(e) => setSavedConfirmed(e.target.checked)}
              className="mt-0.5"
            />
            <span>I saved my Recovery Key somewhere safe.</span>
          </label>
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              disabled={!savedConfirmed || busy}
              onClick={() => void handleActivateE2ee()}
              className="auth-submit-btn"
            >
              <ShieldCheck size={14} aria-hidden="true" />
              <span>{busy ? 'Encrypting & syncing...' : 'Encrypt My Workspace Now'}</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setStaged(null);
                setSavedConfirmed(false);
                setSetupOpen(false);
              }}
              className="doc-tool-btn"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
