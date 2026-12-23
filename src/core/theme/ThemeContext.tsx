import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { getLocalStorageJson, getPrivateAccountId } from '../storage/scope';
import { isAccountLoaded } from '../storage/accountStore';

export type AppView = 'home' | 'pomodoro' | 'reminder' | 'notes' | 'settings' | 'about';
export type ServiceKey = 'pomodoro' | 'reminder' | 'notes';
export type ThemeMode = 'light' | 'dark';
export type ThemePalette = 'monochrome' | 'classic' | 'matcha' | 'sandstone' | 'lavender';

export type ThemeMap = Record<ServiceKey, ThemeMode>;

export type SnowIntensity = 'gentle' | 'balanced' | 'blizzard';

export interface AccountSettings {
  palette: ThemePalette;
  homeMode: ThemeMode;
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

export const THEME_PALETTE_OPTIONS: PaletteCatalogEntry[] = [
  {
    id: 'monochrome',
    name: 'Studio Monochrome',
    lightLabel: 'Crisp Paper',
    darkLabel: 'Obsidian Noir',
    description: 'High-contrast white & black by day; matte black & crisp white by night.',
    lightSwatches: ['#f4f4f5', '#ffffff', '#09090b'],
    darkSwatches: ['#09090b', '#141416', '#fafafa']
  },
  {
    id: 'classic',
    name: 'Classic Ocean',
    lightLabel: 'Ocean Frost',
    darkLabel: 'Midnight Ink',
    description: 'Deep ocean teal & ice-white cards by day; obsidian, gold & cobalt by night.',
    lightSwatches: ['#073a53', '#f8fbfd', '#b04648'],
    darkSwatches: ['#0e0f12', '#1d1f25', '#ddb038']
  },
  {
    id: 'matcha',
    name: 'Matcha Sage',
    lightLabel: 'Morning Matcha',
    darkLabel: 'Deep Moss',
    description: 'Botanical sage mist & oat cream cards in light; pine night & fern glow in dark.',
    lightSwatches: ['#d3e3d6', '#fbfcf7', '#256d47'],
    darkSwatches: ['#0b1710', '#16291e', '#52c480']
  },
  {
    id: 'sandstone',
    name: 'Desert Sandstone',
    lightLabel: 'Sunlit Clay',
    darkLabel: 'Volcanic Amber',
    description: 'Warm sandstone & parchment in light; basalt umber & amber fire in dark.',
    lightSwatches: ['#efe1cf', '#fffcf6', '#b64b26'],
    darkSwatches: ['#17110e', '#261b16', '#f29e38']
  },
  {
    id: 'lavender',
    name: 'Lavender Dusk',
    lightLabel: 'Periwinkle Air',
    darkLabel: 'Obsidian Plum',
    description: 'Cool lilac mist & porcelain cloud in light; aubergine & electric orchid in dark.',
    lightSwatches: ['#e5e2f6', '#fcfbff', '#5942c4'],
    darkSwatches: ['#110d1f', '#1e1836', '#9c88ff']
  }
];

const THEME_STORAGE_KEY = STORAGE_KEYS.THEMES;
const ACCOUNT_SETTINGS_KEY = STORAGE_KEYS.ACCOUNT_SETTINGS;

const DEFAULT_THEMES: ThemeMap = {
  pomodoro: 'light',
  reminder: 'light',
  notes: 'light'
};

const DEFAULT_ACCOUNT_SETTINGS: AccountSettings = {
  palette: 'monochrome',
  homeMode: 'light',
  voiceLang: 'en-US',
  snowEffect: true,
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
    homeMode: raw?.homeMode === 'dark' ? 'dark' : 'light',
    voiceLang:
      typeof raw?.voiceLang === 'string' && raw.voiceLang.trim() ? raw.voiceLang.trim() : 'en-US',
    snowEffect: raw?.snowEffect !== false,
    snowIntensity: normalizeSnowIntensity(raw?.snowIntensity),
    updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : 0
  };
}

// Only the colours of the signed-in account, so the page does not flash before settings
// load. public/theme-init.js reads it too. Removed at sign-out.
const LOOK_KEY = 'karthik_playground_look_v1';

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

interface ThemeContextValue {
  themes: ThemeMap;
  settings: AccountSettings;
  effectivePalette: ThemePalette;
  previewPalette: ThemePalette | null;
  setPreviewPalette: (palette: ThemePalette | null) => void;
  toggleTheme: (service: ServiceKey) => void;
  getTheme: (service: ServiceKey) => ThemeMode;
  setPalette: (palette: ThemePalette) => void;
  setHomeMode: (mode: ThemeMode) => void;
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
  const [themes, setThemes] = useState<ThemeMap>(() => {
    try {
      const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<ThemeMap>;
        return {
          pomodoro: parsed.pomodoro === 'dark' ? 'dark' : 'light',
          reminder: parsed.reminder === 'dark' ? 'dark' : 'light',
          notes: parsed.notes === 'dark' ? 'dark' : 'light'
        };
      }
    } catch {
      // Use defaults.
    }
    return DEFAULT_THEMES;
  });

  const [settings, setSettings] = useState<AccountSettings>(readSyncSettingsHint);
  const [previewPalette, setPreviewPalette] = useState<ThemePalette | null>(null);
  const effectivePalette = previewPalette ?? settings.palette;

  useEffect(() => {
    let mounted = true;
    localStore.get<ThemeMap>(THEME_STORAGE_KEY, DEFAULT_THEMES).then((stored) => {
      if (!mounted) return;
      setThemes({
        pomodoro: stored.pomodoro === 'dark' ? 'dark' : 'light',
        reminder: stored.reminder === 'dark' ? 'dark' : 'light',
        notes: stored.notes === 'dark' ? 'dark' : 'light'
      });
    });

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

  useEffect(() => {
    const body = document.body;
    const effectiveMode: ThemeMode =
      activeView === 'pomodoro' || activeView === 'reminder' || activeView === 'notes'
        ? themes[activeView]
        : settings.homeMode;

    body.setAttribute('data-view', activeView);
    body.setAttribute('data-theme-palette', effectivePalette);
    body.setAttribute('data-active-mode', effectiveMode);
    body.setAttribute('data-home-theme', settings.homeMode);
    body.setAttribute('data-pomo-theme', themes.pomodoro);
    body.setAttribute('data-rem-theme', themes.reminder);
    body.setAttribute('data-notes-theme', themes.notes);
  }, [activeView, effectivePalette, settings.homeMode, themes]);

  const toggleTheme = useCallback((service: ServiceKey) => {
    setThemes((prev) => {
      const next: ThemeMap = {
        ...prev,
        [service]: prev[service] === 'dark' ? 'light' : 'dark'
      };
      void localStore.set(THEME_STORAGE_KEY, next);
      return next;
    });
  }, []);

  const getTheme = useCallback((service: ServiceKey) => themes[service], [themes]);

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

  const setHomeMode = useCallback(
    (homeMode: ThemeMode) => updateAccountSettings({ homeMode }),
    [updateAccountSettings]
  );

  return (
    <ThemeContext.Provider
      value={{
        themes,
        settings,
        effectivePalette,
        previewPalette,
        setPreviewPalette,
        toggleTheme,
        getTheme,
        setPalette,
        setHomeMode,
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
