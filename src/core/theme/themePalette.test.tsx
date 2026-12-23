// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../storage/keys';
import { getLocalStorageJson, setActiveUserScopeId } from '../storage/scope';
import {
  THEME_PALETTE_OPTIONS,
  ThemeProvider,
  useAppTheme
} from './ThemeContext';
import { getSnowThemeStyle } from '../ui/SnowfallLayer';

function PaletteHarness() {
  const {
    settings,
    effectivePalette,
    setPreviewPalette,
    setPalette,
    setHomeMode,
    updateAccountSettings
  } = useAppTheme();
  return (
    <div>
      <span data-testid="palette">{settings.palette}</span>
      <span data-testid="effective-palette">{effectivePalette}</span>
      <span data-testid="home-mode">{settings.homeMode}</span>
      <span data-testid="voice-lang">{settings.voiceLang}</span>
      <span data-testid="snow-intensity">{settings.snowIntensity}</span>
      <button type="button" onClick={() => setPalette('matcha')}>
        matcha
      </button>
      <button type="button" onMouseEnter={() => setPreviewPalette('lavender')} onMouseLeave={() => setPreviewPalette(null)}>
        hover-lavender
      </button>
      <button type="button" onClick={() => setHomeMode('dark')}>
        dark
      </button>
      <button
        type="button"
        onClick={() =>
          updateAccountSettings({
            voiceLang: 'en-IN',
            snowIntensity: 'blizzard'
          })
        }
      >
        prefs
      </button>
    </div>
  );
}

describe('Account Settings & 5 Named Light/Dark Theme Palettes', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    setActiveUserScopeId(null);
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    document.body.innerHTML = '';
  });

  it('defines 5 distinct named palettes with zero duplicate color swatches across Light & Dark', () => {
    expect(THEME_PALETTE_OPTIONS.map((p) => p.id)).toEqual([
      'monochrome',
      'classic',
      'matcha',
      'sandstone',
      'lavender'
    ]);

    const allLightSwatches = new Set<string>();
    const allDarkSwatches = new Set<string>();
    for (const p of THEME_PALETTE_OPTIONS) {
      for (const hex of p.lightSwatches) {
        expect(allLightSwatches.has(hex.toLowerCase())).toBe(false);
        allLightSwatches.add(hex.toLowerCase());
      }
      for (const hex of p.darkSwatches) {
        expect(allDarkSwatches.has(hex.toLowerCase())).toBe(false);
        allDarkSwatches.add(hex.toLowerCase());
      }
    }
  });

  it.each(['off', 'on'])('applies palette & mode attributes on document.body and persists per-user settings with cloud sync %s', async (cloud) => {
    if (cloud === 'on') {
      vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
      vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock');
    }
    setActiveUserScopeId('user_theme_1');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <ThemeProvider activeView="settings">
          <PaletteHarness />
        </ThemeProvider>
      );
    });

    expect(document.body.getAttribute('data-view')).toBe('settings');
    expect(document.body.getAttribute('data-theme-palette')).toBe('monochrome');

    const buttons = Array.from(host.querySelectorAll('button'));
    await act(async () => {
      buttons.find((b) => b.textContent === 'matcha')?.click();
      buttons.find((b) => b.textContent === 'dark')?.click();
      buttons.find((b) => b.textContent === 'prefs')?.click();
    });

    const getVal = (id: string) =>
      host.querySelector(`[data-testid="${id}"]`)?.textContent ?? '';
    expect(getVal('palette')).toBe('matcha');
    expect(getVal('home-mode')).toBe('dark');
    expect(getVal('voice-lang')).toBe('en-IN');
    expect(getVal('snow-intensity')).toBe('blizzard');

    expect(document.body.getAttribute('data-theme-palette')).toBe('matcha');
    expect(document.body.getAttribute('data-active-mode')).toBe('dark');
    expect(getLocalStorageJson(STORAGE_KEYS.ACCOUNT_SETTINGS, null)).toMatchObject({ palette: 'matcha' });
    const readable = window.localStorage.getItem(`u_user_theme_1::${STORAGE_KEYS.ACCOUNT_SETTINGS}`);
    if (cloud === 'on') expect(readable).toBeNull();
    else expect(readable).toContain('"palette":"matcha"');

    await act(async () => {
      root.unmount();
    });
  });

  it('adapts background snowfall colors across all themes and light/dark modes', () => {
    const classicHome = getSnowThemeStyle('classic', 'home', 'light');
    expect(classicHome.isLightBackdrop).toBe(false);
    expect(classicHome.flakeOutline).toBeNull();

    const classicPomoLight = getSnowThemeStyle('classic', 'pomodoro', 'light');
    expect(classicPomoLight.isLightBackdrop).toBe(true);
    expect(classicPomoLight.flakeOutline).toBeTruthy();

    for (const palette of ['monochrome', 'matcha', 'sandstone', 'lavender'] as const) {
      const lightSnow = getSnowThemeStyle(palette, 'home', 'light');
      const darkSnow = getSnowThemeStyle(palette, 'home', 'dark');
      expect(lightSnow.isLightBackdrop).toBe(true);
      expect(lightSnow.flakeOutline).toBeTruthy();
      expect(darkSnow.isLightBackdrop).toBe(false);
      expect(darkSnow.flakeOutline).toBeNull();
      expect(lightSnow.flakePrimary).toMatch(/^rgba/);
    }
  });
});
