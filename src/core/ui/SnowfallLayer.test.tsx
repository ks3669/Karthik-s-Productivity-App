// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../theme/ThemeContext', () => ({
  useAppTheme: () => ({
    settings: { snowEffect: true, snowIntensity: 'normal', homeMode: 'dark' },
    effectivePalette: 'classic',
    themes: { pomodoro: 'dark', reminder: 'dark', notes: 'dark' }
  })
}));

import { SnowfallLayer } from './SnowfallLayer';

function setDocHidden(hidden: boolean) {
  Object.defineProperty(document, 'hidden', { configurable: true, value: hidden });
  Object.defineProperty(document, 'visibilityState', {
    configurable: true,
    value: hidden ? 'hidden' : 'visible'
  });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('SnowfallLayer visibility lifecycle', () => {
  let rafCallbacks: Map<number, FrameRequestCallback>;
  let nextRafId: number;
  let rafSpy: ReturnType<typeof vi.fn>;
  let cancelSpy: ReturnType<typeof vi.fn>;
  let clearRectSpy: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    rafCallbacks = new Map();
    nextRafId = 1;
    rafSpy = vi.fn((cb: FrameRequestCallback) => {
      const id = nextRafId++;
      rafCallbacks.set(id, cb);
      return id;
    });
    cancelSpy = vi.fn((id: number) => {
      rafCallbacks.delete(id);
    });
    clearRectSpy = vi.fn();

    vi.stubGlobal('requestAnimationFrame', rafSpy);
    vi.stubGlobal('cancelAnimationFrame', cancelSpy);
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
      setTransform: vi.fn(),
      clearRect: clearRectSpy,
      beginPath: vi.fn(),
      arc: vi.fn(),
      fill: vi.fn(),
      stroke: vi.fn(),
      globalAlpha: 1,
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1
    } as unknown as CanvasRenderingContext2D);

    Object.defineProperty(document, 'hidden', { configurable: true, value: false });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'visible' });
    vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
  });

  it('cancels animation loop while hidden and resumes immediately when visible', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(<SnowfallLayer activeView="home" />);
    });
    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(1);

    // Tab hidden -> cancels rAF and schedules zero new frames
    act(() => {
      setDocHidden(true);
    });
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(0);

    // Tab visible again -> draws immediately and restarts rAF loop
    act(() => {
      setDocHidden(false);
    });
    expect(clearRectSpy).toHaveBeenCalled();
    expect(rafSpy).toHaveBeenCalledTimes(2);
    expect(rafCallbacks.size).toBe(1);

    // Unmount -> cancels active frame
    act(() => {
      root.unmount();
    });
    expect(cancelSpy).toHaveBeenCalledTimes(2);
    expect(rafCallbacks.size).toBe(0);
  });

  it('does not start requestAnimationFrame when mounted in a hidden tab', () => {
    Object.defineProperty(document, 'hidden', { configurable: true, value: true });
    Object.defineProperty(document, 'visibilityState', { configurable: true, value: 'hidden' });

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(<SnowfallLayer activeView="home" />);
    });
    expect(rafSpy).not.toHaveBeenCalled();

    act(() => {
      setDocHidden(false);
    });
    expect(rafSpy).toHaveBeenCalledTimes(1);

    act(() => {
      root.unmount();
    });
  });

  it('freezes animation on window blur (e.g., Split View) and resumes on focus', () => {
    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(<SnowfallLayer activeView="home" />);
    });
    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(1);

    // User clicks into another pane/app while tab stays visible (document.hidden === false)
    act(() => {
      window.dispatchEvent(new Event('blur'));
    });
    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(0);

    // Returning from hidden while still unfocused draws a static frame without starting rAF
    act(() => {
      setDocHidden(true);
      setDocHidden(false);
    });
    expect(rafSpy).toHaveBeenCalledTimes(1);
    expect(rafCallbacks.size).toBe(0);

    // Clicking back into this pane resumes animation immediately
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(rafSpy).toHaveBeenCalledTimes(2);
    expect(rafCallbacks.size).toBe(1);

    act(() => {
      root.unmount();
    });
  });

  it('renders a static frame without rAF when mounted unfocused', () => {
    vi.spyOn(document, 'hasFocus').mockReturnValue(false);

    const container = document.createElement('div');
    document.body.appendChild(container);
    const root = createRoot(container);

    act(() => {
      root.render(<SnowfallLayer activeView="home" />);
    });
    expect(clearRectSpy).toHaveBeenCalledTimes(1);
    expect(rafSpy).not.toHaveBeenCalled();

    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(rafSpy).toHaveBeenCalledTimes(1);

    act(() => {
      root.unmount();
    });
  });
});
