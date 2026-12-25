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
    // Empty, so the browser has nothing to show by itself.
    expect(btn.getAttribute('title')).toBe('');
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

  it('follows when the app gives another tip or takes it away', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const at = { left: 200, top: 120, bottom: 152, right: 260, width: 60, height: 32 } as DOMRect;
    const show = (sign: string | undefined, words: string | undefined) => act(async () => root.render(
      <>
        <button type="button" title={sign} ref={(el) => { if (el) el.getBoundingClientRect = () => at; }}><i /></button>
        <button type="button" title={words} ref={(el) => { if (el) el.getBoundingClientRect = () => at; }}>Pin</button>
        <TooltipLayer />
      </>
    ));
    const buttons = () => [...host.querySelectorAll('button')];
    const tip = () => document.querySelector('[role="tooltip"]')?.textContent ?? null;
    const heard = () => buttons().map((el) => [el.getAttribute('aria-label') || el.textContent, el.getAttribute('aria-description')]);
    const rest = (el: Element) => act(async () => {
      el.dispatchEvent(new Event('pointerover', { bubbles: true }));
      vi.advanceTimersByTime(390);
    });

    await show('Sound on', 'Keeps it on top');
    for (const button of buttons()) await rest(button);
    expect(tip()).toBe('Keeps it on top');
    expect(heard()).toEqual([['Sound on', null], ['Pin', 'Keeps it on top']]);

    // Another one, while the mouse stays where it is. The name of a bare icon is the new one too.
    await show('Sound off', 'Lets it go');
    expect(tip()).toBe('Lets it go');
    expect(heard()).toEqual([['Sound off', null], ['Pin', 'Lets it go']]);

    await show('Sound off', undefined);
    expect(tip()).toBeNull();
    expect(heard()).toEqual([['Sound off', null], ['Pin', null]]);
    await rest(buttons()[1]);
    expect(tip()).toBeNull();

    // The same words again are new again.
    await show('Sound off', 'Lets it go');
    await rest(buttons()[1]);
    expect(tip()).toBe('Lets it go');
    act(() => root.unmount());
  });

  it('is drawn in the window around it when that is one of the browser, which lies above the page', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const at = { left: 200, top: 120, bottom: 152, right: 260, width: 60, height: 32 } as DOMRect;
    const place = (el: HTMLElement | null) => { if (el) el.getBoundingClientRect = () => at; };
    await act(async () => root.render(
      <>
        <button type="button" data-tooltip="On the page" ref={place} />
        <dialog open><p><button type="button" data-tooltip="Close" ref={place} /></p></dialog>
        <TooltipLayer />
      </>
    ));
    const tip = () => document.querySelector('[role="tooltip"]');
    const rest = (el: Element) => act(async () => {
      el.dispatchEvent(new Event('pointerover', { bubbles: true }));
      vi.advanceTimersByTime(390);
    });
    const [page, inWindow] = host.querySelectorAll('button');
    for (const [button, words, home] of [[page, 'On the page', document.body], [inWindow, 'Close', host.querySelector('dialog')]] as const) {
      await rest(button);
      expect(tip()?.textContent).toBe(words);
      expect(tip()?.parentElement).toBe(home);
    }
    act(() => root.unmount());
    expect(tip()).toBeNull();
  });

  it('shows what the tip is when it comes, not what it was when the mouse did', async () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    const root = createRoot(host);
    const at = { left: 200, top: 120, bottom: 152, right: 260, width: 60, height: 32 } as DOMRect;
    const show = (tip?: string) => act(async () => root.render(
      <>
        <button type="button" data-tooltip={tip} ref={(el) => { if (el) el.getBoundingClientRect = () => at; }}>Lunch</button>
        <TooltipLayer />
      </>
    ));
    await show('In one hour');
    await act(async () => host.querySelector('button')!.dispatchEvent(new Event('pointerover', { bubbles: true })));
    await show('Now');
    await act(async () => vi.advanceTimersByTime(390));
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe('Now');
    await show();
    expect(document.querySelector('[role="tooltip"]')).toBeNull();
    act(() => root.unmount());
  });
});
