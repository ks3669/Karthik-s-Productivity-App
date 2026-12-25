// @vitest-environment jsdom
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { useSidebar } from './useSidebar';

it('persists pin and hide modes, allows temporary reopening and dismisses on Escape', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  vi.stubGlobal('requestAnimationFrame', () => 1);
  let state!: ReturnType<typeof useSidebar>;
  function Shell() {
    state = useSidebar();
    return null;
  }
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(<Shell />));
    expect(state.mode).toBe('auto');
    await act(async () => state.choose('pinned'));
    expect(state.pinned).toBe(true);
    await act(async () => root.render(<Shell key="reload" />));
    expect(state.pinned).toBe(true);
    await act(async () => state.choose('hidden'));
    await act(async () => state.setOpen(true));
    expect(state.opened).toBe(true);
    await act(async () => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    });
    expect(state.opened).toBe(false);
    expect(state.mode).toBe('hidden');
    await act(async () => state.choose('auto'));
    expect(state.pinned).toBe(false);
  } finally {
    await act(async () => root.unmount());
    localStorage.removeItem('workspace.sidebar.mode');
    vi.unstubAllGlobals();
  }
});

it('uses a drawer on wide touch screens and restores the desktop pin when input changes', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  const media = Object.assign(new EventTarget(), { matches: true });
  const matchMedia = vi.fn(() => media);
  vi.stubGlobal('matchMedia', matchMedia);
  localStorage.setItem('workspace.sidebar.mode', 'pinned');
  let state!: ReturnType<typeof useSidebar>;
  function Shell() {
    state = useSidebar();
    return null;
  }
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(<Shell />));
    expect(matchMedia).toHaveBeenCalledWith(expect.stringContaining('(pointer: coarse)'));
    expect(state.compact).toBe(true);
    expect(state.pinned).toBe(false);
    await act(async () => state.setOpen(true));
    expect(state.opened).toBe(true);
    await act(async () => {
      media.matches = false;
      media.dispatchEvent(new Event('change'));
    });
    expect(state.opened).toBe(false);
    expect(state.pinned).toBe(true);
    expect(localStorage.getItem('workspace.sidebar.mode')).toBe('pinned');
  } finally {
    await act(async () => root.unmount());
    localStorage.removeItem('workspace.sidebar.mode');
    vi.unstubAllGlobals();
  }
});

it.each([
  [1440, null, 'pinned'],
  [1100, null, 'auto'],
  [1440, 'auto', 'auto'],
  [1100, 'pinned', 'pinned']
])('at %i wide with %s saved it starts %s', async (width, saved, mode) => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('React', React);
  vi.stubGlobal('innerWidth', width);
  if (saved) localStorage.setItem('workspace.sidebar.mode', saved);
  let state!: ReturnType<typeof useSidebar>;
  function Shell() {
    state = useSidebar();
    return null;
  }
  const root = createRoot(document.createElement('div'));
  try {
    await act(async () => root.render(<Shell />));
    expect(state.mode).toBe(mode);
  } finally {
    await act(async () => root.unmount());
    localStorage.removeItem('workspace.sidebar.mode');
    vi.unstubAllGlobals();
  }
});
