// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CATEGORIES, type Category, type Transaction } from '../../domain/finance/types';
import { inkOf } from './colours';
import { line, showChart } from './charts/chart.test.help';
import { MoneyFlow } from './charts/MoneyFlow';
import { WhereItWent } from './charts/WhereItWent';
import { contrast, laidOn, looks, nameOfColour, painter } from './paint.test.help';

/**
 * Can every word be read on the colour behind it? The check of all style files knows only fixed colours, and a category is a
 * part of a colour mixed into the card. So here the charts are drawn with every category, and each colour is worked out.
 */
const FILES = ['styles/tokens.css', 'styles/base.css', 'styles/controls.css', 'features/finance/finance.css', 'features/finance/charts/card/card.css', 'features/finance/charts/whereItWent.css', 'features/finance/charts/moneyFlow.css'];
const ENOUGH = 4.5;

/** All that can be drawn as spending. 'Credit card' is no category, but the charts have a colour for it. */
const kinds = [...CATEGORIES.filter((kind) => kind !== 'Income' && kind !== 'Transfer' && kind !== 'Unclear'), 'Credit card' as Category, undefined];
/** Seven kinds have a name of their own, so five months show all of them. */
const MONTHS = ['2026-08', '2026-09', '2026-10', '2026-11', '2026-12'];
const linesOf = (month: string, at: number): Transaction[] => {
  const named = kinds.slice(at * 6, at * 6 + 6);
  const others = kinds.filter((kind) => !named.includes(kind)).slice(0, 4);
  return [
    line(`${month}-01`, at % 2 ? 900_000 : 300_000),
    ...[...named, ...others].map((kind, place) => line(`${month}-0${(place % 8) + 2}`, -(90_000 - place * 8_000), { category: kind }))
  ];
};

let home: HTMLElement;
beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(702);
  home = document.body.appendChild(document.createElement('section'));
  home.className = 'finance area-5';
});
afterEach(() => {
  home.remove();
  localStorage.clear();
  for (const name of ['data-theme-palette', 'data-active-mode']) document.body.removeAttribute(name);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** Draws every month, and gives the card each time. */
function everyMonth(Chart: Parameters<typeof showChart>[0], look: (card: HTMLElement) => void) {
  const chart = showChart(Chart);
  chart.host.className = 'finance-card';
  home.append(chart.host);
  for (const month of MONTHS) {
    chart.draw(MONTHS.flatMap(linesOf), 'month', month);
    look(chart.host);
  }
  chart.end();
}
/** One of each way to paint: two of the same kind do not have to be worked out twice. */
const oneOfEach = (all: Iterable<Element>) => [...new Map([...all].map((one) => [['hue', 'step', 'in', 'on'].map((name) => one.getAttribute(`data-${name}`)).join() + (one.getAttribute('style')?.match(/--[^;]+/g) ?? []).join(), one])).values()];

const wear = (look: string, mode: string) => {
  document.body.setAttribute('data-theme-palette', look);
  document.body.setAttribute('data-active-mode', mode);
};

/** The colours of the picture that was chosen, read from its pixels. So this also proves that we work them out as a browser does. */
it.each([
  ['light', { in: ['#d5e2ee', '#4f86b8'], left: ['#d5e2ee', '#4f86b8'], Groceries: ['#f0d7c3', '#cf8245'], Shopping: ['#f4e1d3', undefined], Home: ['#e4eee8', undefined], 'Everything else': ['#dbdbd8', '#8f8d86'] }],
  ['dark', { in: ['#2e394f', '#6b9fd0'], left: ['#2e394f', '#6b9fd0'], Groceries: ['#574037', '#d8935c'], Shopping: ['#483633', undefined], Home: ['#293236', undefined], 'Everything else': ['#403e45', '#8f8d86'] }]
] as const)('the money flow has the colours of the picture, %s', (mode, colours) => {
  wear('velvet', mode);
  const chart = showChart(MoneyFlow);
  chart.host.className = 'finance-card';
  home.append(chart.host);
  const some: Array<[Category, number]> = [['Housing', 9], ['Groceries', 8], ['Shopping', 7], ['Travel', 6], ['Home', 5], ['Restaurants', 4], ['Health', 3], ['Pets', 2], ['Services', 1]];
  chart.draw([line('2026-12-01', 1_000_000), ...some.map(([category, much]) => line('2026-12-02', -much * 10_000, { category }))]);
  const paint = painter(FILES);
  for (const [name, [band, bar]] of Object.entries(colours)) {
    const side = name === 'in' ? 'from' : 'to';
    const rows = [...chart.host.querySelectorAll(`.finance-flow-ends > [data-side="${side}"] .finance-flow-end`)];
    const at = name === 'in' ? 0 : rows.findIndex((row) => row.querySelector('.finance-flow-name')!.textContent!.toLowerCase() === name.toLowerCase());
    // A part of a colour can be rounded up or down.
    const near = (found: readonly number[], wanted: string) => found.slice(0, 3).forEach((part, place) => expect(Math.abs(part - parseInt(wanted.slice(1 + place * 2, 3 + place * 2), 16)), `${name}: ${wanted}`).toBeLessThanOrEqual(1));
    near(paint.fill(chart.host.querySelectorAll(`.finance-flow-bands[data-side="${side}"] > path`)[at]!, 'fill'), band);
    if (bar) near(paint.fill(rows[at]!.querySelector('i')!, 'background'), bar);
  }
  chart.end();
});

describe.each(looks())('$look, $mode', ({ look, mode }) => {
  beforeEach(() => wear(look, mode));

  it('every name and amount of the money flow can be read on every band', () => {
    const faint: string[] = [];
    const seen = new Set<string | null>();
    everyMonth(MoneyFlow, (card) => {
      const bands = [...card.querySelectorAll('.finance-flow-bands > path')];
      for (const isOn of [false, true]) {
        bands.forEach((band) => band.setAttribute('data-on', String(isOn)));
        const paint = painter(FILES);
        const words = [card.querySelector('.finance-flow-name')!, card.querySelector('.finance-flow-sum')!];
        for (const band of oneOfEach(bands)) {
          seen.add(`${band.getAttribute('data-hue')} ${band.getAttribute('data-step')}`);
          for (const word of words) {
            const found = contrast(paint.words(word), paint.fill(band, 'fill'));
            if (found < ENOUGH) faint.push(`${word.className} on ${band.getAttribute('data-hue')} ${band.getAttribute('data-step')}${isOn ? ', pointed at' : ''}: ${found.toFixed(2)}`);
          }
        }
      }
    });
    expect(faint).toEqual([]);
    const missing = kinds.filter((kind) => !seen.has(`${inkOf(kind)['data-hue']} ${inkOf(kind)['data-step']}`));
    expect(missing).toEqual([]);
  });

  it.each(['boxes', 'pie'])('every word of where it went can be read, as %s', (shape) => {
    localStorage.setItem('workspace.finance.where', shape);
    const faint: string[] = [];
    let many = 0;
    everyMonth(WhereItWent, (card) => {
      const paint = painter(FILES);
      const behind = paint.fill(card, 'background');
      const check = (word: Element, on: Parameters<typeof contrast>[1], where: string) => {
        many += 1;
        const found = contrast(paint.words(word), on);
        if (found < ENOUGH) faint.push(`${word.textContent} on ${nameOfColour(on)}, ${where}: ${found.toFixed(2)}`);
      };
      for (const box of oneOfEach(card.querySelectorAll('.finance-boxes > button'))) for (const word of box.querySelectorAll('span')) check(word, paint.fill(box, 'background'), `box ${box.getAttribute('data-hue')} ${box.getAttribute('data-step')}`);
      for (const word of card.querySelectorAll('.finance-pie p > *')) check(word, behind, 'in the ring');
      for (const row of card.querySelectorAll('.finance-beside button[data-on]')) for (const word of row.querySelectorAll(':scope > span')) check(word, laidOn(paint.fill(row, 'background'), behind), 'the chosen row');
    });
    expect(faint).toEqual([]);
    expect(many).toBeGreaterThan(shape === 'boxes' ? 40 : 10);
  });
});
