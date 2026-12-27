import { useState } from 'react';
import type { AuthUser } from '../../core/auth/AuthAdapter';
import { useAuth } from '../../core/auth/AuthContext';
import { reasonOf } from '../../core/auth/reasonOf';
import { sendSupabasePasswordReset } from '../../core/auth/supabaseAuthAdapter';
import { AvatarEditor } from '../../core/avatar/AvatarEditor';
import { E2eeSettingsSection } from './E2eeSettingsSection';
import { SettingRow, type Answer } from './SettingRow';

/** Who you are here, your devices, the private vault and the password. */
export function AccountGroup({ onBackHome }: { onBackHome: () => void }) {
  const { status, user, openAuthModal } = useAuth();
  // With another account it starts anew, so nobody reads an address or a key of somebody else.
  if (status === 'authenticated' && user) return <Account key={user.id} user={user} onBackHome={onBackHome} />;
  return (
    <section className="settings-group">
      <div className="settings-who">
        <h2 className="settings-name">Guest session</h2>
        <p className="hint">Your work is saved on this device only. Sign in to have it on your other devices too.</p>
        <button type="button" onClick={() => openAuthModal('signin')} className="btn btn-primary">
          Sign in or sign up
        </button>
      </div>
    </section>
  );
}

function Account({ user, onBackHome }: { user: AuthUser; onBackHome: () => void }) {
  const { providerName, syncStatus, syncNow, signOut } = useAuth();
  const [resetBusy, setResetBusy] = useState(false);
  const [resetAnswer, setResetAnswer] = useState<Answer | null>(null);
  const inCloud = user.provider === 'supabase';
  const syncing = syncStatus.state === 'syncing';
  const syncFailed = syncStatus.state === 'error';

  const handlePasswordReset = async () => {
    if (!user.email || resetBusy) return;
    setResetBusy(true);
    setResetAnswer(null);
    try {
      await sendSupabasePasswordReset(user.email);
      setResetAnswer({ words: `Reset link sent to ${user.email}` });
    } catch (err) {
      setResetAnswer({
        words: reasonOf(err, 'Unable to send reset email right now.'),
        failed: true
      });
    } finally {
      setResetBusy(false);
    }
  };

  return (
    <section className="settings-group">
      <div className="settings-who has-picture">
        <AvatarEditor uid={user.id} />
        <h2 className="settings-name">@{user.username}</h2>
        <p className="hint">{user.email}</p>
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
      </div>

      <SettingRow
        name="Sync"
        hint={
          syncFailed ? (
            // Honey, like "Sync issue" in the menu: nothing is lost, it only waits.
            <span className="is-late">{syncStatus.lastError || 'Sync unavailable'}</span>
          ) : syncStatus.lastSyncedAt ? (
            `Last synced at ${new Date(syncStatus.lastSyncedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
          ) : (
            'Syncs by itself when you are online'
          )
        }
      >
        <button type="button" onClick={() => void syncNow()} disabled={syncing} className="btn">
          {syncing ? 'Syncing…' : syncFailed ? 'Retry sync' : 'Sync now'}
        </button>
      </SettingRow>
      {inCloud && (
        <SettingRow name="This browser" hint="Your other devices stay signed in.">
          <button type="button" className="btn" onClick={() => void signOut('local')}>
            Sign out here
          </button>
        </SettingRow>
      )}
      {inCloud && <E2eeSettingsSection userId={user.id} />}
      {providerName === 'supabase' && user.email && (
        <SettingRow
          name="Password"
          hint={`Send a secure password reset link to ${user.email}.`}
          answer={resetAnswer}
        >
          {/* Not `disabled`: that would take the keyboard away from it. */}
          <button type="button" aria-disabled={resetBusy} onClick={() => void handlePasswordReset()} className="btn">
            {resetBusy ? 'Sending…' : 'Send reset email'}
          </button>
        </SettingRow>
      )}
    </section>
  );
}
