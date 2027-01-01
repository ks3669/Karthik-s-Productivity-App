// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { CATEGORIES } from '../../domain/finance/types';
import { FAMILIES, inkOf } from './colours';
import { contrast, looks, painter } from './paint.test.help';

/** Everything that a chart can name: the categories, and a payment to a card whose own lines are not here. */
const KINDS = [...CATEGORIES, 'Credit card'] as const;

it('gives everything exactly one colour, and no two in a family the same step', () => {
  expect(FAMILIES.flatMap(([, all]) => all).sort()).toEqual([...KINDS].sort());
  expect(new Set(KINDS.map((kind) => JSON.stringify(inkOf(kind)))).size).toBe(KINDS.length);
});

it('has four steps at most in a family, as the styles have, and keeps red for Immigration alone', () => {
  expect(Math.max(...FAMILIES.map(([, all]) => all.length))).toBeLessThanOrEqual(4);
  expect(FAMILIES.find(([hue]) => hue === 'red')?.[1]).toEqual(['Immigration']);
});

it('is grey for what has no category', () => {
  expect(inkOf(undefined)).toEqual({ 'data-hue': 'gray', 'data-step': 0 });
  expect(inkOf('Credit card')['data-hue']).toBe('gray');
});

describe.each(looks())('the dots in $look, $mode', ({ look, mode }) => {
  afterEach(() => {
    document.body.innerHTML = '';
    for (const name of ['data-theme-palette', 'data-active-mode']) document.body.removeAttribute(name);
  });

  /** As `.github/quality/style.mjs` wants it from the dots of Reminders. That check cannot work out a mixed colour. */
  const ENOUGH = 2.6;

  it('can all be seen on the page, and no two of one family look the same', () => {
    document.body.setAttribute('data-theme-palette', look);
    document.body.setAttribute('data-active-mode', mode);
    document.body.innerHTML = '<section class="finance"></section>';
    const home = document.querySelector('section')!;
    for (const kind of KINDS) {
      const dot = home.appendChild(document.createElement('i'));
      dot.className = 'dot';
      // `.dot` is filled with this name. As the colour of words it can be worked out without the grey that stands in for it.
      dot.style.color = 'var(--dot)';
      for (const [name, value] of Object.entries(inkOf(kind))) dot.setAttribute(name, String(value));
    }
    const paint = painter(['styles/tokens.css', 'styles/base.css', 'styles/controls.css', 'features/finance/finance.css']);
    const page = paint.fill(document.body, 'background');
    const seen = KINDS.map((kind, at) => ({ kind, colour: paint.words(home.children[at]!) }));
    expect(seen.filter(({ colour }) => contrast(colour, page) < ENOUGH).map(({ kind, colour }) => `${kind}: ${contrast(colour, page).toFixed(2)}`)).toEqual([]);
    expect(new Set(seen.map(({ colour }) => colour.map(Math.round).join())).size).toBe(KINDS.length);
  });
});
