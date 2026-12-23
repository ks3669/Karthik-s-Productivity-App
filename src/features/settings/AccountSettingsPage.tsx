import { useState } from 'react';
import { m } from 'motion/react';
import { AvatarEditor } from '../../core/avatar/AvatarEditor';
import { useAuth } from '../../core/auth/AuthContext';
import { DeleteAccount } from '../../core/auth/DeleteAccount';
import { sendSupabasePasswordReset } from '../../core/auth/supabaseAuthAdapter';
import { EXPORT_FORMATS } from '../../core/export/ExportChoices';
import { runExport } from '../../core/export/runExport';
import type { ExportFormat } from '../../core/export/types';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore, syncUserWorkspaceNow } from '../../core/storage/localStore';
import { useAppTheme, type ModeChoice, type SnowIntensity } from '../../core/theme/ThemeContext';
import { PageHeader } from '../../core/ui/PageHeader';
import { usePomodoroContext } from '../pomodoro/provider';
import { E2eeSettingsSection } from './E2eeSettingsSection';
import { SettingRow, SettingSwitch } from './SettingRow';
import { ThemePicker } from './ThemePicker';
import './settings.css';

const VOICE_LANGUAGE_OPTIONS = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'es-ES', label: 'Spanish (ES)' },
  { code: 'fr-FR', label: 'French (FR)' },
  { code: 'de-DE', label: 'German (DE)' }
];

const MODES: Array<{ id: ModeChoice; label: string }> = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'Match device' }
];

const BACKUP_FORMATS: typeof EXPORT_FORMATS = [...EXPORT_FORMATS, { id: 'json', label: 'JSON' }];

const INTERVALS = [
  { id: 'focus', label: 'Focus', most: 90, usual: 25 },
  { id: 'short', label: 'Short', most: 30, usual: 5 },
  { id: 'long', label: 'Long', most: 60, usual: 15 }
] as const;

export function AccountSettingsPage({ onBackHome }: { onBackHome: () => void }) {
  const { status, user, providerName, syncStatus, syncNow, openAuthModal, signOut } = useAuth();
  const { settings, setMode, updateAccountSettings } = useAppTheme();
  const { durations, soundEnabled, autoStart, setSoundEnabled, setAutoStart, updateDuration } =
    usePomodoroContext();

  const [cacheCleared, setCacheCleared] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [confirmClearLocal, setConfirmClearLocal] = useState(false);

  const isAuthenticated = status === 'authenticated' && Boolean(user);
  const inCloud = isAuthenticated && user?.provider === 'supabase';

  const handleClearAiCache = async () => {
    await localStore.remove(STORAGE_KEYS.BRIEFING_CACHE);
    setCacheCleared(true);
    window.setTimeout(() => setCacheCleared(false), 3000);
  };

  const handlePasswordReset = async () => {
    if (!user?.email || resetBusy) return;
    setResetBusy(true);
    setResetMessage(null);
    try {
      await sendSupabasePasswordReset(user.email);
      setResetMessage(`Reset link sent to ${user.email}`);
    } catch (err) {
      setResetMessage(
        err instanceof Error ? err.message : 'Unable to send reset email right now.'
      );
    } finally {
      setResetBusy(false);
    }
  };

  const handleFullBackup = async (format: ExportFormat) => {
    const filename = await runExport('all', format);
    setBackupNotice(`Downloaded ${filename}`);
    window.setTimeout(() => setBackupNotice(null), 3500);
  };

  const handleResetLocalDeviceCache = async () => {
    await localStore.remove(STORAGE_KEYS.BRIEFING_CACHE);
    if (isAuthenticated && user) {
      await syncUserWorkspaceNow(user.id, { forceDispatch: true, fullRefresh: true });
      setBackupNotice('Local cache refreshed from cloud.');
    } else {
      await localStore.remove(STORAGE_KEYS.REMINDERS);
      await localStore.remove(STORAGE_KEYS.NOTES);
      await localStore.remove(STORAGE_KEYS.POMODORO_STATE);
      window.dispatchEvent(new CustomEvent('playground:storage-scope-changed'));
      setBackupNotice('Guest local workspace cleared.');
    }
    setConfirmClearLocal(false);
    window.setTimeout(() => setBackupNotice(null), 3500);
  };

  const syncHint =
    syncStatus.state === 'error'
      ? syncStatus.lastError || 'Sync unavailable'
      : syncStatus.lastSyncedAt
        ? `Last synced at ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
        : 'Syncs by itself when you are online';

  return (
    <m.section
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.13, ease: 'easeOut' }}
      className="page settings"
      aria-label="Settings"
    >
      <PageHeader title="Settings" />

      <section className="settings-card">
        <div className="settings-who">
          {isAuthenticated && user && <AvatarEditor key={user.id} uid={user.id} />}
          <div className="settings-words">
            <h2 className="settings-title">{isAuthenticated && user ? `@${user.username}` : 'Guest session'}</h2>
            <p className="hint">
              {isAuthenticated && user
                ? user.email
                : 'Your work is saved on this device only. Sign in to have it on your other devices too.'}
            </p>
          </div>
          {isAuthenticated && user ? (
            <button
              type="button"
              onClick={() => {
                void signOut();
                onBackHome();
              }}
              className="btn"
              title={inCloud ? 'Signs out all your devices' : 'Go back to working as a guest'}
            >
              {inCloud ? 'Sign out everywhere' : 'Sign out'}
            </button>
          ) : (
            <button type="button" onClick={() => openAuthModal('signin')} className="btn btn-primary">
              Sign in or sign up
            </button>
          )}
        </div>

        {isAuthenticated && (
          <SettingRow name="Sync" hint={syncHint}>
            <button
              type="button"
              onClick={() => void syncNow()}
              disabled={syncStatus.state === 'syncing'}
              className="btn"
            >
              {syncStatus.state === 'syncing' ? 'Syncing…' : syncStatus.state === 'error' ? 'Retry sync' : 'Sync now'}
            </button>
          </SettingRow>
        )}
        {inCloud && (
          <SettingRow name="This browser" hint="Your other devices stay signed in.">
            <button type="button" className="btn" onClick={() => void signOut('local')}>
              Sign out here
            </button>
          </SettingRow>
        )}
        {inCloud && user && <E2eeSettingsSection userId={user.id} />}
        {isAuthenticated && providerName === 'supabase' && user?.email && (
          <SettingRow name="Password" hint={resetMessage || `We send a link to ${user.email} to choose a new one.`}>
            <button type="button" disabled={resetBusy} onClick={() => void handlePasswordReset()} className="btn">
              {resetBusy ? 'Sending…' : 'Send reset email'}
            </button>
          </SettingRow>
        )}
      </section>

      <section className="settings-card">
        <h2 className="settings-title">Look</h2>
        <SettingRow name="Light or dark">
          <div className="seg" role="group" aria-label="Light or dark">
            {MODES.map((mode) => (
              <button
                key={mode.id}
                type="button"
                aria-pressed={settings.homeMode === mode.id}
                onClick={() => setMode(mode.id)}
              >
                {mode.label}
              </button>
            ))}
          </div>
        </SettingRow>
        <ThemePicker />
        <SettingSwitch
          id="setting-snow"
          name="Snow"
          hint="Light snow falls slowly behind your pages."
          on={settings.snowEffect}
          onChange={(snowEffect) => updateAccountSettings({ snowEffect })}
        />
        {settings.snowEffect && (
          <SettingRow id="setting-snow-amount" name="How much snow">
            <select
              aria-labelledby="setting-snow-amount"
              value={settings.snowIntensity}
              onChange={(e) => updateAccountSettings({ snowIntensity: e.target.value as SnowIntensity })}
              className="field"
            >
              <option value="gentle">Gentle</option>
              <option value="balanced">Balanced</option>
              <option value="blizzard">Cozy flurry</option>
            </select>
          </SettingRow>
        )}
      </section>

      <section className="settings-card">
        <h2 className="settings-title">Focus Timer</h2>
        <SettingRow name="Minutes">
          {INTERVALS.map(({ id, label, most, usual }) => (
            <label key={id} className="settings-num">
              <span>{label}</span>
              <input
                type="number"
                min={1}
                max={most}
                value={durations[id]}
                onChange={(e) => updateDuration(id, e.target.value, usual)}
                className="field"
              />
            </label>
          ))}
        </SettingRow>
        <SettingSwitch
          id="setting-chime"
          name="Chime"
          hint="A soft sound when a round ends."
          on={soundEnabled}
          onChange={setSoundEnabled}
        />
        <SettingSwitch
          id="setting-next"
          name="Start the next round by itself"
          on={autoStart}
          onChange={setAutoStart}
        />
      </section>

      <section className="settings-card">
        <h2 className="settings-title">Privacy and your data</h2>
        <SettingRow
          name="Stays on this device"
          hint={
            <>
              Summaries, smart categories and diagrams are made here. We do not send your words to
              outside AI services. If you are signed in, your work still syncs.{' '}
              <a href="/privacy" target="_blank" rel="noopener noreferrer" className="link-btn">
                Privacy Policy
              </a>
            </>
          }
        />
        <SettingRow name="Dictation language" hint="Needs a browser that can listen on this device.">
          <select
            aria-label="Voice dictation language"
            value={settings.voiceLang}
            onChange={(e) => updateAccountSettings({ voiceLang: e.target.value })}
            className="field"
          >
            {VOICE_LANGUAGE_OPTIONS.map((opt) => (
              <option key={opt.code} value={opt.code}>
                {opt.label}
              </option>
            ))}
          </select>
        </SettingRow>
        <SettingRow name="Backup" hint={backupNotice || 'Download all your notes and reminders in one file.'}>
          {BACKUP_FORMATS.map(({ id, label }) => (
            <button
              key={id}
              type="button"
              className="chip chip-fill"
              aria-label={`Download everything as ${label}`}
              onClick={() => void handleFullBackup(id)}
            >
              {label}
            </button>
          ))}
        </SettingRow>
        <SettingRow name="Home summary" hint="Forgets the saved summary, so Home makes a new one.">
          <button type="button" onClick={() => void handleClearAiCache()} className="btn">
            {cacheCleared ? 'Cleared' : 'Clear'}
          </button>
        </SettingRow>
        <SettingRow
          name={isAuthenticated ? 'Reload from the cloud' : 'Clear guest workspace'}
          hint={
            isAuthenticated
              ? 'Throws away the copy on this device and loads it again.'
              : 'Deletes the guest reminders, notes and timer on this device. This cannot be undone.'
          }
          below={
            confirmClearLocal && (
              <button
                type="button"
                onClick={() => void handleResetLocalDeviceCache()}
                className={`btn${isAuthenticated ? '' : ' btn-danger'}`}
              >
                {isAuthenticated ? 'Yes, reload' : 'Delete everything'}
              </button>
            )
          }
        >
          {/* The same button takes it back, so a double press does nothing at all. */}
          <button type="button" onClick={() => setConfirmClearLocal((asking) => !asking)} className="btn">
            {confirmClearLocal ? 'Cancel' : isAuthenticated ? 'Reload' : 'Clear data'}
          </button>
        </SettingRow>
      </section>

      {inCloud && user && (
        <div className="settings-card">
          <DeleteAccount key={user.id} />
        </div>
      )}
    </m.section>
  );
}
