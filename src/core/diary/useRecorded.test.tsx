// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../storage/scope';
import { record, setDiaryKeeper } from './record';
import { pressedIn, useRecorded, withRecorders } from './useRecorded';

afterEach(() => { vi.unstubAllGlobals(); });

it('gives the function the same, and its answer back', () => {
  const written: unknown[] = [];
  const add = vi.fn((title: string, count: number) => `${title}${count}`);
  const api = { add, untouched: 1 };
  const recorded = withRecorders(() => api, {
    add: (title, count) => {
      written.push(['before', title, count, add.mock.calls.length]);
      return (id) => { written.push(['after', id]); };
    }
  });
  expect(recorded.add!('t', 3)).toBe('t3');
  expect(add).toHaveBeenCalledExactlyOnceWith('t', 3);
  expect(written).toEqual([['before', 't', 3, 0], ['after', 't3']]);
  expect(Object.keys(recorded)).toEqual(['add']);
});

it('runs the function whatever the diary does, and hides no error of the function itself', () => {
  const api = { add: vi.fn((ok: boolean) => { if (!ok) throw new Error('No room'); return 1; }) };
  const broken = withRecorders(() => api, { add: () => { throw new Error('diary'); } });
  expect(broken.add!(true)).toBe(1);
  const brokenLater = withRecorders(() => api, { add: () => () => { throw new Error('diary'); } });
  expect(brokenLater.add!(true)).toBe(1);
  const after = vi.fn();
  expect(() => withRecorders(() => api, { add: () => after }).add!(false)).toThrow('No room');
  expect(after).not.toHaveBeenCalled();
  expect(api.add).toHaveBeenCalledTimes(3);
});

it('says in which part of the screen the same function was pressed', () => {
  const lines: unknown[] = [];
  setActiveUserScopeId('ann');
  setDiaryKeeper({ take: (_uid, { action, details }) => { lines.push([action, details]); }, settle: async () => {} });
  const list = { count: 3, tick: (id: string) => { record('task.done', id, { from: 'list' }); return id; }, open: undefined };
  const card = pressedIn('card', list);
  expect([card.tick('t1'), card.count, card.open]).toEqual(['t1', 3, undefined]);
  list.tick('t2');
  expect(lines).toEqual([['task.done', { from: 'card' }], ['task.done', { from: 'list' }]]);
  setDiaryKeeper(null);
  setActiveUserScopeId(null);
});

it('keeps the functions the same from one drawing to the next, and always uses the latest', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  interface Counter { count: number; more: () => void }
  const seen: number[] = [];
  let page!: Counter;
  function Page() {
    const [count, setCount] = useState(0);
    page = useRecorded<Counter, Counter>({ count, more: () => setCount(count + 1) }, (latest, afterChange) => ({
      more: () => {
        seen.push(latest().count);
        afterChange(() => seen.push(latest().count));
      }
    }));
    return null;
  }
  const root = createRoot(document.createElement('div'));
  await act(async () => root.render(<Page />));
  const { more } = page;
  act(() => more());
  act(() => more());
  expect(page.count).toBe(2);
  expect(page.more).toBe(more);
  // Before and after each press. What waits for the change runs once.
  expect(seen).toEqual([0, 1, 1, 2]);
  await act(async () => root.unmount());
});
