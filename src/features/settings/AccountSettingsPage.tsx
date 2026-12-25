import { useAuth } from '../../core/auth/AuthContext';
import { DeleteAccount } from '../../core/auth/DeleteAccount';
import { PageHeader } from '../../core/ui/PageHeader';
import { RoundLength, usePomodoroContext } from '../pomodoro/provider';
import { AccountGroup } from './AccountGroup';
import { ClearGuestWorkspace, DataGroup } from './DataGroup';
import { LookGroup } from './LookGroup';
import { PrivacyGroup } from './PrivacyGroup';
import { SettingGroup, SettingRow, SettingSwitch } from './SettingRow';
import './settings.css';

/** The same choices as behind ⋯ on the timer page. It is here because only this file may know the timer. */
function TimerGroup() {
  const { soundEnabled, autoStart, setSoundEnabled, setAutoStart } = usePomodoroContext();
  return (
    <SettingGroup name="Focus Timer">
      <SettingRow name="Minutes" hint="The same as on the timer page." wide>
        <label className="settings-num">
          Focus
          <RoundLength mode="focus" />
        </label>
        <label className="settings-num">
          Short break
          <RoundLength mode="short" />
        </label>
        <label className="settings-num">
          Long break
          <RoundLength mode="long" />
        </label>
      </SettingRow>
      <SettingSwitch
        name="Chime"
        hint="A soft sound when a round ends."
        on={soundEnabled}
        onChange={setSoundEnabled}
      />
      <SettingSwitch name="Start the next round by itself" on={autoStart} onChange={setAutoStart} />
    </SettingGroup>
  );
}

export function AccountSettingsPage({ onBackHome }: { onBackHome: () => void }) {
  const { status, user, guestId, providerName } = useAuth();
  const account = status === 'authenticated' ? user : null;
  return (
    <section className="page settings" aria-label="Settings">
      <PageHeader title="Settings" />
      <AccountGroup onBackHome={onBackHome} />
      <LookGroup />
      <TimerGroup />
      <PrivacyGroup />
      <DataGroup />
      {/* What cannot be taken back stands apart from everything else, at the very end. */}
      {!account ? (
        <div className="settings-end">
          <ClearGuestWorkspace />
        </div>
      ) : (
        account.provider === 'supabase' && (
          <div className="settings-end">
            <DeleteAccount key={account.id} />
          </div>
        )
      )}
      <p className="settings-foot hint">
        {!account
          ? `Your guest number: ${guestId.slice(0, 12)}`
          : `Your account is kept in ${providerName === 'supabase' ? 'Supabase Cloud' : 'an encrypted vault on this device'}.`}
      </p>
    </section>
  );
}
