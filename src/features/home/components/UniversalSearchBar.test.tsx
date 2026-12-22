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

const runtime = vi.hoisted(() => ({ available: vi.fn<() => Promise<boolean>>() }));
vi.mock('../../../core/ml/embeddings', async (original) => ({
  ...(await original<typeof import('../../../core/ml/embeddings')>()),
  searchRuntimeAvailable: runtime.available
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
    expect(badge.textContent).toBe(example.smart ? 'Smart Search' : 'Keyword search');
    expect(badge.querySelector('svg') !== null).toBe(example.smart);
    expect(input.placeholder.includes('by meaning')).toBe(example.smart);
    expect(input.getAttribute('aria-label')).toContain(example.smart ? 'Smart Search' : 'Search notes');

    // Turning the feature off updates the open page.
    await act(async () => setBgeOptIn(false));
    expect(badge.textContent).toBe('Keyword search');
    act(() => root.unmount());
  });
});
