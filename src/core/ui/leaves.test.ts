// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../storage/scope';
import {
  afterSteps, closeLeaf, closeLeaves, followHistory, forgetClosed, isOpenLeaf, layAgain, leafIsGone, leaveLeaves, openLeaf, openLeaves, originOf,
  useDrawnLeaves
} from './leaves';

const keys = () => openLeaves().map(({ key }) => key);
const written = () => (window.history.state?.leaves ?? []).map(([kind, id]: [string, string]) => `${kind}:${id}`);
/** The browser answers a step a moment later. */
const steps = () => vi.advanceTimersByTimeAsync(450);
const back = async () => {
  window.history.back();
  await steps();
};
let stop: () => void;

beforeEach(async () => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  window.history.pushState(null, '', '/#calendar');
  stop = followHistory();
});
afterEach(async () => {
  await steps();
  leaveLeaves();
  stop();
  setActiveUserScopeId(null);
  document.body.innerHTML = '';
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('what lies open on a page', () => {
  it('lies one on the other, each a step in the history, and closes from the top', async () => {
    openLeaf('day', '2026-12-31');
    openLeaf('reminder', 'print');
    openLeaf('note', 'lesson');
    expect([keys(), written()]).toEqual([['day:2026-12-31', 'reminder:print', 'note:lesson'], ['day:2026-12-31', 'reminder:print', 'note:lesson']]);
    closeLeaf();
    await steps();
    expect([keys(), written()]).toEqual([['day:2026-12-31', 'reminder:print'], ['day:2026-12-31', 'reminder:print']]);
    closeLeaves();
    await steps();
    expect([keys(), written(), window.location.hash]).toEqual([[], [], '#calendar']);
  });

  it('follows the back and forward buttons of the browser', async () => {
    openLeaf('today');
    openLeaf('reminder', 'milk');
    await back();
    expect(keys()).toEqual(['today:']);
    window.history.forward();
    await steps();
    expect(keys()).toEqual(['today:', 'reminder:milk']);
    await back();
    await back();
    expect([keys(), window.location.hash]).toEqual([[], '#calendar']);
  });

  it('never has the same one twice: from the note back to the reminder it came from is a way back', async () => {
    openLeaf('reminder', 'print');
    openLeaf('note', 'lesson');
    openLeaf('reminder', 'print');
    await steps();
    expect([keys(), written()]).toEqual([['reminder:print'], ['reminder:print']]);
  });

  it('goes back only over its own steps, so closing never leaves the page', async () => {
    openLeaf('today');
    // Somebody else has written into this step meanwhile.
    window.history.replaceState(null, '');
    const go = vi.spyOn(window.history, 'go');
    closeLeaf();
    await steps();
    expect([keys(), go.mock.calls, window.location.hash]).toEqual([[], [], '#calendar']);
  });

  it('lets a step to another page wait until the browser is back', async () => {
    openLeaf('today');
    closeLeaves();
    const go = vi.fn();
    afterSteps(go);
    expect(go).not.toHaveBeenCalled();
    await steps();
    expect(go).toHaveBeenCalledOnce();
    afterSteps(go);
    expect(go).toHaveBeenCalledTimes(2);
  });

  it('comes back with the page it lay on, each with its own step again', async () => {
    openLeaf('day', '2026-12-31');
    openLeaf('reminder', 'print');
    const before = openLeaves();
    leaveLeaves();
    window.history.pushState(null, '', '/#notes');
    expect(keys()).toEqual([]);
    layAgain(before);
    expect([keys(), written()]).toEqual([['day:2026-12-31', 'reminder:print'], ['day:2026-12-31', 'reminder:print']]);
    await back();
    expect(keys()).toEqual(['day:2026-12-31']);
  });

  it('takes one that still shrinks away along with the page it lay on', async () => {
    let drawn: string[] = [];
    const root = createRoot(document.createElement('div'));
    const Shows = () => {
      drawn = useDrawnLeaves().map(({ key }) => key);
      return null;
    };
    await act(async () => root.render(createElement(Shows)));
    act(() => openLeaf('today'));
    act(() => closeLeaf());
    expect(drawn).toEqual(['today:']);
    act(() => forgetClosed());
    expect(drawn).toEqual([]);
    act(() => openLeaf('today'));
    act(() => forgetClosed());
    expect(drawn).toEqual(['today:']);
    act(() => root.unmount());
  });

  it('begins without any after a reload, and reads nothing odd from the history', async () => {
    stop();
    window.history.replaceState({ leaves: [['today', '']] }, '');
    stop = followHistory();
    expect([keys(), written()]).toEqual([[], []]);
    window.history.replaceState({ leaves: [['today', ''], ['secret', 'x'], ['reminder', 7]] }, '');
    window.history.pushState(null, '');
    await back();
    expect(keys()).toEqual(['today:', 'reminder:7']);
    window.history.replaceState({ leaves: 'nonsense' }, '');
    window.history.pushState(null, '');
    await back();
    expect(keys()).toEqual([]);
  });

  it('is gone with the account it belongs to', () => {
    openLeaf('note', 'secret');
    setActiveUserScopeId('somebody-else');
    expect([keys(), isOpenLeaf('note:secret')]).toEqual([[], false]);
  });
});

describe('where one came from', () => {
  it('is what was pressed, or the part of the page that opens the same when that is gone', () => {
    document.body.innerHTML = '<button id="a">A</button><button id="b" data-opens="reminder:print">B</button>';
    const pressed = document.getElementById('a')!;
    openLeaf('reminder', 'print', pressed);
    const [leaf] = openLeaves();
    expect(originOf(leaf)?.id).toBe('a');
    pressed.remove();
    expect(originOf(leaf)?.id).toBe('b');
    document.body.innerHTML = '';
    expect(originOf(leaf)).toBeNull();
    leafIsGone('reminder:print');
  });
});
