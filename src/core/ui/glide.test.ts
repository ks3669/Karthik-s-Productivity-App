// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { arriveOnPage, carry, leavePage, turnPage } from './glide';

/** What was set in motion: the name of the part, and where it starts. */
let moved: [string, Keyframe][] = [];
let stopped: string[] = [];
let calm = false;

/** jsdom draws nothing, so every part says itself where it stands: left, top, width, height. */
function show(html: string) {
  document.body.innerHTML = `<div class="ws-stage-body" data-at="0,60,1000,600">${html}</div>`;
}
const page = (top: number, words = '') =>
  `<section class="page"><h2>Name</h2><div class="top"><div class="pill" data-at="100,${top},800,46"><i></i><input></div><p>Beside</p></div><ul></ul>${words}</section>`;
const names = () => moved.map(([name]) => name);

beforeEach(() => {
  moved = [];
  stopped = [];
  calm = false;
  vi.stubGlobal('matchMedia', () => ({ matches: calm }));
  Object.assign(Element.prototype, {
    animate(this: Element, frames: Keyframe[]) {
      moved.push([this.className || this.tagName, frames[0]]);
    },
    getAnimations(this: Element) {
      const name = this.className || this.tagName;
      return [
        { animationName: 'fade-in', cancel: () => stopped.push(name), finish: () => stopped.push(name + ', at its end'), pause: () => {} },
        { cancel: () => stopped.push(name + ', moved by code'), pause: () => {} }
      ];
    }
  });
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [left, top, width, height] = (this.getAttribute('data-at') ?? '0,0,0,0').split(',').map(Number);
    return new DOMRect(left, top, width, height);
  });
  vi.stubGlobal('DOMRect', class {
    constructor(public left: number, public top: number, public width: number, public height: number) {}
    get bottom() { return this.top + this.height; }
  });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(Element.prototype, 'animate');
  Reflect.deleteProperty(Element.prototype, 'getAnimations');
  document.body.innerHTML = '';
});

it('lets the white line glide to its new place while everything around it comes up', () => {
  show(page(200));
  leavePage();
  show(page(70));
  arriveOnPage();
  expect(moved.find(([name]) => name === 'pill')?.[1]).toEqual({ transform: 'translate(0px, 130px)' });
  // Its words are new, the parts beside it come up, and nothing it stands in may fade.
  expect(names().sort()).toEqual(['H2', 'I', 'INPUT', 'P', 'UL', 'pill']);
  expect(stopped.sort()).toEqual(['page', 'top']);
});

it('brings up what comes a moment later, but not what comes much later', async () => {
  vi.useFakeTimers();
  show(page(200));
  leavePage();
  show(page(70));
  arriveOnPage();
  moved = [];
  document.querySelector('.page')!.append('words', document.createElement('dl'));
  document.querySelector('ul')!.append(document.createElement('li'));
  await Promise.resolve();
  expect(names()).toEqual(['DL']);
  vi.advanceTimersByTime(400);
  document.querySelector('.page')!.append(document.createElement('dl'));
  await Promise.resolve();
  expect(names()).toEqual(['DL']);
  vi.useRealTimers();
});

it('changes the width of the line on the way when the new page is wider', () => {
  show(page(70));
  leavePage();
  show(page(70).replace('100,70,800,46', '40,70,900,46'));
  arriveOnPage();
  expect(moved.find(([name]) => name === 'pill')?.[1]).toEqual({ transform: 'translate(60px, 0px)', width: '800px' });
});

it.each([
  ['the old page had no line', '<section class="page"></section>', page(70)],
  ['the old line was scrolled away', page(-300), page(70)],
  ['the new page has no line', page(70), '<section class="page"></section>']
])('brings up the page as a whole when %s', (_, before, after) => {
  show(before);
  leavePage();
  show(after);
  arriveOnPage();
  expect(names()).toEqual(['page']);
});

it('moves nothing at the start, twice, while a page is still loading, or when somebody wants less motion', () => {
  show(page(70));
  arriveOnPage();
  leavePage();
  show('<div class="empty">Loading…</div>');
  arriveOnPage();
  show(page(70));
  arriveOnPage();
  calm = true;
  leavePage();
  show(page(200));
  arriveOnPage();
  carry(document.querySelector('h2'))(document.querySelector('h2'));
  expect(moved).toEqual([]);
});

it('carries what was pressed to its new place and size', () => {
  show('<b data-at="100,300,120,23" style="font-size: 15px"></b><h1 data-at="100,80,300,40" style="font-size: 30px"></h1>');
  carry(document.querySelector('b'))(document.querySelector('h1'));
  expect(moved).toEqual([['H1', { transformOrigin: '0 0', transform: 'translate(0px, 220px) scale(0.5)' }]]);
  carry(null)(document.querySelector('h1'));
  carry(document.querySelector('b'))(null);
  expect(moved).toHaveLength(1);
});

it('shows a big picture at once, so that it never comes apart from the bar in the colour of its sky', () => {
  const home = (top: number) => page(top).replace('<div class="top">', '<div class="top"><div class="sky"></div>');
  show(page(200));
  leavePage();
  show(home(70));
  arriveOnPage();
  expect(names().sort()).toEqual(['H2', 'I', 'INPUT', 'P', 'UL', 'pill']);

  // The same when the page before had no white line.
  moved = [];
  show('<section class="page">Words</section>');
  leavePage();
  show(home(70));
  arriveOnPage();
  expect(names().sort()).toEqual(['H2', 'P', 'UL', 'pill']);
});

describe('the pages in the menu of a phone', () => {
  const root = document.documentElement;
  /** Does what the browser does: it takes its picture first, then changes the page, and says when it has moved. */
  let turns: Array<{ change: () => Promise<void>; end: () => void; isSkipped?: boolean }> = [];
  const dock = (open: string) =>
    `<nav class="ws-mobile-dock"><i></i>${['home', 'calendar', 'notes'].map((id) => `<button data-place="${id}"${id === open ? ' aria-current="page"' : ''}></button>`).join('')}</nav>`;
  const showAt = (open: string, html = '<section class="page"></section>') => {
    document.body.innerHTML = `<div class="ws-stage"><div class="ws-stage-body" data-at="0,60,1000,600">${html}</div></div>${dock(open)}`;
  };
  const tap = (id: string) => document.querySelector<HTMLElement>(`[data-place="${id}"]`)!.click();

  beforeEach(() => {
    turns = [];
    Object.assign(document, {
      startViewTransition(change: () => Promise<void>) {
        let end = () => {};
        const finished = new Promise<void>((resolve) => { end = resolve; });
        const turn: (typeof turns)[number] = { change, end };
        turns.push(turn);
        return { ready: Promise.resolve(), finished, skipTransition: () => { turn.isSkipped = true; } };
      }
    });
  });
  afterEach(() => {
    for (const { end } of turns) end();
    Reflect.deleteProperty(document, 'startViewTransition');
    delete root.dataset.turns;
  });

  it.each([['calendar', 'notes', 'after'], ['calendar', 'home', 'before']])('slides from %s to %s, as the buttons lie', async (from, to, way) => {
    showAt(from);
    tap(to);
    const change = vi.fn(() => { leavePage(); showAt(to); arriveOnPage(); });
    turnPage(change);
    // The old page is still there for its picture.
    expect([change.mock.calls.length, root.dataset.turns]).toEqual([0, way]);
    await turns[0]!.change();
    expect(change).toHaveBeenCalledOnce();
    // It slides as a whole, so nothing in it moves or fades in by itself.
    expect([names(), stopped]).toEqual([[], ['ws-stage, at its end']]);
    turns[0]!.end();
    await vi.waitFor(() => expect(root.dataset.turns).toBeUndefined());
    leavePage();
    showAt('home');
    arriveOnPage();
    expect(names()).toEqual(['page']);
  });

  it('is there at once from anywhere else, for the open place, and in a browser that cannot do it', () => {
    const change = vi.fn();
    showAt('calendar', '<button id="other"></button>');
    document.querySelector<HTMLElement>('#other')!.click();
    turnPage(change);
    tap('calendar');
    turnPage(change);
    showAt('settings');
    tap('notes');
    turnPage(change);
    showAt('home');
    tap('notes');
    calm = true;
    turnPage(change);
    calm = false;
    Reflect.deleteProperty(document, 'startViewTransition');
    turnPage(change);
    expect([change.mock.calls.length, turns.length, root.dataset.turns]).toEqual([5, 0, undefined]);
  });

  it('lets the light in the menu set out together with the page, also when a slow phone needs long for its pictures', async () => {
    const heard: string[] = [];
    const one = (name: string) => ({
      playState: 'running',
      pause() { this.playState = 'paused'; heard.push(`${name} waits`); },
      play() { this.playState = 'running'; heard.push(`${name} sets out`); }
    });
    const [light, colour] = [one('light'), one('colour')];
    let show = () => {};
    Object.assign(document, {
      startViewTransition(change: () => Promise<void>) {
        turns.push({ change, end: () => {} });
        return { ready: new Promise<void>((resolve) => { show = resolve; }), finished: new Promise(() => {}) };
      }
    });
    showAt('home');
    tap('notes');
    document.querySelector('.ws-mobile-dock')!.getAnimations = () => [light, colour] as unknown as Animation[];
    turnPage(arriveOnPage);
    await turns[0]!.change();
    expect(heard).toEqual(['light waits', 'colour waits']);
    // Somebody has pressed again, and the browser has taken this one back. It must not start anew.
    colour.playState = 'idle';
    show();
    await vi.waitFor(() => expect(heard.slice(2)).toEqual(['light sets out']));
  });

  it('keeps the old page until the new one is loaded, and never lets an empty one slide in', async () => {
    vi.useFakeTimers();
    const change = vi.fn(() => { leavePage(); showAt('notes'); arriveOnPage(); });
    showAt('home');
    tap('notes');
    turnPage(change, () => new Promise((resolve) => { setTimeout(resolve, 100); }));
    void turns[0]!.change();
    await vi.advanceTimersByTimeAsync(90);
    expect(change).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20);
    expect([change.mock.calls.length, turns[0]!.isSkipped, names()]).toEqual([1, undefined, []]);
    turns[0]!.end();
    await vi.advanceTimersByTimeAsync(0);

    // Too slow, or lost: the page changes as from everywhere else, and what is missing comes up when it is there.
    for (const load of [() => new Promise<void>(() => {}), () => Promise.reject(new Error('No network'))]) {
      moved = [];
      showAt('home');
      tap('notes');
      turnPage(() => { leavePage(); showAt('notes', '<div>Loading…</div>'); }, load);
      const turn = turns.at(-1)!;
      void turn.change();
      await vi.advanceTimersByTimeAsync(160);
      expect(turn.isSkipped).toBe(true);
      showAt('notes');
      arriveOnPage();
      expect(names()).toEqual(['page']);
      turn.end();
      await vi.advanceTimersByTimeAsync(0);
      expect(root.dataset.turns).toBeUndefined();
    }
    vi.useRealTimers();
  });

  it('forgets a page that still loads when something else is asked for, also when that is to stay', async () => {
    const lost = vi.fn();
    const slow = () => new Promise<void>((resolve) => { setTimeout(resolve, 20); });
    const others: Array<() => void> = [
      () => { tap('home'); turnPage(() => {}); },
      // Back in the browser.
      () => leavePage()
    ];
    for (const ask of others) {
      showAt('home');
      tap('notes');
      turnPage(lost, slow);
      const turn = turns.at(-1)!;
      const isOver = turn.change();
      ask();
      await isOver;
      expect([lost.mock.calls.length, turn.isSkipped]).toEqual([0, true]);
      turn.end();
      await vi.waitFor(() => expect(root.dataset.turns).toBeUndefined());
    }
  });

  it('goes on to the last one that was pressed, and only that one ends it', async () => {
    showAt('home');
    tap('calendar');
    turnPage(() => { showAt('calendar'); arriveOnPage(); });
    await turns[0]!.change();
    tap('home');
    turnPage(() => { showAt('home'); arriveOnPage(); });
    expect(root.dataset.turns).toBe('before');
    turns[0]!.end();
    await Promise.resolve();
    await Promise.resolve();
    expect(root.dataset.turns).toBe('before');
    turns[1]!.end();
    await vi.waitFor(() => expect(root.dataset.turns).toBeUndefined());
  });
});
