// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setActiveUserScopeId } from '../storage/scope';
import { setDiaryKeeper } from './record';
import { useSearchDiary } from './useSearchDiary';
import { where } from './where';

let lines: unknown[][];
let root: ReturnType<typeof createRoot>;
function Search({ query, tasks, notes }: { query: string; tasks: { id: string }[]; notes: { id: string }[] }) {
  useSearchDiary(query, tasks, notes);
  return null;
}
const ids = (...list: string[]) => list.map((id) => ({ id }));
const show = (query: string, tasks = ids(), notes = ids()) => act(async () => root.render(<Search {...{ query, tasks, notes }} />));
const pass = (seconds: number) => act(async () => { await vi.advanceTimersByTimeAsync(seconds * 1000); });

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  setActiveUserScopeId('ann');
  lines = [];
  setDiaryKeeper({ take: (_uid, { action, details }) => { lines.push([action, details]); }, settle: async () => {} });
  root = createRoot(document.createElement('div'));
});
afterEach(async () => {
  await act(async () => root.unmount());
  setDiaryKeeper(null);
  setActiveUserScopeId(null);
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it('writes one line for a search, with what it found in the end', async () => {
  await show('');
  await show('ch');
  await pass(0.3);
  await show('check teeth', ids('a1'));
  await pass(0.5);
  // The better results come a moment later.
  await show('check teeth', ids('a1', 'dentist2'), ids('n3'));
  await pass(0.7);
  expect(lines).toEqual([['search.run', { words: 2, results: 3, screen: 'home' }]]);
  expect(where.found).toEqual({ tasks: ['a1', 'dentist2'], notes: ['n3'] });
  await pass(60);
  expect(lines).toHaveLength(1);
});

it('is quiet when the search is emptied again, or was only one of two', async () => {
  await show('ch');
  await show('');
  await pass(5);
  expect(lines).toEqual([]);
  expect(where.found).toBeNull();
  // The quick command window has a search of its own. The last one that was used counts.
  await show('ch', ids('a1'));
  const other = where.found = { tasks: ['b2'], notes: [] };
  await show('');
  expect(where.found).toBe(other);
  where.found = null;
});
