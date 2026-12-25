import { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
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
import { AS_TYPED } from '../../core/auth/asTyped';
import { reasonOf } from '../../core/auth/reasonOf';
import '../../core/auth/auth.css';
import { SettingRow } from './SettingRow';

const VAULT_STATES = {
  unlocked: 'On',
  locked: 'Locked',
  unencrypted: 'Off',
  unknown: 'Waiting for sync'
} as const;

const COPY_FAILED = 'Could not copy automatically. Select the key above to copy.';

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
      // Only its own message goes away. "Keep your recovery key." has to stay.
      setError((words) => (words === COPY_FAILED ? null : words));
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setError(COPY_FAILED);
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
      // The server may have turned the vault on before the connection was lost. Then the key is needed.
      setError(reasonOf(err, 'Could not enable encryption.', 'Vault setup was not confirmed. Sync and retry. Keep your recovery key.'));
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

  const step = staged ? 2 : setupOpen ? 1 : 0;
  const rowName = useRef<HTMLSpanElement>(null);
  const opener = useRef<HTMLButtonElement>(null);
  const stepWords = useRef<HTMLParagraphElement>(null);
  const shownStep = useRef(step);
  // Each step takes the button away that was pressed. The keyboard and a screen reader go on with the
  // words of the next one, so nobody chooses a passphrase before hearing what it means to lose it.
  useEffect(() => {
    if (shownStep.current === step) return;
    shownStep.current = step;
    if (document.activeElement !== document.body) return;
    (step ? stepWords.current : (opener.current ?? rowName.current))?.focus();
  }, [step]);

  /** Under the fields. What went wrong takes the place of the rule, so nothing moves. */
  const rule = (words: string) =>
    error ? (
      <p key="wrong" id="vault-rule" role="alert" className="hint is-wrong">
        {error}
      </p>
    ) : (
      <p key="rule" id="vault-rule" className="hint">
        {words}
      </p>
    );

  return (
    <SettingRow
      name={
        <span ref={rowName} tabIndex={-1} className="vault-name">
          Private vault{' '}
          <span className={vaultStatus === 'unlocked' ? 'vault-on' : 'count'}>· {VAULT_STATES[vaultStatus]}</span>
        </span>
      }
      hint={
        vaultStatus === 'unlocked'
          ? 'Your notes and reminders are encrypted on this device before they sync (end-to-end encryption, AES-256-GCM). Shared notes are not.'
          : vaultStatus === 'unencrypted'
            ? 'With the vault on, your notes and reminders are locked on this device before they sync, so only you can read them (end-to-end encryption). Shared notes and your profile stay readable.'
            : 'End-to-end encryption: your notes and reminders are locked on this device before they sync, so only you can read them. Shared notes and your profile stay readable.'
      }
      answer={notice ? { words: notice } : null}
      open={vaultStatus === 'unencrypted' && step > 0}
      more={
        step === 1 ? (
          <form onSubmit={(e) => void handleStageKeyring(e)} className="vault-setup">
            <p ref={stepWords} tabIndex={-1}>
              <strong>Step 1 of 2.</strong> Choose a passphrase for the vault. It is separate from your login
              password, and you need it after every refresh and in every new tab.{' '}
              <strong>Save your recovery key. Losing both means losing access to encrypted records.</strong>
            </p>
            <p className="hint">
              Sync all your devices first, and close older versions of the app. With the vault on, Smart
              Search works only on this device.
            </p>
            {[
              { name: 'New vault passphrase', value: passphrase, set: setPassphrase },
              { name: 'Confirm vault passphrase', value: confirmPassphrase, set: setConfirmPassphrase }
            ].map(({ name, value, set }) => (
              <label key={name} className="field-label">
                {name}
                <input
                  type="password"
                  {...AS_TYPED}
                  required
                  autoComplete="new-password"
                  value={value}
                  onChange={(e) => set(e.target.value)}
                  aria-describedby="vault-rule"
                  className="field"
                />
              </label>
            ))}
            {rule(`${MIN_VAULT_PASSPHRASE_LENGTH} or more characters, the same in both fields.`)}
            <div className="vault-buttons">
              <button type="submit" disabled={busy} className="btn btn-primary">
                {busy ? 'Making your keys…' : 'Continue to recovery key'}
              </button>
              <button type="button" disabled={busy} onClick={cancelSetup} className="btn btn-ghost">
                Cancel
              </button>
            </div>
          </form>
        ) : staged ? (
          <div className="vault-setup">
            <p ref={stepWords} tabIndex={-1}>
              <strong>Step 2 of 2.</strong> Save this recovery key somewhere offline. If you lose both your
              passphrase and this key, nobody can open your notes again, not even us.
            </p>
            <div className="vault-key" role="group" aria-label="Generated recovery key">
              {staged.recoveryKey}
            </div>
            <div className="vault-buttons">
              <button type="button" onClick={() => void handleCopyRecovery()} className="btn vault-copy">
                {copied && <Check size={14} aria-hidden="true" />}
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
            {rule(busy ? 'This can take a moment.' : 'Nothing is encrypted yet.')}
            <div className="vault-buttons">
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
        ) : null
      }
    >
      {vaultStatus === 'unlocked' ? (
        <button type="button" onClick={() => void handleLock()} className="btn">
          Lock vault
        </button>
      ) : vaultStatus === 'unencrypted' && !setupOpen ? (
        <button
          ref={opener}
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
  );
}
