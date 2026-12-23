import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { STORAGE_KEYS, LOOK_KEY } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { getLocalStorageJson, getPrivateAccountId } from '../storage/scope';
import { isAccountLoaded } from '../storage/accountStore';

export type AppView = 'home' | 'pomodoro' | 'reminder' | 'notes' | 'settings' | 'about';
export type ServiceKey = 'pomodoro' | 'reminder' | 'notes';
export type ThemeMode = 'light' | 'dark';
/** What the person picked. `system` follows the phone or computer. */
export type ModeChoice = ThemeMode | 'system';
export type ThemePalette = 'monochrome' | 'classic' | 'matcha' | 'sandstone' | 'lavender';

export type SnowIntensity = 'gentle' | 'balanced' | 'blizzard';

export interface AccountSettings {
  palette: ThemePalette;
  /** Light or dark for the whole app. The name is from when each page had its own. */
  homeMode: ModeChoice;
  voiceLang: string;
  snowEffect: boolean;
  snowIntensity: SnowIntensity;
  updatedAt: number;
}

export interface PaletteCatalogEntry {
  id: ThemePalette;
  name: string;
  lightLabel: string;
  darkLabel: string;
  description: string;
  lightSwatches: [string, string, string];
  darkSwatches: [string, string, string];
}

/** The small samples in Settings: page, quiet fill and main colour, as in styles/tokens.css. */
export const THEME_PALETTE_OPTIONS: PaletteCatalogEntry[] = [
  {
    id: 'monochrome',
    name: 'Studio Monochrome',
    lightLabel: 'Paper',
    darkLabel: 'Ink',
    description: 'White paper and soft black. No colour asks for attention.',
    lightSwatches: ['#ffffff', '#f5f5f3', '#2b2a27'],
    darkSwatches: ['#191918', '#282826', '#e8e7e3']
  },
  {
    id: 'classic',
    name: 'Classic Ocean',
    lightLabel: 'Sea ice',
    darkLabel: 'Ink and brass',
    description: 'Pale ice with deep-water blue by day. Ink with brass by night.',
    lightSwatches: ['#f8fbfc', '#ecf3f7', '#0f5a7a'],
    darkSwatches: ['#15171c', '#252931', '#dcb75f']
  },
  {
    id: 'matcha',
    name: 'Matcha Sage',
    lightLabel: 'Morning sage',
    darkLabel: 'Deep moss',
    description: 'A breath of green on light paper by day. Moss by night.',
    lightSwatches: ['#fafcf8', '#eef4ea', '#2c6e4b'],
    darkSwatches: ['#131a16', '#222d27', '#7fc99e']
  },
  {
    id: 'sandstone',
    name: 'Desert Sandstone',
    lightLabel: 'Warm clay',
    darkLabel: 'Ember',
    description: 'Warm paper and burnt clay by day. Low embers by night.',
    lightSwatches: ['#fdfaf6', '#f6eee4', '#a34a26'],
    darkSwatches: ['#1b1714', '#2d2722', '#e6a468']
  },
  {
    id: 'lavender',
    name: 'Lavender Dusk',
    lightLabel: 'Periwinkle',
    darkLabel: 'Plum',
    description: 'Cool lilac paper by day. Dusky plum by night.',
    lightSwatches: ['#fbfaff', '#f1eefb', '#5a47b5'],
    darkSwatches: ['#18161f', '#2a2636', '#ab9df1']
  }
];

const ACCOUNT_SETTINGS_KEY = STORAGE_KEYS.ACCOUNT_SETTINGS;

const DEFAULT_ACCOUNT_SETTINGS: AccountSettings = {
  palette: 'monochrome',
  homeMode: 'system',
  voiceLang: 'en-US',
  snowEffect: false,
  snowIntensity: 'balanced',
  updatedAt: 0
};

function normalizePalette(raw: unknown): ThemePalette {
  return raw === 'classic' || raw === 'matcha' || raw === 'sandstone' || raw === 'lavender'
    ? raw
    : 'monochrome';
}

function normalizeSnowIntensity(raw: unknown): SnowIntensity {
  return raw === 'gentle' || raw === 'blizzard' ? raw : 'balanced';
}

function normalizeAccountSettings(raw: Partial<AccountSettings> | null | undefined): AccountSettings {
  return {
    palette: normalizePalette(raw?.palette),
    homeMode: raw?.homeMode === 'dark' || raw?.homeMode === 'light' ? raw.homeMode : 'system',
    voiceLang:
      typeof raw?.voiceLang === 'string' && raw.voiceLang.trim() ? raw.voiceLang.trim() : 'en-US',
    snowEffect: raw?.snowEffect === true,
    snowIntensity: normalizeSnowIntensity(raw?.snowIntensity),
    updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : 0
  };
}

// Only the colours of the signed-in account, so the page does not flash before settings
// load. public/theme-init.js reads it too. Removed at sign-out.

function rememberLook({ palette, homeMode }: AccountSettings): void {
  try {
    if (getPrivateAccountId(ACCOUNT_SETTINGS_KEY)) {
      window.localStorage.setItem(LOOK_KEY, JSON.stringify({ palette, homeMode }));
    } else {
      window.localStorage.removeItem(LOOK_KEY);
    }
  } catch {
    // Ignore storage errors.
  }
}

function readSyncSettingsHint(): AccountSettings {
  let look: Partial<AccountSettings> | null = null;
  try {
    if (getPrivateAccountId(ACCOUNT_SETTINGS_KEY)) look = JSON.parse(window.localStorage.getItem(LOOK_KEY) ?? 'null');
  } catch {
    // Use defaults.
  }
  return normalizeAccountSettings(getLocalStorageJson(ACCOUNT_SETTINGS_KEY, look ?? DEFAULT_ACCOUNT_SETTINGS));
}

const DEVICE_DARK = '(prefers-color-scheme: dark)';

/** Whether the phone or computer itself is set to dark, also when that changes. */
function useDeviceDark(): boolean {
  const [dark, setDark] = useState(() => window.matchMedia?.(DEVICE_DARK).matches ?? false);
  useEffect(() => {
    const media = window.matchMedia?.(DEVICE_DARK);
    if (!media) return;
    const changed = () => setDark(media.matches);
    media.addEventListener('change', changed);
    return () => media.removeEventListener('change', changed);
  }, []);
  return dark;
}

interface ThemeContextValue {
  settings: AccountSettings;
  /** Light or dark right now, after `system` was looked up. */
  mode: ThemeMode;
  effectivePalette: ThemePalette;
  previewPalette: ThemePalette | null;
  setPreviewPalette: (palette: ThemePalette | null) => void;
  setPalette: (palette: ThemePalette) => void;
  setMode: (choice: ModeChoice) => void;
  updateAccountSettings: (patch: Partial<Omit<AccountSettings, 'updatedAt'>>) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({
  activeView,
  children
}: {
  activeView: AppView;
  children: ReactNode;
}) {
  const [settings, setSettings] = useState<AccountSettings>(readSyncSettingsHint);
  const [previewPalette, setPreviewPalette] = useState<ThemePalette | null>(null);
  const effectivePalette = previewPalette ?? settings.palette;
  const deviceDark = useDeviceDark();
  const mode: ThemeMode =
    settings.homeMode === 'system' ? (deviceDark ? 'dark' : 'light') : settings.homeMode;

  useEffect(() => {
    let mounted = true;
    const loadSettings = () => {
      localStore
        .get<Partial<AccountSettings>>(ACCOUNT_SETTINGS_KEY, DEFAULT_ACCOUNT_SETTINGS)
        .then((stored) => {
          // Keep the remembered colours until the account's own settings arrive.
          if (!mounted || (getPrivateAccountId(ACCOUNT_SETTINGS_KEY) && !isAccountLoaded())) return;
          const next = normalizeAccountSettings(stored);
          rememberLook(next);
          setSettings(next);
        });
    };
    loadSettings();

    window.addEventListener('playground:storage-scope-changed', loadSettings);
    return () => {
      mounted = false;
      window.removeEventListener('playground:storage-scope-changed', loadSettings);
    };
  }, []);

  // Before the page is painted, so nothing is shown in the wrong colours first.
  useLayoutEffect(() => {
    const body = document.body;
    body.setAttribute('data-view', activeView);
    body.setAttribute('data-theme-palette', effectivePalette);
    body.setAttribute('data-active-mode', mode);
    // The bar of a phone's browser takes the colour of the page.
    const page = getComputedStyle(body).getPropertyValue('--pal-bg').trim();
    if (page) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', page);
  }, [activeView, effectivePalette, mode]);

  const updateAccountSettings = useCallback(
    (patch: Partial<Omit<AccountSettings, 'updatedAt'>>) => {
      setSettings((prev) => {
        const next = normalizeAccountSettings({
          ...prev,
          ...patch,
          updatedAt: Date.now()
        });
        void localStore.set(ACCOUNT_SETTINGS_KEY, next);
        rememberLook(next);
        return next;
      });
    },
    []
  );

  const setPalette = useCallback(
    (palette: ThemePalette) => updateAccountSettings({ palette }),
    [updateAccountSettings]
  );

  const setMode = useCallback(
    (homeMode: ModeChoice) => updateAccountSettings({ homeMode }),
    [updateAccountSettings]
  );

  return (
    <ThemeContext.Provider
      value={{
        settings,
        mode,
        effectivePalette,
        previewPalette,
        setPreviewPalette,
        setPalette,
        setMode,
        updateAccountSettings
      }}
    >
      {children}
    </ThemeContext.Provider>
  );
}

export function useAppTheme(): ThemeContextValue {
  const ctx = useContext(ThemeContext);
  if (!ctx) {
    throw new Error('useAppTheme must be used inside ThemeProvider');
  }
  return ctx;
}

export function useOptionalAppTheme(): ThemeContextValue | null {
  return useContext(ThemeContext);
}
