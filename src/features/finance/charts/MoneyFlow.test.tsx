// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Flow, StretchSum } from '../../../domain/finance/types';
import { ALL, type Only } from '../shown';
import { shareWords } from '../words';
import type { ChartProps } from './card/types';
import { flowPlaces } from './flowPlaces';

let flow: Flow;
let sum: StretchSum;
vi.mock('../../../domain/finance/find', async (original) => ({ ...(await original<object>()), flowOf: () => flow, stretchSum: () => sum }));
const { MoneyFlow } = await import('./MoneyFlow');
const { stretchOf } = await import('../../../domain/finance/find');

const WHOLE: Flow = {
  total: 1_508_052,
  sources: [
    { label: 'Brightwater Logistics', amount: 1_503_852, kind: 'source', key: 'BRIGHTWATERLOGISTICS' },
    { label: 'Sam Example', amount: 4_200, kind: 'source', key: 'PERSON EXAMPLE SAM' }
  ],
  uses: [
    { label: 'Housing', amount: 435_000, kind: 'use', category: 'Housing' },
    { label: 'Groceries', amount: 192_713, kind: 'use', category: 'Groceries' },
    { label: 'No category', amount: 205_104, kind: 'use' },
    { label: 'Everything else', amount: 96_368, kind: 'use' },
    { label: 'Left', amount: 578_867, kind: 'left' }
  ]
};

Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
let root: Root;
let host: HTMLElement;
const leads: Array<Only | null> = [];
const draw = (more: Partial<ChartProps> = {}) => act(async () => root.render(
  <MoneyFlow rows={[]} stretch={stretchOf('2026-12', '3m')} today="2027-01-02" shown={ALL} onLead={(only) => leads.push(only)} onDay={() => {}} {...more} />
));
const words = (part: Element | null) => (part?.textContent ?? '').replace(/\s+/g, ' ').trim();
const reading = () => words(host.querySelector('.finance-reading > p:not([aria-hidden])'));
/** What keeps the room above the drawing, so nothing below it moves while the names are read out. */
const room = () => words(host.querySelector('.finance-reading > p[aria-hidden]'));
const ends = () => [...host.querySelectorAll<HTMLButtonElement>('button.finance-flow-end')];
const end = (label: string) => ends().find((one) => one.getAttribute('aria-label')?.startsWith(`${label},`)) as HTMLButtonElement;
const press = (key: string) => act(async () => { document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })); });
const active = () => document.activeElement?.getAttribute('aria-label')?.split(',')[0];

beforeEach(() => {
  flow = WHOLE;
  sum = { in: 1_508_052, out: 929_185, left: 578_867 };
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
  vi.stubGlobal('CSS', { escape: (text: string) => text });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  leads.length = 0;
  vi.unstubAllGlobals();
});

describe('where everything of the flow stands', () => {
  const many: Flow = {
    total: 1_000_000,
    sources: Array.from({ length: 6 }, (_, at) => ({ label: `Source ${at}`, amount: at ? 2_000 : 990_000, kind: 'source' as const })),
    uses: Array.from({ length: 9 }, (_, at) => ({ label: `Use ${at}`, amount: at ? 1 : 999_992, kind: 'use' as const }))
  };

  it.each([24, 40])('gives every end a room of at least %i, and no room lies over the next one or outside', (low) => {
    for (const one of [WHOLE, many]) {
      const { height, sources, uses } = flowPlaces(one, low);
      for (const side of [sources, uses]) {
        side.forEach(({ top, room, from, to }, at) => {
          expect(room).toBeGreaterThanOrEqual(low);
          expect(from).toBeGreaterThanOrEqual(top);
          expect(to).toBeLessThanOrEqual(top + room + 0.001);
          const next = side[at + 1];
          if (next) expect(next.top).toBeCloseTo(top + room);
        });
        expect(side[0]?.top).toBeGreaterThanOrEqual(0);
        expect((side.at(-1)?.top ?? 0) + (side.at(-1)?.room ?? 0)).toBeLessThanOrEqual(height + 0.001);
      }
    }
  });

  it('fills the middle from both sides without air, each part as thick as its amount', () => {
    const { middle, sources, uses } = flowPlaces(WHOLE, 24);
    for (const side of [sources, uses]) {
      expect(side[0]?.midFrom).toBeCloseTo(middle.from);
      expect(side.at(-1)?.midTo).toBeCloseTo(middle.to);
      side.forEach((one, at) => { if (at) expect(one.midFrom).toBeCloseTo(side[at - 1]?.midTo ?? 0); });
    }
    const [housing, groceries] = uses;
    expect((housing?.to ?? 0) - (housing?.from ?? 0)).toBeCloseTo(((housing?.midTo ?? 0) - (housing?.midFrom ?? 0)));
    expect(((housing?.to ?? 0) - (housing?.from ?? 0)) / ((groceries?.to ?? 0) - (groceries?.from ?? 1))).toBeCloseTo(435_000 / 192_713);
  });

  it('still shows the smallest amount', () => {
    const { uses } = flowPlaces(many, 24);
    expect((uses[8]?.to ?? 0) - (uses[8]?.from ?? 0)).toBe(2);
  });
});

describe('Money flow', () => {
  it('says all three sums, and names both sides', async () => {
    await draw();
    expect(reading()).toBe('$15,080.52 came in $9,291.85 went out $5,788.67 is left');
    const [from, to] = [...host.querySelectorAll('ul')].map((side) => [...side.querySelectorAll('.finance-flow-end')].map(words));
    expect(from).toEqual(['Brightwater Logistics $15,038.52', 'Sam Example $42']);
    expect(to).toEqual(['Housing $4,350', 'Groceries $1,927', 'No category $2,051', 'Everything else $964', 'Left $5,789']);
  });

  it('a press leads to the lines of an end, and a second one brings all lines back', async () => {
    await draw();
    await act(async () => end('Groceries').click());
    expect(leads).toEqual([{ by: 'bar', name: 'Groceries', categories: ['Groceries'] }]);
    await draw({ shown: { ...ALL, only: leads[0] ?? null } });
    expect(end('Groceries').getAttribute('aria-pressed')).toBe('true');
    expect(end('Housing').getAttribute('aria-pressed')).toBe('false');
    await act(async () => end('Groceries').click());
    expect(leads.at(-1)).toBeNull();
  });

  it('what is left has no lines, so it is no button', async () => {
    await draw();
    expect(ends().map((one) => one.getAttribute('aria-label')?.split(',')[0])).not.toContain('Left');
  });

  it('the keyboard stops once and goes on with the arrow keys, and the line reads each end out as a screen reader hears it', async () => {
    await draw();
    expect(ends().filter((one) => one.tabIndex === 0)).toHaveLength(1);
    await act(async () => ends().find((one) => one.tabIndex === 0)?.focus());
    expect(active()).toBe('Housing');
    expect(reading()).toBe('Housing $4,350.00 47% of what went out');
    expect(room()).toBe('$15,080.52 came in $9,291.85 went out $5,788.67 is left');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Housing, $4,350.00, 47% of what went out');
    await press('ArrowDown');
    expect(active()).toBe('Groceries');
    await press('End');
    expect(active()).toBe('Everything else');
    await press('ArrowDown');
    expect(active()).toBe('Everything else');
    // Across it goes to the end at about the same height, and that is the big one.
    await press('ArrowLeft');
    expect(reading()).toBe(`Brightwater Logistics $15,038.52 ${shareWords(1_503_852 / 1_508_052)} of what came in`);
    await press('ArrowDown');
    expect(reading()).toBe('Sam Example $42.00 <1% of what came in');
    await press('ArrowRight');
    expect(active()).toBe('Everything else');
    await act(async () => (document.activeElement as HTMLElement).blur());
    expect(reading()).toMatch(/^\$15,080\.52 came in/);
    expect(ends().filter((one) => one.tabIndex === 0)).toHaveLength(1);
  });

  it('when more went out than came in, the gap is filled from before', async () => {
    flow = {
      total: 300_000,
      sources: [{ label: 'Brightwater Logistics', amount: 200_000, kind: 'source', key: 'B' }, { label: 'More than came in', amount: 100_000, kind: 'from before' }],
      uses: [{ label: 'Housing', amount: 300_000, kind: 'use', category: 'Housing' }]
    };
    sum = { in: 200_000, out: 300_000, left: -100_000 };
    await draw();
    expect(reading()).toBe('$2,000.00 came in $3,000.00 went out $1,000.00 more than came in');
    expect(words(host.querySelector('ul'))).toContain('More than came in $1,000');
    expect(end('More than came in')).toBeUndefined();
  });

  it('an empty time says so and draws nothing', async () => {
    flow = { total: 0, sources: [], uses: [] };
    sum = { in: 0, out: 0, left: 0 };
    await draw();
    expect(words(host)).toBe('Nothing came in or went out from Oct to Dec 2026.');
    expect(host.querySelector('svg, button')).toBeNull();
  });

  it('on a narrow phone the amounts stand below the names, at all ends or at none', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(320);
    const stacked = () => new Set([...host.querySelectorAll('[aria-label="Went to"] .finance-flow-end')].map((one) => one.getAttribute('data-stacked')));
    await draw();
    expect(stacked()).toEqual(new Set(['false']));
    flow = { ...WHOLE, uses: WHOLE.uses.map((one, at) => (at === 1 ? { ...one, label: 'Personal Care & Fitness' } : one)) };
    await draw();
    expect(stacked()).toEqual(new Set(['true']));
    expect(host.querySelector('.finance-flow-text')).toBeNull();
    vi.restoreAllMocks();
  });

  it('a name that is too long for a line of a small phone breaks together with its amount', async () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(264);
    flow = { ...WHOLE, uses: WHOLE.uses.map((one, at) => (at === 1 ? { ...one, label: 'Personal Care & Fitness' } : one)) };
    await draw();
    expect([...host.querySelectorAll('.finance-flow-text')].map(words)).toEqual(['Personal Care & Fitness $1,927']);
    vi.restoreAllMocks();
  });
});
