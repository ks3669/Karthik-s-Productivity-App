// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FoundPanel } from './FoundPanel';

let root: Root;
let panel: HTMLElement;
/** How each fading ends: it is over, or it was stopped because the panel opened again. */
let fades: { end: () => void; stop: () => void }[];

const show = (open: boolean, line = '') =>
  act(async () => root.render(<FoundPanel open={open} words={line}>{line && <p>{line}</p>}</FoundPanel>));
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
});
