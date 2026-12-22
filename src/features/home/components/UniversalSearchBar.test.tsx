// @vitest-environment jsdom
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { consumePendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import { setBgeOptIn } from '../../../core/ml/optIn';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { setActiveUserScopeId } from '../../../core/storage/scope';
import type { AppView } from '../../../core/theme/ThemeContext';
import { UniversalSearchBar } from './UniversalSearchBar';

const runtime = vi.hoisted(() => ({
  available: vi.fn<() => Promise<boolean>>(),
  warmup: vi.fn<() => Promise<void>>()
}));
vi.mock('../../../core/ml/embeddings', async (original) => ({
  ...(await original<typeof import('../../../core/ml/embeddings')>()),
  searchRuntimeAvailable: runtime.available,
  warmupBgeModel: runtime.warmup
}));

function setInputValue(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('UniversalSearchBar', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    window.localStorage.clear();
    setActiveUserScopeId(null);
    document.body.innerHTML = '';
    runtime.available.mockReset().mockResolvedValue(false);
    runtime.warmup.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    setBgeOptIn(false);
    window.localStorage.clear();
    setActiveUserScopeId(null);
    document.body.innerHTML = '';
  });

  it('finds starter reminders & sub-tasks immediately before Reminders is modified, and navigates on click', async () => {
    const onNavigate = vi.fn<(view: AppView) => void>();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<UniversalSearchBar onNavigate={onNavigate} />);
    });

    const input = host.querySelector<HTMLInputElement>('input[role="searchbox"]');
    expect(input).not.toBeNull();

    await act(async () => {
      setInputValue(input!, 'sprint');
    });

    const buttons = Array.from(host.querySelectorAll<HTMLButtonElement>('.universal-result-btn'));
    expect(buttons.some((b) => b.textContent?.includes('Plan your daily workflow'))).toBe(true);
    expect(buttons.some((b) => b.textContent?.includes('Sub-task: Run a 25m sprint in Focus Timer'))).toBe(
      true
    );

    const remButton = buttons.find((b) => b.textContent?.includes('Plan your daily workflow'));
    expect(remButton).toBeDefined();

    await act(async () => {
      remButton!.click();
    });

    expect(onNavigate).toHaveBeenCalledWith('reminder');
    expect(consumePendingHighlightTarget('reminder')).toEqual({ id: 'starter_rem_1' });

    act(() => {
      root.unmount();
    });
  });

  it('searches stored user reminders including partial substrings and respects empty saved lists', async () => {
    window.localStorage.setItem(
      STORAGE_KEYS.REMINDERS,
      JSON.stringify([
        {
          id: 'custom-rem-1',
          title: 'Pick up prescription refills',
          tag: 'Urgent',
          completed: false,
          schedule: null,
          subReminders: []
        }
      ])
    );

    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(<UniversalSearchBar onNavigate={vi.fn()} />);
    });

    const input = host.querySelector<HTMLInputElement>('input[role="searchbox"]')!;

    await act(async () => {
      setInputValue(input, 'scrip');
    });

    expect(host.textContent).toContain('Pick up prescription refills');
    expect(host.textContent).not.toContain('Plan your daily workflow');

    // Explicitly clearing all saved reminders keeps them cleared (does not resurrect defaults)
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify([]));
    await act(async () => {
      window.dispatchEvent(new CustomEvent('playground:reminders-updated'));
      await new Promise((r) => setTimeout(r, 20));
    });

    expect(host.textContent).toContain('Reminders (0)');
    expect(host.textContent).toContain('No matching reminders');

    act(() => {
      root.unmount();
    });
  });

  it.each([
    { name: 'off', optedIn: false, runtime: async () => true, smart: false },
    { name: 'enabled but not downloaded', optedIn: true, runtime: async () => false, smart: false },
    { name: 'enabled but unreadable', optedIn: true, runtime: async () => { throw new Error('blocked'); }, smart: false },
    { name: 'ready', optedIn: true, runtime: async () => true, smart: true }
  ])('only advertises Smart Search when the on-device model is usable: $name', async (example) => {
    setBgeOptIn(example.optedIn);
    runtime.available.mockImplementation(example.runtime);
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => {
      root.render(<UniversalSearchBar onNavigate={vi.fn()} />);
    });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 20));
    });

    const input = host.querySelector<HTMLInputElement>('input[role="searchbox"]')!;
    const badge = host.querySelector('.universal-search-hint')!;
    // Without a usable model the badge is the way to turn it on, never a claim that it works.
    expect(badge.textContent).toBe(example.smart ? 'Smart Search' : 'Turn on smart search');
    expect(badge.tagName).toBe(example.smart ? 'SPAN' : 'BUTTON');
    expect(input.placeholder.includes('by meaning')).toBe(example.smart);
    expect(input.getAttribute('aria-label')).toContain(example.smart ? 'Smart Search' : 'Search notes');

    // Turning the feature off updates the open page.
    await act(async () => setBgeOptIn(false));
    expect(host.querySelector('.universal-search-hint')!.textContent).toBe('Turn on smart search');
    expect(runtime.warmup).not.toHaveBeenCalled();
    act(() => root.unmount());
  });

  it('turns smart search on from the results without leaving Home, and offers a retry after a failure', async () => {
    const onNavigate = vi.fn();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    await act(async () => root.render(<UniversalSearchBar onNavigate={onNavigate} />));
    await act(async () => setInputValue(host.querySelector('input')!, 'teeth'));
    const action = () => host.querySelector<HTMLButtonElement>('.smart-search-status-btn');
    expect(action()!.textContent).toBe('Turn on smart search');
    expect(host.querySelector('.smart-search-status')!.textContent).toContain('38 MB');
    expect(runtime.warmup).not.toHaveBeenCalled();

    runtime.warmup.mockRejectedValueOnce(new Error('offline'));
    await act(async () => { action()!.click(); await new Promise((r) => setTimeout(r, 20)); });
    expect(action()!.textContent).toBe('Try again');

    runtime.available.mockResolvedValue(true);
    runtime.warmup.mockImplementationOnce(async () => setBgeOptIn(true));
    await act(async () => { action()!.click(); await new Promise((r) => setTimeout(r, 20)); });
    expect(action()).toBeNull();
    expect(host.querySelector('.smart-search-status')!.textContent).toContain('Still reading your notes');
    expect(host.querySelector('input')!.value).toBe('teeth');
    expect(onNavigate).not.toHaveBeenCalled();
    act(() => root.unmount());
  });
});
