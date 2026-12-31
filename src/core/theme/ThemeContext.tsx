import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useState, type ReactNode } from 'react';
import { cleanCalledName } from '../auth/calledName';
import { STORAGE_KEYS, LOOK_KEY } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { getLocalStorageJson, getPrivateAccountId } from '../storage/scope';
import { isAccountLoaded } from '../storage/accountStore';

export type AppView = 'home' | 'calendar' | 'pomodoro' | 'reminder' | 'notes' | 'finance' | 'settings' | 'about';
export type ServiceKey = 'calendar' | 'pomodoro' | 'reminder' | 'notes' | 'finance';
export type ThemeMode = 'light' | 'dark';
/** What the person picked. `system` follows the phone or computer. */
export type ModeChoice = ThemeMode | 'system';
export type ThemePalette = 'velvet' | 'monochrome' | 'classic' | 'matcha' | 'sandstone' | 'lavender';

/**
 * What lies behind Home: the picture in the colours of the look (`picture`), or only its colours (`colors`).
 * `plain` is white by day and black by night in the whole app. The look somebody chose is kept for later.
 */
export type Backdrop = 'picture' | 'colors' | 'plain';
export const BACKDROP_OPTIONS: ReadonlyArray<{ id: Backdrop; name: string; about: string }> = [
  { id: 'picture', name: 'Picture', about: 'The sea, in the colors of your theme' },
  { id: 'colors', name: 'Only colors', about: 'Your theme without the picture' },
  { id: 'plain', name: 'Plain', about: 'White by day, black by night, everywhere' }
];

export type SnowIntensity = 'gentle' | 'balanced' | 'blizzard';

export interface AccountSettings {
  palette: ThemePalette;
  /** Light or dark for the whole app. The name is from when each page had its own. */
  homeMode: ModeChoice;
  backdrop: Backdrop;
  voiceLang: string;
  snowEffect: boolean;
  snowIntensity: SnowIntensity;
  /** What to call them, once it was changed in Settings. Empty means by their username. See `nameFor`. */
  callMe?: string;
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
    id: 'velvet',
    name: 'Plum Velvet',
    lightLabel: 'Lilac paper',
    darkLabel: 'Plum and brass',
    description: 'Pale lilac and ink by day. Dark plum with brass by night.',
    lightSwatches: ['#f4f2f9', '#e8e3f3', '#3a2e78'],
    darkSwatches: ['#100f17', '#201d2d', '#ecce97']
  },
  {
    id: 'monochrome',
    name: 'Studio Monochrome',
    lightLabel: 'Paper',
    darkLabel: 'Ink',
    description: 'White by day, black by night, and greys. No colour asks for attention.',
    lightSwatches: ['#ffffff', '#ebebf0', '#000000'],
    darkSwatches: ['#000000', '#2c2c2e', '#ffffff']
  },
  {
    id: 'classic',
    name: 'Classic Ocean',
    lightLabel: 'Mist',
    darkLabel: 'Deep water',
    description: 'Sea mist and deep blue by day. The deep water itself by night.',
    lightSwatches: ['#edf4f7', '#dfebf0', '#0b5270'],
    darkSwatches: ['#0b202c', '#163a4b', '#93d2e8']
  },
  {
    id: 'matcha',
    name: 'Matcha Sage',
    lightLabel: 'Morning sage',
    darkLabel: 'Deep moss',
    description: 'Soft leaf green on light paper by day. Moss by night.',
    lightSwatches: ['#f2f6ed', '#e4eddc', '#2f6a49'],
    darkSwatches: ['#121c17', '#1f3028', '#a3d6b2']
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
  palette: 'velvet',
  homeMode: 'system',
  backdrop: 'picture',
  voiceLang: 'en-US',
  snowEffect: false,
  snowIntensity: 'balanced',
  updatedAt: 0
};

/** What somebody chose stays. The default is only for people who never chose, and for damaged settings. */
function normalizePalette(raw: unknown): ThemePalette {
  return THEME_PALETTE_OPTIONS.find((look) => look.id === raw)?.id ?? DEFAULT_ACCOUNT_SETTINGS.palette;
}

function normalizeSnowIntensity(raw: unknown): SnowIntensity {
  return raw === 'gentle' || raw === 'blizzard' ? raw : 'balanced';
}

function normalizeAccountSettings(raw: Partial<AccountSettings> | null | undefined): AccountSettings {
  return {
    palette: normalizePalette(raw?.palette),
    homeMode: raw?.homeMode === 'dark' || raw?.homeMode === 'light' ? raw.homeMode : 'system',
    backdrop: BACKDROP_OPTIONS.find(({ id }) => id === raw?.backdrop)?.id ?? DEFAULT_ACCOUNT_SETTINGS.backdrop,
    voiceLang:
      typeof raw?.voiceLang === 'string' && raw.voiceLang.trim() ? raw.voiceLang.trim() : 'en-US',
    snowEffect: raw?.snowEffect === true,
    snowIntensity: normalizeSnowIntensity(raw?.snowIntensity),
    ...(typeof raw?.callMe === 'string' && { callMe: cleanCalledName(raw.callMe) }),
    updatedAt: typeof raw?.updatedAt === 'number' ? raw.updatedAt : 0
  };
}

// Only the colours of the signed-in account, so the page does not flash before settings
// load. public/theme-init.js reads it too. Removed at sign-out.

function rememberLook({ palette, homeMode, backdrop }: AccountSettings): void {
  try {
    if (getPrivateAccountId(ACCOUNT_SETTINGS_KEY)) {
      window.localStorage.setItem(LOOK_KEY, JSON.stringify({ palette, homeMode, backdrop }));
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

/** What is up in the picture at that time. From five in the evening until four in the morning it is the moon. */
export function skyAt(time: Date): 'sun' | 'moon' {
  const hour = time.getHours();
  return hour >= 4 && hour < 17 ? 'sun' : 'moon';
}

/** The sky right now, also when the page stays open into the evening or wakes up the next morning. */
function useSky() {
  const [sky, setSky] = useState(() => skyAt(new Date()));
  useEffect(() => {
    const look = () => setSky(skyAt(new Date()));
    const everyMinute = window.setInterval(look, 60_000);
    document.addEventListener('visibilitychange', look);
    return () => {
      window.clearInterval(everyMinute);
      document.removeEventListener('visibilitychange', look);
    };
  }, []);
  return sky;
}

interface ThemeContextValue {
  settings: AccountSettings;
  /** The look that is on: the chosen one, or the one without colours while it is plain. */
  palette: ThemePalette;
  /** Light or dark right now, after `system` was looked up. */
  mode: ThemeMode;
  effectivePalette: ThemePalette;
  previewPalette: ThemePalette | null;
  setPreviewPalette: (palette: ThemePalette | null) => void;
  setPalette: (palette: ThemePalette) => void;
  setMode: (choice: ModeChoice) => void;
  /** Light or dark with one press: always the one that is not there now. */
  switchMode: () => void;
  updateAccountSettings: (patch: Partial<Omit<AccountSettings, 'updatedAt'>>) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

/** The bar of a phone's browser takes the colour of the page, and that of the sky where a picture reaches up to it. */
export function colourBrowserBar(): void {
  const { view, backdrop } = document.body.dataset;
  const hasSky = (view === 'home' && backdrop === 'picture') || document.querySelector('[data-sidebar=full]');
  const colour = getComputedStyle(document.body).getPropertyValue(hasSky ? '--air-top' : '--pal-bg').trim();
  if (colour) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', colour);
}

export function ThemeProvider({
  activeView,
  children
}: {
  activeView: AppView;
  children: ReactNode;
}) {
  const [settings, setSettings] = useState<AccountSettings>(readSyncSettingsHint);
  const [previewPalette, setPreviewPalette] = useState<ThemePalette | null>(null);
  const { backdrop } = settings;
  const palette = backdrop === 'plain' ? 'monochrome' : settings.palette;
  const effectivePalette = previewPalette ?? palette;
  const sky = useSky();
  const device: ThemeMode = useDeviceDark() ? 'dark' : 'light';
  const mode = settings.homeMode === 'system' ? device : settings.homeMode;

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
    document.body.setAttribute('data-view', activeView);
  }, [activeView]);
  useLayoutEffect(() => {
    const body = document.body;
    // Day and night change at once, everywhere. Without this each part would fade in its own time.
    body.classList.add('is-switching');
    body.setAttribute('data-theme-palette', effectivePalette);
    body.setAttribute('data-active-mode', mode);
    body.setAttribute('data-backdrop', backdrop);
    body.setAttribute('data-sky', sky);
    colourBrowserBar();
    // Asking for a size lets the browser take over the new colours now, while nothing may fade.
    void body.offsetHeight;
    body.classList.remove('is-switching');
  }, [effectivePalette, mode, backdrop, sky, activeView]);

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
    // Whoever picks a look wants to see it, so it is not plain any more.
    (chosen: ThemePalette) =>
      updateAccountSettings({ palette: chosen, ...(backdrop === 'plain' && { backdrop: 'colors' as const }) }),
    [updateAccountSettings, backdrop]
  );

  const setMode = useCallback(
    (homeMode: ModeChoice) => updateAccountSettings({ homeMode }),
    [updateAccountSettings]
  );

  // Back to what the device shows also means to follow it again. Otherwise pressing twice in the
  // daytime would keep the app light at night.
  const switchMode = useCallback(
    () => setMode(mode !== device ? 'system' : mode === 'dark' ? 'light' : 'dark'),
    [mode, device, setMode]
  );

  return (
    <ThemeContext.Provider
      value={{
        settings,
        palette,
        mode,
        effectivePalette,
        previewPalette,
        setPreviewPalette,
        setPalette,
        setMode,
        switchMode,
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
