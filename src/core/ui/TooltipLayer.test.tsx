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

  it('leaves the name of a button that has words of its own alone', () => {
    const btn = document.createElement('button');
    btn.textContent = 'Alerts on';
    btn.setAttribute('title', 'Click to mute');
    document.body.appendChild(btn);

    claimTooltipTarget(btn);
    expect(btn.getAttribute('data-tooltip')).toBe('Click to mute');
    expect(btn.hasAttribute('aria-label')).toBe(false);
    expect(btn.getAttribute('aria-description')).toBe('Click to mute');

    // After a press the button says something else. The tip follows, the name was never touched.
    btn.textContent = 'Alerts muted';
    btn.setAttribute('title', 'Click to turn them back on');
    claimTooltipTarget(btn);
    expect(btn.hasAttribute('aria-label')).toBe(false);
    expect(btn.getAttribute('aria-description')).toBe('Click to turn them back on');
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

    // Pressed with the keyboard it goes as well: the button may have another name now.
    for (const key of ['Enter', ' ']) {
      act(() => {
        btn.dispatchEvent(new Event('pointerover', { bubbles: true }));
        vi.advanceTimersByTime(390);
      });
      expect(document.querySelector('[role="tooltip"]')).not.toBeNull();
      act(() => {
        btn.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      });
      expect(document.querySelector('[role="tooltip"]')).toBeNull();
    }

    act(() => {
      root.unmount();
    });
  });
});
