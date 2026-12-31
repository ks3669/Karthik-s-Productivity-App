// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../storage/keys';
import { getLocalStorageJson, setActiveUserScopeId } from '../storage/scope';
import {
  THEME_PALETTE_OPTIONS,
  ThemeProvider,
  skyAt,
  useAppTheme
} from './ThemeContext';
import { getSnowThemeStyle } from '../ui/SnowfallLayer';

function PaletteHarness() {
  const {
    settings,
    palette,
    effectivePalette,
    setPreviewPalette,
    setPalette,
    setMode,
    switchMode,
    updateAccountSettings
  } = useAppTheme();
  return (
    <div>
      <span data-testid="palette">{settings.palette}</span>
      <span data-testid="palette-in-use">{palette}</span>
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
      <button type="button" onClick={() => setMode('dark')}>
        dark
      </button>
      <button type="button" onClick={() => updateAccountSettings({ backdrop: 'plain' })}>
        plain
      </button>
      <button type="button" onClick={switchMode}>
        the other one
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

describe('Settings & 6 Named Light/Dark Theme Palettes', () => {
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

  it('defines 6 distinct named palettes with zero duplicate color swatches across Light & Dark', () => {
    expect(THEME_PALETTE_OPTIONS.map((p) => p.id)).toEqual([
      'velvet',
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

  const css = readFileSync('src/styles/tokens.css', 'utf8');
  const colours = (selector: string, names: string[]) => {
    const start = css.indexOf(`\n${selector} {`);
    expect(start, selector).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf('}', start));
    return names.map((name) => block.match(new RegExp(`--pal-${name}: (#\\w+);`))?.[1]);
  };

  it('shows the real colours in the little samples in Settings', () => {
    for (const { id, lightSwatches, darkSwatches } of THEME_PALETTE_OPTIONS) {
      const body = `body[data-theme-palette='${id}']`;
      expect(colours(body, ['bg', 'card-alt', 'accent']), id).toEqual(lightSwatches);
      expect(colours(`${body}[data-active-mode='dark']`, ['bg', 'card-alt', 'accent']), id).toEqual(darkSwatches);
    }
  });

  // Apple publishes six greys for light and six for dark. Cards wear the one nearest to the page, Gray (6).
  it("keeps the black and white look on Apple's white, black and grey", () => {
    const body = "body[data-theme-palette='monochrome']";
    expect(colours(body, ['bg', 'card', 'text'])).toEqual(['#ffffff', '#f2f2f7', '#000000']);
    expect(colours(`${body}[data-active-mode='dark']`, ['bg', 'card', 'text'])).toEqual(['#000000', '#1c1c1e', '#ffffff']);
  });

  describe('on a device that is light by day and dark by night', () => {
    const device = Object.assign(new EventTarget(), { matches: true });
    const turn = (dark: boolean) =>
      act(async () => {
        device.matches = dark;
        device.dispatchEvent(new Event('change'));
      });
    const mode = () => document.body.getAttribute('data-active-mode');
    let host: HTMLElement;
    let root: Root;
    const press = (name: string) =>
      act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === name)?.click());

    beforeEach(async () => {
      device.matches = true;
      vi.stubGlobal('matchMedia', () => device);
      host = document.createElement('div');
      root = createRoot(host);
      await act(async () => root.render(<ThemeProvider activeView="home"><PaletteHarness /></ThemeProvider>));
    });
    afterEach(async () => {
      await act(async () => root.unmount());
      vi.unstubAllGlobals();
    });

    it('follows the device until light or dark is chosen', async () => {
      expect(mode()).toBe('dark');
      await turn(false);
      expect(mode()).toBe('light');

      await press('dark');
      await turn(false);
      expect(mode()).toBe('dark');
    });

    it('shows the other one with one press, and with the next it follows the device again', async () => {
      await turn(false);
      await press('the other one');
      expect(mode()).toBe('dark');
      await turn(true);
      await turn(false);
      expect(mode()).toBe('dark');

      await press('the other one');
      expect(mode()).toBe('light');
      await turn(true);
      expect(mode()).toBe('dark');

      // It also works while the device is dark.
      await press('the other one');
      expect(mode()).toBe('light');
      await turn(false);
      await turn(true);
      expect(mode()).toBe('light');
    });
  });

  // The script draws the page before the app has loaded. If the two disagreed, colours would jump.
  it.each([
    ['nothing saved', true, {}],
    ['nothing saved, device in light', false, {}],
    ['a guest who chose', true, { [STORAGE_KEYS.ACCOUNT_SETTINGS]: { palette: 'matcha', homeMode: 'light' } }],
    // Every setting is saved together with the look. So whoever changed only the voice before Velvet came
    // has the look of that time saved like a choice, and keeps it.
    ['a guest who changed the voice before Velvet', false, { [STORAGE_KEYS.ACCOUNT_SETTINGS]: { palette: 'monochrome', homeMode: 'system', voiceLang: 'en-IN' } }],
    ['settings without a look', false, { [STORAGE_KEYS.ACCOUNT_SETTINGS]: { voiceLang: 'en-IN' } }],
    ['an account', false, { karthik_playground_look_v1: { palette: 'lavender', homeMode: 'dark' } }],
    ['a guest without the picture', false, { [STORAGE_KEYS.ACCOUNT_SETTINGS]: { palette: 'matcha', backdrop: 'colors' } }],
    ['a guest who wants it plain', true, { [STORAGE_KEYS.ACCOUNT_SETTINGS]: { palette: 'matcha', backdrop: 'plain' } }],
    ['an unknown background', true, { [STORAGE_KEYS.ACCOUNT_SETTINGS]: { palette: 'matcha', backdrop: 'video' } }],
    ['damaged settings', false, { [STORAGE_KEYS.ACCOUNT_SETTINGS]: { palette: 'neon', homeMode: 7 } }]
  ])('paints the first moment like the app does: %s', async (who, dark, saved) => {
    vi.stubGlobal('matchMedia', () => Object.assign(new EventTarget(), { matches: dark }));
    for (const [key, value] of Object.entries(saved)) localStorage.setItem(key, JSON.stringify(value));
    if (who === 'an account') {
      vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
      vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock');
      setActiveUserScopeId('user_theme_2');
    }
    const look = () => ['data-theme-palette', 'data-active-mode'].map((name) => document.body.getAttribute(name));
    const behind = () => ['data-backdrop', 'data-sky'].map((name) => document.body.getAttribute(name));
    new Function(readFileSync('public/theme-init.js', 'utf8'))();
    const first = look();
    const firstBehind = behind();
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(<ThemeProvider activeView="home"><PaletteHarness /></ThemeProvider>));
    expect([look(), behind()]).toEqual([first, firstBehind]);
    if (who === 'an account') expect(first).toEqual(['lavender', 'dark']);
    if (who === 'a guest who chose') expect(first).toEqual(['matcha', 'light']);
    if (who === 'a guest who changed the voice before Velvet') expect(first).toEqual(['monochrome', 'light']);
    if (who === 'settings without a look') expect(first).toEqual(['velvet', 'light']);
    if (who.startsWith('nothing saved')) expect(first).toEqual(['velvet', dark ? 'dark' : 'light']);
    if (who === 'damaged settings') expect(first).toEqual(['velvet', 'light']);
    const backdrop = who === 'a guest without the picture' ? 'colors' : who === 'a guest who wants it plain' ? 'plain' : 'picture';
    expect(firstBehind[0]).toBe(backdrop);
    if (who === 'a guest who wants it plain') expect(first).toEqual(['monochrome', 'dark']);
    if (who === 'an unknown background') expect(first).toEqual(['matcha', 'dark']);
    await act(async () => root.unmount());
    vi.unstubAllGlobals();
  });

  it('has the sun in the sky by day and the moon from five in the evening until four in the morning', async () => {
    vi.useFakeTimers();
    const drawn = new Function(readFileSync('public/theme-init.js', 'utf8'));
    for (let hour = 0; hour < 24; hour += 1) {
      vi.setSystemTime(new Date(2026, 11, 23, hour, 30));
      drawn();
      expect([hour, document.body.dataset.sky]).toEqual([hour, hour >= 4 && hour < 17 ? 'sun' : 'moon']);
      expect(skyAt(new Date())).toBe(document.body.dataset.sky);
    }
    // A page that stays open sees the evening come.
    vi.setSystemTime(new Date(2026, 11, 23, 16, 59, 30));
    const root = createRoot(document.createElement('div'));
    await act(async () => root.render(<ThemeProvider activeView="home"><PaletteHarness /></ThemeProvider>));
    expect(document.body.dataset.sky).toBe('sun');
    await act(async () => { await vi.advanceTimersByTimeAsync(60_000); });
    expect(document.body.dataset.sky).toBe('moon');
    // One that slept all night, too, the moment somebody comes back to it.
    vi.setSystemTime(new Date(2026, 11, 24, 8));
    act(() => void document.dispatchEvent(new Event('visibilitychange')));
    expect(document.body.dataset.sky).toBe('sun');
    await act(async () => root.unmount());
    expect(vi.getTimerCount()).toBe(0);
    vi.useRealTimers();
  });

  it('keeps the chosen look while everything is plain, and picking a look ends that', async () => {
    const host = document.createElement('div');
    const root = createRoot(host);
    const press = (name: string) => act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === name)?.click());
    const says = (id: string) => host.querySelector(`[data-testid="${id}"]`)!.textContent;
    await act(async () => root.render(<ThemeProvider activeView="home"><PaletteHarness /></ThemeProvider>));
    await press('plain');
    expect([says('palette'), says('palette-in-use'), document.body.dataset.themePalette]).toEqual(['velvet', 'monochrome', 'monochrome']);
    await press('matcha');
    expect([says('palette'), says('palette-in-use'), document.body.dataset.themePalette, document.body.dataset.backdrop])
      .toEqual(['matcha', 'matcha', 'matcha', 'colors']);
    await act(async () => root.unmount());
  });

  // It stands in the head, so the browser cannot paint a page before it has run.
  it('dresses the page the moment it appears, and stands before anything that can be painted', async () => {
    const html = readFileSync('index.html', 'utf8');
    expect(html.indexOf('<script src="/theme-init.js"></script>')).toBeGreaterThan(-1);
    expect(html.indexOf('/theme-init.js')).toBeLessThan(html.indexOf('</head>'));
    // What the page shows when the script does not arrive is what the app starts with.
    expect(html).toContain('<body data-view="home" data-theme-palette="velvet" data-active-mode="light">');

    localStorage.setItem(STORAGE_KEYS.ACCOUNT_SETTINGS, JSON.stringify({ palette: 'classic', homeMode: 'dark' }));
    document.body.remove();
    new Function(readFileSync('public/theme-init.js', 'utf8'))();
    const body = document.createElement('body');
    body.setAttribute('data-theme-palette', 'velvet');
    body.setAttribute('data-active-mode', 'light');
    document.documentElement.append(body);
    await Promise.resolve();
    expect([body.dataset.themePalette, body.dataset.activeMode, body.dataset.view]).toEqual(['classic', 'dark', 'home']);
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
    expect(document.body.getAttribute('data-theme-palette')).toBe('velvet');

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

  it('keeps what to call somebody when they choose another look, and nothing that is no name', async () => {
    const saved = () => getLocalStorageJson<{ callMe?: unknown }>(STORAGE_KEYS.ACCOUNT_SETTINGS, {}).callMe;
    for (const [callMe, kept] of [['  Ann  Lee ', 'Ann Lee'], ['', ''], [undefined, undefined], [{ name: 'Ann' }, undefined]]) {
      localStorage.setItem(STORAGE_KEYS.ACCOUNT_SETTINGS, JSON.stringify({ palette: 'velvet', callMe }));
      const host = document.createElement('div');
      const root = createRoot(host);
      await act(async () => root.render(<ThemeProvider activeView="home"><PaletteHarness /></ThemeProvider>));
      await act(async () => [...host.querySelectorAll('button')].find((b) => b.textContent === 'matcha')!.click());
      expect(saved()).toEqual(kept);
      await act(async () => root.unmount());
    }
  });

  it('gives the snow an edge on every light page and none on a dark one', () => {
    for (const { id } of THEME_PALETTE_OPTIONS) {
      const lightSnow = getSnowThemeStyle(id, 'light');
      const darkSnow = getSnowThemeStyle(id, 'dark');
      expect(lightSnow.isLightBackdrop).toBe(true);
      expect(lightSnow.flakeOutline).toBeTruthy();
      expect(darkSnow.isLightBackdrop).toBe(false);
      expect(darkSnow.flakeOutline).toBeNull();
      expect(lightSnow.flakePrimary).toMatch(/^rgba/);
    }
  });
});
