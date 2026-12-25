// @vitest-environment jsdom
import { act, createRef } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SettlingCalendar } from './SettlingCalendar';
import type { CalendarView } from './calendarModel';

/* A small calendar as on a phone: one day below the other. jsdom lays nothing out, so here the name of a
   day is 30 high and every line in it 20. */

interface Movement {
  part: string;
  id: string;
  from: Record<string, string>;
  cancel: () => void;
}
let moves: Movement[];
let isGone: string[];
let root: Root;
const calendar = createRef<HTMLDivElement>();

const nameOf = (part: Element) => part.getAttribute('data-name') ?? part.className;
const heightOf = (part: Element): number =>
  part.matches('li') ? (part.className === 'cal-held' ? 0 : 20)
    : part.matches('.cal-day-head') ? 30
      : [...part.children].reduce((sum, one) => sum + heightOf(one), 0);
/** How far below the top of the page it begins. */
const topOf = (part: Element): number => {
  if (part === calendar.current || !part.parentElement) return 0;
  const before = [...part.parentElement.children].slice(0, [...part.parentElement.children].indexOf(part));
  return topOf(part.parentElement) + before.reduce((sum, one) => sum + heightOf(one), 0);
};

type Days = Record<string, string[]>;
interface Shown {
  any?: string[];
  days: Days;
  view?: CalendarView;
  offset?: number;
  inHand?: object | null;
}
const lines = (names: string[]) => (
  <ul className="cal-items">
    {names.map((name) => (
      <li key={name} data-name={name} className={name === 'gap' ? 'cal-gap' : name.startsWith('held') ? 'cal-held' : undefined} />
    ))}
  </ul>
);
/** Every call gets its own days, as they are when something has changed. */
const show = ({ any = [], days, view = 'week', offset = 0, inHand = null }: Shown) =>
  act(() =>
    root.render(
      <div ref={calendar}>
        <SettlingCalendar calendar={calendar} view={view} offset={offset} days={[]} anyDay={[]} inHand={inHand}>
          <section className="cal-any">{lines(any)}</section>
          <div className="cal-in">
            <div key={view} className={`cal-${view}`}>
              {Object.entries(days).map(([day, names], place) => (
                <div key={place} className="cal-day">
                  <div className="cal-day-head" data-name={day} />
                  {lines(names)}
                </div>
              ))}
            </div>
          </div>
        </SettlingCalendar>
      </div>
    )
  );
/** What moves now, and from where. */
const read = () => Object.fromEntries(moves.map(({ part, from }) => [part, from.height ?? from.transform ?? `opacity ${from.opacity}`]));

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', () => ({ matches: false }));
  moves = [];
  isGone = [];
  HTMLElement.prototype.animate = function (frames, timing) {
    const from = Object.fromEntries(Object.entries(frames as Record<string, unknown[]>).map(([name, values]) => [name, String(values[0])]));
    const id = (timing as KeyframeAnimationOptions).id!;
    const movement = { part: nameOf(this), id, from, on: this, cancel: () => void isGone.push(nameOf(this)) };
    moves.push(movement);
    return movement as unknown as Animation;
  };
  HTMLElement.prototype.getAnimations = function () {
    return moves.filter((one) => this.contains((one as unknown as { on: Element }).on)) as unknown as Animation[];
  };
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return new DOMRect(0, topOf(this), 300, heightOf(this));
  });
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockImplementation(function (this: HTMLElement) {
    return heightOf(this);
  });
  root = createRoot(document.body.appendChild(document.createElement('div')));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  for (const name of ['animate', 'getAnimations'] as const) delete (HTMLElement.prototype as Partial<HTMLElement>)[name];
});

describe('the days of the calendar', () => {
  it('make room: the entries and the names of the days slide, and what is below glides along', () => {
    show({ days: { Sun: ['a', 'b'], Mon: ['c'] } });
    expect(moves).toEqual([]);
    show({ days: { Sun: ['a', 'gap', 'b'], Mon: ['c'] }, inHand: {} });
    expect(read()).toEqual({
      b: 'translate(0px, -20px)',
      Mon: 'translate(0px, -20px)',
      c: 'translate(0px, -20px)',
      'cal-in': '120px'
    });
  });

  it('let a new entry come softly, and leave the hidden one alone', () => {
    show({ days: { Sun: ['a', 'held'] }, inHand: {} });
    show({ days: { Sun: ['a', 'held', 'new'] }, inHand: {} });
    expect(read()).toEqual({ new: 'opacity 0', 'cal-in': '50px' });
  });

  it('glide down when "Any day" needs one more line, and nothing in them slides on its own then', () => {
    show({ any: ['x'], days: { Sun: ['a'] } });
    show({ any: ['x', 'gap'], days: { Sun: ['a'] }, inHand: {} });
    expect(read()).toEqual({ 'cal-any': '20px' });
  });

  it('go on from where they are when something changes on the way', () => {
    show({ days: { Sun: ['a', 'b'] } });
    show({ days: { Sun: ['gap', 'a', 'b'] }, inHand: {} });
    expect(isGone).toEqual([]);
    const running = [...moves].map(({ part }) => part);
    show({ days: { Sun: ['a', 'gap', 'b'] }, inHand: {} });
    expect(isGone).toEqual(running);
  });

  it('come from the side they are on when the calendar turns, and nothing slides besides', () => {
    show({ days: { Sun: ['a'], Mon: [] } });
    show({ days: { Sun: ['b', 'c'], Mon: ['d'] }, offset: 1 });
    expect(moves.map(({ part, id, from }) => [part, id, from.transform ?? from.height])).toEqual([
      ['cal-in', 'settle', '80px'],
      ['cal-week', 'turn', 'translateX(14px)']
    ]);
    moves = [];
    show({ days: { Sun: ['a'], Mon: [] }, offset: 0 });
    expect(read()['cal-week']).toBe('translateX(-14px)');
    moves = [];
    show({ days: { Sun: ['a'], Mon: [] }, view: 'month' });
    expect(read()).toEqual({ 'cal-month': 'translateX(0px)' });
  });

  it('do not move for somebody who asked for less movement', () => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
    show({ days: { Sun: ['a', 'b'] } });
    show({ days: { Sun: ['gap', 'a', 'b'] }, inHand: {} });
    show({ days: { Sun: ['c'] }, offset: 1 });
    expect(moves).toEqual([]);
  });
});
