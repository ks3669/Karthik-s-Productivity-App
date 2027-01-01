import { act, type ComponentType } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { vi } from 'vitest';
import { stretchOf } from '../../../domain/finance/find';
import type { Cents, Day, Period, Transaction } from '../../../domain/finance/types';
import { ALL, pick, type Only } from '../shown';
import type { ChartProps } from './card/types';

/** Draws one chart with made-up lines, and uses it like a person. */

let number = 0;
/** One line: what came in is above zero. */
export const line = (date: Day, amount: Cents, more: Partial<Transaction> = {}): Transaction => ({
  id: `l${(number += 1)}`,
  accountId: 'a',
  importId: 'i',
  date,
  amount,
  description: amount > 0 ? 'BRIGHTWATER LOGISTICS PAYROLL' : 'MAPLE MARKET',
  category: amount > 0 ? 'Income' : 'Groceries',
  ...more
});

/** So wide is every chart here, in points. It begins at the left edge. */
export const WIDTH = 1000;

export function showChart(Chart: ComponentType<ChartProps>) {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  const host = document.createElement('div');
  document.body.append(host);
  const root: Root = createRoot(host);
  const led: Array<Only | null> = [];
  let now: { rows: Transaction[]; stretch: ChartProps['stretch'] } = { rows: [], stretch: stretchOf('2026-12', 'month') };

  const plot = () => host.querySelector<HTMLElement>('[role=slider]');
  const clean = (text: string | null | undefined) => (text ?? '').replace(/\s+/g, ' ').trim();
  const send = (type: string, how: MouseEventInit = {}) => act(() => {
    const at = plot()!;
    at.getBoundingClientRect = () => ({ left: 0, width: WIDTH, top: 0, height: 150, right: WIDTH, bottom: 150, x: 0, y: 0, toJSON: () => '' });
    at.dispatchEvent(new MouseEvent(type, { bubbles: true, ...how }));
  });
  const button = (words: string | RegExp) => [...host.querySelectorAll<HTMLButtonElement>('button')]
    .find(({ textContent }) => (typeof words === 'string' ? clean(textContent) === words : words.test(clean(textContent))));

  return {
    host,
    led,
    plot,
    button,
    draw(rows: Transaction[], period: Period = 'month', month = '2026-12', today: Day = '2027-01-01', card?: string) {
      now = { rows, stretch: stretchOf(month, period) };
      act(() => root.render(
        <Chart {...now} today={today} card={card} shown={ALL} onLead={(only) => led.push(only)} onDay={() => {}} />
      ));
    },
    /** What the line above the drawing says right now. */
    reading: () => [...host.querySelectorAll('.finance-reading > :not([aria-hidden]) > *')].map(({ textContent }) => clean(textContent)).join(' | '),
    /** The mouse goes to a place without a press. 0 is the left end, 1 the right one. */
    look: (part: number) => send('pointermove', { clientX: part * WIDTH }),
    press: (part: number) => send('pointerdown', { clientX: part * WIDTH, buttons: 1 }),
    drag: (part: number) => send('pointermove', { clientX: part * WIDTH, buttons: 1 }),
    // React hears that a pointer leaves from this one
    leave: () => send('pointerout', { relatedTarget: document.body }),
    scrolls: () => send('pointercancel'),
    key: (key: string, how: KeyboardEventInit = {}) => {
      const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...how });
      act(() => { plot()!.dispatchEvent(event); });
      return event;
    },
    click: (words: string | RegExp) => act(() => { button(words)!.click(); }),
    /** What the lines add up to that the last press has led to: in, out, and how many they are. */
    ledTo() {
      const lines = pick(now.rows, now.stretch, { ...ALL, only: led.at(-1) ?? null });
      const sum = (some: Transaction[]) => some.reduce((all, { amount }) => all + amount, 0);
      return { in: sum(lines.filter(({ category }) => category === 'Income')), out: 0 - sum(lines.filter(({ category }) => category !== 'Income')), lines: lines.length };
    },
    end() {
      act(() => root.unmount());
      host.remove();
    }
  };
}
