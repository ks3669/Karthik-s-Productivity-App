import { useEffect, useState } from 'react';
import {
  Bell,
  Bot,
  Check,
  Cloud,
  Download,
  KeyRound,
  LogOut,
  Mic,
  Moon,
  Palette,
  RefreshCw,
  ShieldCheck,
  Snowflake,
  Sun,
  Timer,
  Trash2,
  User
} from 'lucide-react';
import { m } from 'motion/react';
import { useAuth } from '../../core/auth/AuthContext';
import { sendSupabasePasswordReset } from '../../core/auth/supabaseAuthAdapter';
import { runExport } from '../../core/export/runExport';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore, syncUserWorkspaceNow } from '../../core/storage/localStore';
import {
  THEME_PALETTE_OPTIONS,
  useAppTheme,
  type ServiceKey,
  type SnowIntensity
} from '../../core/theme/ThemeContext';
import { BackButton } from '../../core/ui/BackButton';
import { usePomodoroContext } from '../pomodoro/PomodoroContext';

const VOICE_LANGUAGE_OPTIONS = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'es-ES', label: 'Spanish (ES)' },
  { code: 'fr-FR', label: 'French (FR)' },
  { code: 'de-DE', label: 'German (DE)' }
];

const SERVICE_LIST: Array<{ id: ServiceKey; label: string }> = [
  { id: 'pomodoro', label: 'Focus Timer' },
  { id: 'reminder', label: 'Reminders' },
  { id: 'notes', label: 'Notes' }
];

export function AccountSettingsPage({ onBackHome }: { onBackHome: () => void }) {
  const { status, user, guestId, providerName, syncStatus, syncNow, openAuthModal, signOut } =
    useAuth();
  const {
    themes,
    settings,
    previewPalette,
    setPreviewPalette,
    setPalette,
    setHomeMode,
    toggleTheme,
    updateAccountSettings
  } = useAppTheme();

  useEffect(() => () => setPreviewPalette(null), [setPreviewPalette]);
  const { durations, soundEnabled, autoStart, setSoundEnabled, setAutoStart, updateDuration } =
    usePomodoroContext();

  const [cacheCleared, setCacheCleared] = useState(false);
  const [resetBusy, setResetBusy] = useState(false);
  const [resetMessage, setResetMessage] = useState<string | null>(null);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [confirmClearLocal, setConfirmClearLocal] = useState(false);

  const isAuthenticated = status === 'authenticated' && Boolean(user);
  const providerLabel =
    providerName === 'supabase' ? 'Supabase Cloud' : 'Encrypted Local Vault';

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

  const handleFullBackup = async (format: 'json' | 'md') => {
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

  return (
    <m.section
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -4 }}
      transition={{ duration: 0.13, ease: 'easeOut' }}
      className="w-full flex flex-col items-center"
      aria-label="Account Settings"
    >
      <div className="service-shell settings-shell">
        <div className="flex items-center justify-between gap-3 mb-5 flex-wrap">
          <div className="flex items-center gap-3">
            <BackButton label="Home" onClick={onBackHome} />
            <h1 className="service-heading text-[1.45rem] font-bold text-white tracking-tight">
              Account Settings
            </h1>
          </div>

          {isAuthenticated && user ? (
            <button
              type="button"
              onClick={() => {
                void signOut();
                onBackHome();
              }}
              className="auth-action-btn"
              title="Sign out back to Guest mode"
            >
              <LogOut size={13} aria-hidden="true" />
              <span>Sign Out</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => openAuthModal('signin')}
              className="auth-action-btn auth-signin-btn"
            >
              <User size={13} aria-hidden="true" />
              <span>Sign In / Sign Up</span>
            </button>
          )}
        </div>

        <div className="settings-grid">
          {/* Profile & Cloud Sync */}
          <div className="settings-card">
            <div className="flex items-center justify-between gap-3 flex-wrap mb-3">
              <div className="flex items-center gap-2.5">
                {isAuthenticated ? (
                  <ShieldCheck size={18} aria-hidden="true" />
                ) : (
                  <User size={18} aria-hidden="true" />
                )}
                <div>
                  <h2 className="settings-card-title">
                    {isAuthenticated && user ? `@${user.username}` : 'Guest Session'}
                  </h2>
                  <p className="settings-card-sub mb-0">
                    {isAuthenticated && user
                      ? `${user.email} · ${providerLabel}`
                      : `Local workspace (${guestId.slice(0, 12)}) · Sign in to sync across devices`}
                  </p>
                </div>
              </div>

              {isAuthenticated && (
                <button
                  type="button"
                  onClick={() => void syncNow()}
                  disabled={syncStatus.state === 'syncing'}
                  className="doc-tool-btn inline-flex items-center gap-1.5"
                >
                  <RefreshCw
                    size={13}
                    className={syncStatus.state === 'syncing' ? 'animate-spin' : ''}
                    aria-hidden="true"
                  />
                  <span>
                    {syncStatus.state === 'syncing'
                      ? 'Syncing...'
                      : syncStatus.state === 'error'
                        ? 'Retry Sync'
                        : 'Sync Now'}
                  </span>
                </button>
              )}
            </div>

            {isAuthenticated && (
              <div className="settings-row">
                <div className="flex items-center gap-2 text-[0.82rem] font-semibold">
                  <Cloud size={15} aria-hidden="true" />
                  <span>
                    {syncStatus.state === 'error'
                      ? syncStatus.lastError || 'Sync unavailable'
                      : syncStatus.lastSyncedAt
                        ? `Last synced at ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
                        : 'Settings sync automatically when online'}
                  </span>
                </div>
              </div>
            )}

            {isAuthenticated && providerName === 'supabase' && user?.email && (
              <div className="settings-row">
                <div className="flex items-center gap-2">
                  <KeyRound size={15} aria-hidden="true" />
                  <div>
                    <div className="text-[0.85rem] font-bold">Password &amp; Recovery</div>
                    <div className="text-[0.76rem] opacity-75">
                      {resetMessage || `Send a secure password reset link to ${user.email}.`}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={resetBusy}
                  onClick={() => void handlePasswordReset()}
                  className="doc-tool-btn"
                >
                  {resetBusy ? 'Sending...' : 'Send Reset Email'}
                </button>
              </div>
            )}

            <div className="settings-row">
              <div className="flex items-center gap-2">
                <Download size={15} aria-hidden="true" />
                <div>
                  <div className="text-[0.85rem] font-bold">Full Workspace Backup</div>
                  <div className="text-[0.76rem] opacity-75">
                    {backupNotice || 'Download all your notes & reminders safely anytime.'}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <button
                  type="button"
                  onClick={() => void handleFullBackup('json')}
                  className="doc-tool-btn"
                >
                  Backup (.json)
                </button>
                <button
                  type="button"
                  onClick={() => void handleFullBackup('md')}
                  className="doc-tool-btn"
                >
                  Notes &amp; Tasks (.md)
                </button>
              </div>
            </div>

            <div className="settings-row">
              <div className="flex items-center gap-2">
                <Trash2 size={15} aria-hidden="true" />
                <div>
                  <div className="text-[0.85rem] font-bold">
                    {isAuthenticated ? 'Refresh Local Device Cache' : 'Clear Guest Workspace'}
                  </div>
                  <div className="text-[0.76rem] opacity-75">
                    {isAuthenticated
                      ? 'Clears stale cached summaries and reloads fresh data from Supabase.'
                      : 'Resets local Guest reminders, notes, and timer data on this device.'}
                  </div>
                </div>
              </div>
              {confirmClearLocal ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void handleResetLocalDeviceCache()}
                    className="voice-status-action"
                  >
                    Confirm
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearLocal(false)}
                    className="voice-status-dismiss"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearLocal(true)}
                  className="doc-tool-btn"
                >
                  {isAuthenticated ? 'Refresh Cache' : 'Clear Data'}
                </button>
              )}
            </div>
          </div>

          {/* Theme Studio */}
          <div className="settings-card">
            <div className="flex items-center gap-2 mb-1">
              <Palette size={17} aria-hidden="true" />
              <h2 className="settings-card-title">Theme Studio</h2>
            </div>
            <p className="settings-card-sub">
              {previewPalette
                ? `Previewing ${THEME_PALETTE_OPTIONS.find((p) => p.id === previewPalette)?.name} — click to save.`
                : 'Hover any theme to preview colors & matching snow live, or click to apply.'}
            </p>

            <div
              className="palette-grid"
              role="radiogroup"
              aria-label="Color theme palette"
              onMouseLeave={() => setPreviewPalette(null)}
            >
              {THEME_PALETTE_OPTIONS.map((opt) => {
                const selected = settings.palette === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={selected}
                    onMouseEnter={() => setPreviewPalette(opt.id)}
                    onMouseLeave={() => setPreviewPalette(null)}
                    onFocus={() => setPreviewPalette(opt.id)}
                    onBlur={() => setPreviewPalette(null)}
                    onClick={() => {
                      setPalette(opt.id);
                      setPreviewPalette(null);
                    }}
                    className={`palette-option-btn${selected ? ' is-selected' : ''}`}
                  >
                    <div className="flex items-center justify-between gap-2 w-full">
                      <span className="font-bold text-[0.86rem]">{opt.name}</span>
                      {selected && <Check size={14} aria-hidden="true" />}
                    </div>

                    <div className="palette-swatch-row" aria-hidden="true">
                      {opt.lightSwatches.map((hex) => (
                        <span
                          key={`l-${hex}`}
                          className="palette-swatch-dot"
                          style={{ background: hex }}
                        />
                      ))}
                      <span className="palette-swatch-sep" />
                      {opt.darkSwatches.map((hex) => (
                        <span
                          key={`d-${hex}`}
                          className="palette-swatch-dot"
                          style={{ background: hex }}
                        />
                      ))}
                    </div>

                    <span className="text-[0.72rem] opacity-80 leading-snug">
                      Light: <strong>{opt.lightLabel}</strong> · Dark:{' '}
                      <strong>{opt.darkLabel}</strong>
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="mt-4 pt-3 border-t border-black/10">
              <div className="text-[0.76rem] font-bold uppercase tracking-wider opacity-70 mb-2">
                Light / Dark Mode per Space
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  onClick={() => setHomeMode(settings.homeMode === 'dark' ? 'light' : 'dark')}
                  aria-pressed={settings.homeMode === 'dark'}
                  className="doc-tool-btn inline-flex items-center gap-1.5"
                >
                  {settings.homeMode === 'dark' ? (
                    <Moon size={13} aria-hidden="true" />
                  ) : (
                    <Sun size={13} aria-hidden="true" />
                  )}
                  <span>Home &amp; Settings: {settings.homeMode === 'dark' ? 'Dark' : 'Light'}</span>
                </button>

                {SERVICE_LIST.map((svc) => {
                  const isDark = themes[svc.id] === 'dark';
                  return (
                    <button
                      key={svc.id}
                      type="button"
                      onClick={() => toggleTheme(svc.id)}
                      aria-pressed={isDark}
                      className="doc-tool-btn inline-flex items-center gap-1.5"
                    >
                      {isDark ? (
                        <Moon size={13} aria-hidden="true" />
                      ) : (
                        <Sun size={13} aria-hidden="true" />
                      )}
                      <span>
                        {svc.label}: {isDark ? 'Dark' : 'Light'}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="settings-row mt-4 pt-3">
              <div className="flex items-center gap-2">
                <Snowflake size={15} aria-hidden="true" />
                <div>
                  <div className="text-[0.85rem] font-bold">Background Snowfall</div>
                  <div className="text-[0.76rem] opacity-75">
                    Theme-matched snow falls behind the card, gathers on top, and sheds off the sides.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {settings.snowEffect && (
                  <select
                    aria-label="Snowfall density"
                    value={settings.snowIntensity}
                    onChange={(e) =>
                      updateAccountSettings({ snowIntensity: e.target.value as SnowIntensity })
                    }
                    className="settings-select"
                  >
                    <option value="gentle">Gentle</option>
                    <option value="balanced">Balanced</option>
                    <option value="blizzard">Cozy Flurry</option>
                  </select>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.snowEffect}
                  onClick={() => updateAccountSettings({ snowEffect: !settings.snowEffect })}
                  className="doc-tool-btn"
                >
                  {settings.snowEffect ? 'Snow On' : 'Snow Off'}
                </button>
              </div>
            </div>
          </div>

          {/* AI & Voice Controls */}
          <div className="settings-card">
            <div className="flex items-center gap-2 mb-1">
              <Bot size={17} aria-hidden="true" />
              <h2 className="settings-card-title">AI &amp; Voice Controls</h2>
            </div>
            <p className="settings-card-sub">
              Control Gemini usage on your account and choose your speech dictation language.
            </p>

            <div className="settings-row">
              <div>
                <div className="text-[0.85rem] font-bold">Auto-refresh AI Daily Briefing</div>
                <div className="text-[0.76rem] opacity-75">
                  Turn off to save Gemini credits and refresh AI only when you click Refresh.
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.aiAutoBriefing}
                onClick={() =>
                  updateAccountSettings({ aiAutoBriefing: !settings.aiAutoBriefing })
                }
                className="doc-tool-btn"
              >
                {settings.aiAutoBriefing ? 'Auto (On)' : 'Manual Only ($0)'}
              </button>
            </div>

            <div className="settings-row">
              <div className="flex items-center gap-2">
                <Mic size={15} aria-hidden="true" />
                <div>
                  <div className="text-[0.85rem] font-bold">Voice Dictation Language</div>
                  <div className="text-[0.76rem] opacity-75">
                    Used by the browser Web Speech mic in Reminders &amp; Notes ($0 AI cost).
                  </div>
                </div>
              </div>
              <select
                aria-label="Voice dictation language"
                value={settings.voiceLang}
                onChange={(e) => updateAccountSettings({ voiceLang: e.target.value })}
                className="settings-select"
              >
                {VOICE_LANGUAGE_OPTIONS.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="settings-row">
              <div className="flex items-center gap-2">
                <Trash2 size={15} aria-hidden="true" />
                <div>
                  <div className="text-[0.85rem] font-bold">Local Briefing Cache</div>
                  <div className="text-[0.76rem] opacity-75">
                    Clear cached briefing on this device to regenerate cleanly.
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={() => void handleClearAiCache()}
                className="doc-tool-btn"
              >
                {cacheCleared ? 'Cleared ✓' : 'Clear Cache'}
              </button>
            </div>
          </div>

          {/* Pomodoro Defaults */}
          <div className="settings-card">
            <div className="flex items-center gap-2 mb-1">
              <Timer size={17} aria-hidden="true" />
              <h2 className="settings-card-title">Focus &amp; Timer Defaults</h2>
            </div>
            <p className="settings-card-sub">
              Syncs with your Pomodoro timer intervals and sound chime preferences.
            </p>

            <div className="settings-row">
              <span className="text-[0.85rem] font-bold">Interval Durations (minutes)</span>
              <div className="flex items-center gap-2 flex-wrap">
                <label className="text-[0.76rem] font-semibold inline-flex items-center gap-1">
                  <span>Focus</span>
                  <input
                    type="number"
                    min={1}
                    max={90}
                    value={durations.focus}
                    onChange={(e) => updateDuration('focus', e.target.value, 25)}
                    className="settings-num-input"
                  />
                </label>
                <label className="text-[0.76rem] font-semibold inline-flex items-center gap-1">
                  <span>Short</span>
                  <input
                    type="number"
                    min={1}
                    max={30}
                    value={durations.short}
                    onChange={(e) => updateDuration('short', e.target.value, 5)}
                    className="settings-num-input"
                  />
                </label>
                <label className="text-[0.76rem] font-semibold inline-flex items-center gap-1">
                  <span>Long</span>
                  <input
                    type="number"
                    min={1}
                    max={60}
                    value={durations.long}
                    onChange={(e) => updateDuration('long', e.target.value, 15)}
                    className="settings-num-input"
                  />
                </label>
              </div>
            </div>

            <div className="settings-row">
              <div className="flex items-center gap-2">
                <Bell size={15} aria-hidden="true" />
                <span className="text-[0.85rem] font-bold">Completion Chime &amp; Auto-start</span>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setSoundEnabled(!soundEnabled)}
                  className="doc-tool-btn"
                >
                  Chime: {soundEnabled ? 'On' : 'Muted'}
                </button>
                <button
                  type="button"
                  onClick={() => setAutoStart(!autoStart)}
                  className="doc-tool-btn"
                >
                  Auto-next: {autoStart ? 'On' : 'Off'}
                </button>
              </div>
            </div>

            <div className="settings-row mt-4 pt-3">
              <div className="flex items-center gap-2">
                <Snowflake size={15} aria-hidden="true" />
                <div>
                  <div className="text-[0.85rem] font-bold">Background Snowfall</div>
                  <div className="text-[0.76rem] opacity-75">
                    Theme-matched snow falls behind the card, gathers on top, and sheds off the sides.
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {settings.snowEffect && (
                  <select
                    aria-label="Snowfall density"
                    value={settings.snowIntensity}
                    onChange={(e) =>
                      updateAccountSettings({ snowIntensity: e.target.value as SnowIntensity })
                    }
                    className="settings-select"
                  >
                    <option value="gentle">Gentle</option>
                    <option value="balanced">Balanced</option>
                    <option value="blizzard">Cozy Flurry</option>
                  </select>
                )}
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.snowEffect}
                  onClick={() => updateAccountSettings({ snowEffect: !settings.snowEffect })}
                  className="doc-tool-btn"
                >
                  {settings.snowEffect ? 'Snow On' : 'Snow Off'}
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    </m.section>
  );
}
