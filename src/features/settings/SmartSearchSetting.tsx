import { useServerSearch } from '../../core/search/useServerSearch';
import { SettingRow, SettingSwitch } from './SettingRow';

/** Turns smart search on our own server on or off. Not shown to accounts that cannot use it. */
export function SmartSearchSetting() {
  const { state, choose, retry } = useServerSearch();
  if (state === 'none' || state === 'checking') return null;
  if (state === 'failed') {
    return (
      <SettingRow name="Smart Search" hint="We could not reach the server, so your choice may not be saved.">
        <button type="button" onClick={retry} className="btn">
          Try again
        </button>
      </SettingRow>
    );
  }
  return (
    <SettingSwitch
      id="setting-smart-search"
      name="Smart Search"
      hint={
        'Finds what you mean. For this, our own server reads your notes, reminders and searches. ' +
        'No AI company sees them. Turning it off deletes what our server made for search.'
      }
      on={state === 'on' || state === 'resting'}
      onChange={(on) => void choose(on)}
    />
  );
}
