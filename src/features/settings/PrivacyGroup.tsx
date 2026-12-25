import { useAppTheme } from '../../core/theme/ThemeContext';
import { ActionDiarySetting } from './diary/ActionDiarySetting';
import { SettingGroup, SettingRow } from './SettingRow';
import { SmartSearchSetting } from './SmartSearchSetting';

const VOICE_LANGUAGE_OPTIONS = [
  { code: 'en-US', label: 'English (US)' },
  { code: 'en-GB', label: 'English (UK)' },
  { code: 'en-IN', label: 'English (India)' },
  { code: 'es-ES', label: 'Spanish (ES)' },
  { code: 'fr-FR', label: 'French (FR)' },
  { code: 'de-DE', label: 'German (DE)' }
];

/** What reads your words and what does not, and the language you speak to the app. */
export function PrivacyGroup() {
  const { settings, updateAccountSettings } = useAppTheme();
  return (
    <SettingGroup name="Privacy and dictation">
      <SettingRow
        name="Made on this device"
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
      <SmartSearchSetting />
      <ActionDiarySetting />
      <SettingRow name="Dictation language" hint="Needs a browser that can listen on this device." wide>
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
    </SettingGroup>
  );
}
