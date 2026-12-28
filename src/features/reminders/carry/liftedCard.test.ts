// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { liftOff, type Hand } from './liftedCard';

/** jsdom lays nothing out, so every part says here where it is. */
const places = new Map<Element, DOMRect>();
const place = (part: Element, x: number, y: number, width: number, height: number) => places.set(part, new DOMRect(x, y, width, height));
const animate = vi.fn((_frames: Keyframe[] | PropertyIndexedKeyframes, _options?: unknown) => ({ onfinish: null as null | (() => void) }));
let isStill = false;

const mouse = (x: number, y: number): Hand => ({ x, y, isFinger: false });
const finger = (x: number, y: number): Hand => ({ x, y, isFinger: true });
const box = () => document.querySelector<HTMLElement>('.carry')!;
const paper = () => box().querySelector<HTMLElement>('.carry-card')!;
const news = () => paper().querySelector<HTMLElement>(':scope > small')!;
const at = () => /translate3d\((-?[\d.]+)px, (-?[\d.]+)px/.exec(box().style.transform)!.slice(1).map(Number);
const lean = () => parseFloat(paper().style.getPropertyValue('--lean'));
const rise = () => paper().style.getPropertyValue('--rise');

function row({ width = 340, height = 46 } = {}) {
  document.body.innerHTML = `
    <section class="reminders"><div class="rows">
      <div class="row reminder-card" style="--row-pad: 7px" id="milk-row" data-reminder-id="milk">
        <div class="row-line"><input type="checkbox" aria-label="Toggle reminder: Buy milk">
          <span class="row-title">Buy milk</span> <button class="row-when">9 AM</button></div>
        <div class="sub">Take a bag</div>
      </div>
    </div></section>`;
  const card = document.querySelector('.row')!;
  const words = document.querySelector<HTMLElement>('.row-title')!;
  place(card, 20, 100, width, height);
  place(words, 52, 110, 80, 24);
  return words;
}
function entry() {
  document.body.innerHTML = `
    <section class="reminders"><div class="cal-in cal-month"><div class="cal-day"><button class="cal-ev" style="color: red">
      <span class="cal-words" data-reminder-id="milk"><span class="cal-time" style="display: none">9 AM</span>
      <span class="cal-title">Buy milk</span></span></button></div></div></section>`;
  const words = document.querySelector<HTMLElement>('.cal-title')!;
  place(document.querySelector('.cal-ev')!, 200, 300, 110, 24);
  place(words, 214, 303, 80, 18);
  return words;
}

beforeEach(() => {
  isStill = false;
  vi.stubGlobal('matchMedia', () => ({ matches: isStill }));
  // Only what is written here is ever read.
  vi.stubGlobal('DOMMatrixReadOnly', class {
    e: number;
    f: number;
    constructor(from: string) {
      [this.e = 0, this.f = 0] = (from.match(/-?[\d.]+(?=px)/g) ?? []).map(Number);
    }
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return places.get(this) ?? new DOMRect();
  });
  vi.spyOn(Element.prototype, 'getClientRects').mockImplementation(function (this: Element) {
    return (places.has(this) ? [places.get(this)] : []) as unknown as DOMRectList;
  });
  Object.assign(Element.prototype, { animate });
});
afterEach(() => {
  document.body.innerHTML = '';
  places.clear();
  animate.mockClear();
  Reflect.deleteProperty(Element.prototype, 'animate');
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe.each([['a mouse', mouse], ['a finger', finger]])('with %s', (_name, hand) => {
  it('lifts the whole row from exactly where it is, and it goes with the hand', () => {
    const card = liftOff(row(), hand(70, 120));
    expect(at()).toEqual([20, 100]);
    expect(box().classList.contains('is-up')).toBe(true);
    // It leans around the point the hand holds on to.
    expect(paper().style.transformOrigin).toBe('50px 20px');
    expect(paper().querySelector('.row')!.textContent).toContain('9 AM');
    expect(paper().querySelector('.sub')!.textContent).toBe('Take a bag');
    expect(paper().querySelector<HTMLElement>('.row')!.style.width).toBe('340px');
    expect(paper().querySelector<HTMLElement>('.reminders')!.style.getPropertyValue('--row-pad').trim()).toBe('7px');
    card.follow(hand(90, 175));
    expect(at()).toEqual([40, 155]);
  });

  it('settles flat into its new place, and only then the one in the list is there', () => {
    const words = row();
    const card = liftOff(words, hand(70, 120));
    card.follow(hand(70, 220));
    place(document.querySelector('.row')!, 20, 190, 340, 46);
    place(words, 52, 200, 80, 24);
    expect(card.settleInto(words, new DOMRect(0, 0, 400, 800))).toBe(true);
    expect(box().className).toBe('carry is-down');
    const [hidden, way] = animate.mock.calls;
    expect(hidden![0]).toEqual({ opacity: [0, 0] });
    expect(animate.mock.contexts[0]).toBe(document.querySelector('.rows > .row'));
    expect(way![0]).toEqual({ transform: ['translate3d(20px, 200px, 0)', 'translate3d(20px, 190px, 0)'] });
    animate.mock.results[1]!.value.onfinish();
    animate.mock.results[2]!.value.onfinish();
    expect(box()).toBeNull();
  });
});

it('is only a picture: nobody can press it, hear it or find it by its name', () => {
  liftOff(row(), mouse(70, 120));
  expect(box().inert).toBe(true);
  expect(box().getAttribute('aria-hidden')).toBe('true');
  expect(box().querySelectorAll('[id], [aria-label], [data-reminder-id]')).toHaveLength(0);
  // The real one keeps all of it.
  expect(document.querySelectorAll('#milk-row[data-reminder-id], input[aria-label]')).toHaveLength(2);
});

it('leans less the wider it is, so its ends never reach far', () => {
  liftOff(row({ width: 340 }), mouse(70, 120));
  expect(lean()).toBe(2);
  liftOff(row({ width: 900 }), mouse(70, 120));
  expect(lean()).toBeGreaterThan(0.5);
  expect(450 * Math.sin((lean() * Math.PI) / 180)).toBeLessThan(9.1);
});

it('brings only its first line along when many steps make it tall', () => {
  liftOff(row({ height: 400 }), mouse(70, 120));
  expect(paper().querySelector('.row-title')!.textContent).toBe('Buy milk');
  expect(paper().querySelector('.sub')).toBeNull();
});

it('floats above a finger only where that would cover all of it', () => {
  liftOff(entry(), finger(230, 310));
  expect(rise()).toBe('-34px');
  liftOff(entry(), mouse(230, 310));
  expect(rise()).toBe('');
  liftOff(row(), finger(70, 120));
  expect(rise()).toBe('');
});

it('lifts the box of the calendar as it looks there', () => {
  liftOff(entry(), mouse(230, 310));
  expect(at()).toEqual([200, 300]);
  expect(box().classList.contains('is-small')).toBe(true);
  expect(paper().firstElementChild!.className).toBe('cal-month');
  expect(paper().querySelector<HTMLElement>('.cal-time')!.style.display).toBe('none');
  expect(paper().querySelector<HTMLElement>('.cal-title')!.style.color).toBe('rgb(255, 0, 0)');
});

it('says what it would become on the side the hand is not on, and is pale where nothing takes it', () => {
  const card = liftOff(row(), mouse(70, 120));
  expect(box().classList.contains('is-held-right')).toBe(false);
  card.say('tomorrow');
  expect(news().textContent).toBe('tomorrow');
  card.say('', { isRefused: true });
  expect(news().textContent).toBe('');
  expect(box().classList.contains('is-no')).toBe(true);
  liftOff(row(), mouse(300, 120));
  expect(box().classList.contains('is-held-right')).toBe(true);
});

it('is just gone when nobody would see it land, or when nothing should move', () => {
  const words = row();
  expect(liftOff(words, mouse(70, 120)).settleInto(words, new DOMRect(0, 300, 400, 500))).toBe(false);
  expect(box()).toBeNull();
  expect(liftOff(words, mouse(70, 120)).settleInto(null, undefined)).toBe(false);
  isStill = true;
  expect(liftOff(words, mouse(70, 120)).settleInto(words, undefined)).toBe(false);
  expect(box()).toBeNull();
  expect(animate).not.toHaveBeenCalled();
});
