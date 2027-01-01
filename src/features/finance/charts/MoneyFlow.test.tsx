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
const heads = () => [...host.querySelectorAll('.finance-flow-heads > span')].map(words);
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

  it('spending has the colour of its category, what came in and what is left are blue, and what was there before is grey', async () => {
    const hues = (side: string, what: string) => [...host.querySelectorAll(`[data-side="${side}"] ${what}`)].map((one) => one.getAttribute('data-hue'));
    flow = { ...WHOLE, sources: [...WHOLE.sources, { label: 'Shopping', amount: 2_000, kind: 'source', category: 'Shopping', key: 'S' }, { label: 'More than came in', amount: 1_000, kind: 'from before' }] };
    await draw();
    // A band and its bar always have the same one. Money that a shop gave back came in as well.
    for (const what of ['.finance-flow-end > i', '> path']) {
      expect(hues('from', what)).toEqual(['blue', 'blue', 'blue', null]);
      expect(hues('to', what)).toEqual(['green', 'orange', 'gray', 'gray', 'blue']);
    }
  });

  it('with only a credit card it says what was paid with it, and never what came in', async () => {
    flow = { total: 300_000, sources: [{ label: 'More than came in', amount: 300_000, kind: 'from before' }], uses: [{ label: 'Housing', amount: 300_000, kind: 'use', category: 'Housing' }] };
    sum = { in: 0, out: 300_000, left: -300_000 };
    await draw({ card: 'Credit card ··9931' });
    expect(reading()).toBe('$3,000.00 went out');
    expect(heads()).toEqual(['Paid with', 'Went to']);
    expect(words(host.querySelector('ul'))).toBe('Credit card ··9931 $3,000');
    expect(words(host)).not.toMatch(/came in|left/i);

    // A month in which shops gave back more than was spent.
    flow = { total: 50_000, sources: [{ label: 'Shopping', amount: 50_000, kind: 'source', category: 'Shopping', key: 'S' }], uses: [{ label: 'Pets', amount: 20_000, kind: 'use', category: 'Pets' }, { label: 'Left', amount: 30_000, kind: 'left' }] };
    sum = { in: 50_000, out: 20_000, left: 30_000 };
    await draw({ card: 'Credit card ··9931' });
    expect(reading()).toBe('$200.00 went out $300.00 more came back');
    expect(heads()).toEqual(['Came from', 'Went to']);
    expect(end('Shopping').getAttribute('aria-label')).toBe('Shopping, $500.00, 100% of what came back');
    expect(words(host)).not.toMatch(/came in|left/i);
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

  describe('on the smallest phone with large letters', () => {
    /** How much room the words of this end have, in points. One line of letters is 16. */
    const roomOf = (label: string) => {
      const row = [...host.querySelectorAll<HTMLElement>('.finance-flow-end')].find((one) => words(one).startsWith(label))!;
      return Math.round((parseFloat(row.style.height) / 100) * parseFloat(host.querySelector<HTMLElement>('.finance-flow-drawing')!.style.height) * 16);
    };
    beforeEach(() => {
      vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
      vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(258);
      // Without a browser each letter is 0.52 of the size wide: 8.45 pixels here. A line has room for 8 at the left and for 14 at the right.
      document.documentElement.style.cssText = 'font-size: 20.8px; --text-xs: 0.78125rem; --text-2xs: 0.71875rem';
    });
    afterEach(() => {
      document.documentElement.style.cssText = '';
      vi.restoreAllMocks();
    });

    it('a name that needs three lines with its amount has room for them', async () => {
      const small = (label: string) => ({ label, amount: 1_927_00, kind: 'use' as const });
      flow = { ...WHOLE, total: 100_000_00, uses: [{ label: 'Housing', amount: 96_146_00, kind: 'use' }, small('Personal Care & Fitness'), small('Health')] };
      await draw();
      // 'Personal Care', '& Fitness' and '$1,927'.
      expect(roomOf('Personal Care & Fitness')).toBe(48);
      expect(roomOf('Health')).toBe(40);
    });

    it('a word that is wider than the line uses the air, then has smaller letters, and breaks only after that', async () => {
      // 132 pixels are there with the air beside the word. 14 letters have 118. 15 have 127, which is not sure to fit, and 20 never do.
      const small = (label: string) => ({ label, amount: 1_000, kind: 'use' as const });
      const long = ['Extraordinary!', 'Extraordinarily', 'Extraordinarinesses!'];
      flow = { ...WHOLE, uses: [{ label: 'Housing', amount: 1_505_052, kind: 'use' }, ...long.map(small)] };
      await draw();
      expect([...host.querySelectorAll('.finance-flow-text')].map(words)).toEqual(long.slice(1).map((label) => `${label} $10`));
      const isSmall = [...host.querySelectorAll<HTMLElement>('[aria-label="Went to"] .finance-flow-end')].map((one) => one.dataset.small);
      expect(isSmall).toEqual(['false', 'false', 'true', 'true']);
      expect(long.map(roomOf)).toEqual([40, 40, 48]);
    });

    it('a line that only just fits is not sure, so there is room for one more', async () => {
      // 'Personal Carey' has 118 of 120 pixels. A browser that draws it a little wider than it counts breaks after 'Personal'.
      flow = { ...WHOLE, uses: [{ label: 'Housing', amount: 1_507_052, kind: 'use' }, { label: 'Personal Carey Fitness', amount: 1_000, kind: 'use' }] };
      await draw();
      expect(roomOf('Personal Carey')).toBe(48);
    });

    it('a thin band leaves all of its words free, counted in the picture as wide as it really is', async () => {
      flow = { ...WHOLE, uses: [{ label: 'Housing', amount: 1_507_052, kind: 'use' }, { label: 'Transport', amount: 1_000, kind: 'use' }] };
      await draw();
      // The picture is 258 * 0.6 - 10 = 144.8 pixels wide. 'Transport' has 76.05 of them, 8 up to the bar and 5 behind it.
      const hole = host.querySelector('.finance-flow-bands[data-side="to"] clipPath path')!.getAttribute('d')!;
      expect(Number(/M100 [\d.]+H([\d.]+)/.exec(hole)![1])).toBeCloseTo(100 - ((8 + 76.05 + 5) / 144.8) * 100, 0);
    });

    it('where money came from, only a company may end in dots, and our own words have room', async () => {
      const source = (label: string, category?: 'Personal Care & Fitness') => ({ label, amount: 1_927_00, kind: 'source' as const, category });
      flow = { ...WHOLE, total: 100_000_00, sources: [{ label: 'Brightwater Logistics', amount: 94_219_00, kind: 'source' }, source('Juniper Street Dental Group'), source('Personal Care & Fitness', 'Personal Care & Fitness'), source('Everything else')] };
      await draw();
      const all = [...host.querySelectorAll<HTMLElement>('[aria-label="Came from"] .finance-flow-end')].map((one) => [words(one), one.dataset.company]);
      expect(all).toEqual([['Brightwater Logistics $94,219.00', 'true'], ['Juniper Street Dental Group $1,927', 'true'], ['Personal Care & Fitness $1,927', 'false'], ['Everything else $1,927', 'false']]);
      // 'Personal', 'Care &', 'Fitness' and the amount, and 'Everything', 'else' and the amount.
      expect([roomOf('Juniper'), roomOf('Personal'), roomOf('Everything else $1,927')]).toEqual([40, 64, 48]);
    });

    it('the name of what is missing has as many lines as it needs', async () => {
      const gap = { label: 'More than came in', amount: 100, kind: 'from before' as const };
      flow = { total: 300_000, sources: [{ label: 'Brightwater Logistics', amount: 299_900, kind: 'source', key: 'B' }, gap], uses: [{ label: 'Housing', amount: 300_000, kind: 'use' }] };
      await draw();
      // 'More', 'than', 'came in' and '$1'.
      expect(roomOf('More than came in')).toBe(64);
      // With a mouse it has one line, and two where the letters are too large for that.
      vi.stubGlobal('matchMedia', () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
      const withMouse = async (width: number) => {
        vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(width);
        await act(async () => root.unmount());
        root = createRoot(host);
        await draw();
        return [roomOf('More than came in'), host.querySelector<HTMLElement>('span.finance-flow-end')?.dataset.stacked];
      };
      // 'More than came in $1' is 169 pixels wide. This side has 34 % of the drawing, less 30 beside the words.
      expect(await withMouse(619)).toEqual([24, 'false']);
      document.documentElement.style.fontSize = '24px';
      expect(await withMouse(619)).toEqual([32, 'true']);
    });
  });
});
