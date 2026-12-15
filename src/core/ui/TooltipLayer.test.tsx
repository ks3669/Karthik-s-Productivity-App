// @vitest-environment jsdom
import { createRoot } from 'react-dom/client';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { claimTooltipTarget, TooltipLayer } from './TooltipLayer';

describe('TooltipLayer', () => {
  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    vi.useFakeTimers();
    document.body.innerHTML = '';
  });

  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  it('converts native title into data-tooltip and preserves aria-label', () => {
    const btn = document.createElement('button');
    btn.setAttribute('title', 'Ambient sound');
    const icon = document.createElement('span');
    btn.appendChild(icon);
    document.body.appendChild(btn);

    const claimed = claimTooltipTarget(icon);
    expect(claimed).toBe(btn);
    expect(btn.getAttribute('data-tooltip')).toBe('Ambient sound');
    expect(btn.getAttribute('aria-label')).toBe('Ambient sound');
    expect(btn.hasAttribute('title')).toBe(false);
  });

  it('shows custom tooltip after ~380ms and hides immediately on pointerdown', () => {
    const host = document.createElement('div');
    const btn = document.createElement('button');
    btn.setAttribute('title', 'Save & Done');
    btn.getBoundingClientRect = () =>
      ({ left: 200, top: 120, bottom: 152, right: 260, width: 60, height: 32 }) as DOMRect;
    document.body.appendChild(btn);
    document.body.appendChild(host);

    const root = createRoot(host);
    act(() => {
      root.render(<TooltipLayer />);
    });

    act(() => {
      btn.dispatchEvent(new Event('pointerover', { bubbles: true }));
    });
    expect(document.querySelector('[role="tooltip"]')).toBeNull();

    act(() => {
      vi.advanceTimersByTime(390);
    });
    const tip = document.querySelector('[role="tooltip"]');
    expect(tip?.textContent).toBe('Save & Done');

    act(() => {
      btn.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(document.querySelector('[role="tooltip"]')).toBeNull();

    act(() => {
      root.unmount();
    });
  });
});
