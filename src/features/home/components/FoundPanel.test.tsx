// @vitest-environment jsdom
import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FoundPanel } from './FoundPanel';

let root: Root;
let panel: HTMLElement;
/** How each fading ends: it is over, or it was stopped because the panel opened again. */
let fades: { end: () => void; stop: () => void }[];

const box = createRef<HTMLDivElement>();
const show = (open: boolean, line = '') =>
  act(async () => root.render(<FoundPanel open={open} words={line} box={box}>{line && <p>{line}</p>}</FoundPanel>));
const seen = () => [panel.classList.contains('is-on'), panel.textContent];

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  fades = [];
  const host = document.createElement('div');
  root = createRoot(host);
  await show(false);
  panel = host.querySelector<HTMLElement>('.panel')!;
  Object.assign(panel, {
    getAnimations: () => [{ finished: new Promise<void>((end, stop) => fades.push({ end, stop })) }]
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
});

describe('what falls open below the white line', () => {
  it('keeps its last lines while it fades away, and not longer', async () => {
    await show(true, 'Buy milk');
    expect(seen()).toEqual([true, 'Buy milk']);
    // The words are gone at once, as after Enter.
    await show(false);
    expect(seen()).toEqual([false, 'Buy milk']);
    await act(async () => fades[0].end());
    expect(seen()).toEqual([false, '']);
  });

  it('shows new lines at once when it opens again meanwhile, and an old fading never clears them', async () => {
    await show(true, 'Buy milk');
    await show(false);
    await show(true, 'Buy tea');
    expect(seen()).toEqual([true, 'Buy tea']);
    await show(false);
    await act(async () => fades[0].stop());
    expect(seen()).toEqual([false, 'Buy tea']);
    await act(async () => fades[1].end());
    expect(seen()).toEqual([false, '']);
  });

  it.each([
    ['goes up to the top of a phone with its line, above the letters on the screen', true, 'line', 'start'],
    ['moves the page of a big screen only as far as it needs', false, 'panel', 'nearest']
  ])('%s', async (_, isSmall, part, block) => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: isSmall && query.includes('pointer: coarse') }));
    /** The browser says when the panel has another size. */
    let grows = () => {};
    vi.stubGlobal('ResizeObserver', class {
      constructor(tell: () => void) {
        grows = tell;
      }
      observe() {
        grows();
      }
      disconnect() {
        grows = () => {};
      }
    });
    const moved: unknown[] = [];
    const watch = (name: string) => ({ scrollIntoView: (how: ScrollIntoViewOptions) => moved.push([name, how.block, how.behavior]) });
    Object.assign(panel, watch('panel'));
    Object.assign(panel.parentElement!, watch('line'));

    // Nothing moves before a word is typed. More lines are higher, so the page moves once more, other words do nothing.
    await show(false);
    expect(moved).toEqual([]);
    await show(true, 'Buy');
    await show(true, 'Buy milk');
    expect(moved).toEqual([[part, block, 'smooth']]);
    grows();
    expect(moved).toHaveLength(2);
    await show(false);
    grows();
    expect(moved).toHaveLength(2);
  });
});
