import {
  BACKDROP_OPTIONS,
  THEME_PALETTE_OPTIONS,
  useAppTheme,
  type ModeChoice,
  type SnowIntensity
} from '../../core/theme/ThemeContext';
import { SettingGroup, SettingRow, SettingSwitch } from './SettingRow';
import { ThemePicker } from './ThemePicker';

const MODES: Array<{ id: ModeChoice; label: string }> = [
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'system', label: 'Match device' }
];

/** Light or dark, what lies behind Home, the six looks and the snow. */
export function LookGroup() {
  const { settings, palette, setMode, previewPalette, updateAccountSettings } = useAppTheme();
  const tried = THEME_PALETTE_OPTIONS.find((look) => look.id === previewPalette && look.id !== palette);
  return (
    <SettingGroup name="Look">
      <SettingRow name="Light or dark" wide>
        <div className="seg">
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
      <SettingRow name="Background" hint={BACKDROP_OPTIONS.find(({ id }) => id === settings.backdrop)?.about} wide>
        <div className="seg">
          {BACKDROP_OPTIONS.map(({ id, name }) => (
            <button key={id} type="button" aria-pressed={settings.backdrop === id} onClick={() => updateAccountSettings({ backdrop: id })}>
              {name}
            </button>
          ))}
        </div>
      </SettingRow>
      <SettingRow
        name="Colors"
        hint={
          // Only a mouse can rest on something.
          <span className="settings-mouse">
            {tried ? `This is ${tried.name}. Press it to keep it.` : 'Rest the mouse on one to try it. Press it to keep it.'}
          </span>
        }
        below={<ThemePicker />}
      />
      <SettingSwitch
        name="Snow"
        hint="Light snow falls slowly behind your pages."
        on={settings.snowEffect}
        onChange={(snowEffect) => updateAccountSettings({ snowEffect })}
        more={
          <label className="settings-more">
            How much snow
            <select
              value={settings.snowIntensity}
              onChange={(e) => updateAccountSettings({ snowIntensity: e.target.value as SnowIntensity })}
              className="field"
            >
              <option value="gentle">Gentle</option>
              <option value="balanced">Balanced</option>
              <option value="blizzard">Cozy flurry</option>
            </select>
          </label>
        }
      />
    </SettingGroup>
  );
}
