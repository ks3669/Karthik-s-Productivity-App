// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flyTo, placeInMenu } from './fly';
import { bringTitle, growOut, seenAt, shrinkBack, takeTitleBack } from './grow';
import { pressed } from './pressed';

interface Move { name: string; frames: Record<string, unknown>[]; how: KeyframeAnimationOptions }
let moves: Move[] = [];
let calm = false;
let finished: Promise<unknown>;

/** jsdom draws nothing, so every part says itself where it stands: left, top, width, height. */
const show = (html: string) => { document.body.innerHTML = html; };
const part = (id: string) => document.getElementById(id)!;
const of = (name: string) => moves.filter((move) => move.name === name);

beforeEach(() => {
  moves = [];
  calm = false;
  finished = Promise.resolve();
  vi.stubGlobal('matchMedia', () => ({ matches: calm }));
  Object.assign(Element.prototype, {
    animate(this: Element, frames: Keyframe[] | PropertyIndexedKeyframes, how: KeyframeAnimationOptions) {
      moves.push({ name: this.id || this.className, frames: ([] as unknown[]).concat(frames) as Record<string, unknown>[], how });
      return { finished };
    }
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [left, top, width, height] = (this.getAttribute('data-at') ?? '0,0,0,0').split(',').map(Number);
    return { left, top, width, height, right: left + width, bottom: top + height } as DOMRect;
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, 'animate');
  document.body.innerHTML = '';
});

const PAGE = `
  <button id="from" data-at="100,400,200,50"><b id="words" data-at="120,410,80,20" style="font-size:16px">Print</b></button>
  <div id="skin" data-at="0,0,400,800"></div><div id="shade"></div><header id="bar"></header>
  <main id="body"><h1 id="title" data-at="20,60,240,48" style="font-size:32px">Print</h1><p id="more">Steps</p></main>`;

describe('a page that opens', () => {
  it('grows out of what was pressed and back into it, and only the empty sheet is stretched', async () => {
    show(PAGE);
    const sheet = { skin: part('skin'), shade: part('shade'), parts: [part('bar')] };
    growOut(sheet, part('from'));
    const place = 'translate(100px, 400px) scale(0.5, 0.0625)';
    expect(of('skin')[0].frames.map(({ transform }) => transform)).toEqual([place, 'none']);
    expect(of('bar')[0].frames[0]).toEqual({ opacity: 0, transform: 'translateY(8px)' });
    moves = [];
    await shrinkBack(sheet, part('from'));
    expect(of('skin').at(-1)!.frames.map(({ transform }) => transform)).toEqual(['none', place]);
    expect(of('bar')[0].frames).toEqual([{ opacity: [1, 0] }]);
    // Nothing that makes the browser lay the page out again.
    const changed = new Set(moves.flatMap(({ frames }) => frames.flatMap((frame) => Object.keys(frame))));
    expect([...changed].sort()).toEqual(['borderRadius', 'offset', 'opacity', 'transform', 'transformOrigin']);
  });

  it('keeps its corners as round on every step as they would be without the stretching', async () => {
    show(PAGE);
    part('from').style.borderTopLeftRadius = '25px';
    const sheet = { skin: part('skin'), parts: [] };
    /** What is seen of them: as wide and as high as the sheet makes them on that step. */
    const seen = () => {
      const [{ borderRadius, offset }] = moves.flatMap(({ frames }) => frames).filter((frame) => frame.borderRadius) as unknown as { borderRadius: string[]; offset: number[] }[];
      return borderRadius.map((radius, step) => {
        const [x, y] = radius.split(' / ').map(parseFloat);
        const isBack = borderRadius[0].startsWith('0');
        const at = isBack ? 1 - offset[step] : offset[step];
        return [x * (0.5 + 0.5 * at), y * (0.0625 + 0.9375 * at)].map((size) => Math.round(size * 10) / 10);
      });
    };
    growOut(sheet, part('from'));
    const opening = seen();
    expect([opening[0], opening.at(-1)]).toEqual([[25, 25], [0, 0]]);
    expect(opening.every(([x, y]) => x === y)).toBe(true);
    moves = [];
    await shrinkBack(sheet, part('from'));
    expect(seen()).toEqual(opening.reverse());
  });

  it('only comes up softly when what it came from cannot be seen', async () => {
    show(PAGE);
    part('from').dataset.at = '100,4000,200,50';
    growOut({ skin: part('skin'), parts: [] }, part('from'));
    growOut({ skin: part('skin'), parts: [] }, null);
    expect(of('skin').map(({ frames }) => frames[0].transform)).toEqual(['translateY(10px) scale(0.97)', 'translateY(10px) scale(0.97)']);
    await shrinkBack({ skin: part('skin'), parts: [] }, part('from'));
    expect(of('skin').at(-1)!.frames[0]).toMatchObject({ opacity: [1, 0] });
    expect([seenAt(part('from')), seenAt(null)]).toEqual([null, null]);
  });

  it('turns the words that were pressed into its title, and the title into the words again', () => {
    show(PAGE);
    bringTitle(part('body'), part('title'), part('words'));
    expect(of('title')[0].frames[0].transform).toBe('translate(100px, 350px) scale(0.5)');
    // Around it everything comes up, and the title itself never fades.
    expect(moves.map(({ name }) => name)).toEqual(['more', 'title']);
    moves = [];
    expect(takeTitleBack(part('body'), part('title'), part('words'))).toEqual([part('more')]);
    expect(of('title')[0].frames[1].transform).toBe('translate(100px, 350px) scale(0.5)');
    expect(takeTitleBack(part('body'), part('title'), null)).toEqual([part('body')]);
  });

  it('is simply there for somebody who wants nothing to move', async () => {
    show(PAGE);
    calm = true;
    const sheet = { skin: part('skin'), shade: part('shade'), parts: [part('bar')] };
    growOut(sheet, part('from'));
    bringTitle(part('body'), part('title'), part('words'));
    flyTo(part('from'), 'Tomorrow', part('bar'));
    await shrinkBack(sheet, part('from'));
    expect(moves).toEqual([]);
  });

  it('goes on when the browser stops it half way', async () => {
    show(PAGE);
    finished = Promise.reject(new Error('cancelled'));
    await expect(shrinkBack({ skin: part('skin'), parts: [] }, part('from'))).resolves.toBeUndefined();
    await expect(shrinkBack({ skin: part('skin'), parts: [] }, null)).resolves.toBeUndefined();
  });
});

describe('words that fly into the menu', () => {
  const MENU = '<button id="bell" data-at="300,200,40,40"></button><nav><button id="away" data-place="calendar"></button><button id="here" data-place="calendar" data-at="80,700,60,50"><i id="sign"></i></button></nav>';

  it('go from the button to the place that can be seen, are no words for a screen reader, and leave nothing behind', async () => {
    show(MENU);
    const goal = placeInMenu('calendar');
    expect(goal?.id).toBe('here');
    flyTo(part('bell'), 'Tomorrow', goal);
    const chip = document.querySelector('.flying')!;
    expect([chip.textContent, chip.getAttribute('aria-hidden')]).toEqual(['Tomorrow', 'true']);
    expect(of('flying')[0].frames).toHaveLength(3);
    await finished;
    await Promise.resolve();
    expect(document.querySelector('.flying')).toBeNull();
    expect(of('sign')).toHaveLength(1);
  });

  it('stay where they are when the menu is away', () => {
    show('<button id="bell" data-at="300,200,40,40"></button>');
    flyTo(part('bell'), 'Tomorrow', placeInMenu('calendar'));
    expect([document.querySelector('.flying'), moves]).toEqual([null, []]);
  });
});

describe('what was pressed just now', () => {
  it('is the thing around the finger, also with Enter, and only for a moment', () => {
    const now = vi.spyOn(performance, 'now').mockReturnValue(1000);
    show('<div class="row" id="row"><span id="in">Milk</span></div><button id="go"><i id="sign"></i></button><p id="text">Words</p>');
    part('in').click();
    expect(pressed()?.id).toBe('row');
    part('sign').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    expect(pressed()?.id).toBe('go');
    // A press on plain words, or another key, is no answer to anything.
    part('text').click();
    part('in').dispatchEvent(new KeyboardEvent('keydown', { key: 'a', bubbles: true }));
    expect(pressed()?.id).toBe('go');
    now.mockReturnValue(2600);
    expect(pressed()).toBeNull();
  });
});
