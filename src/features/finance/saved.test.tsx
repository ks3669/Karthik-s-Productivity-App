// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { EMPTY_FINANCE, type FinanceData } from '../../domain/finance/types';

let answer: (after: FinanceData) => Promise<boolean> = async () => true;
vi.mock('./store', () => ({ changeFinance: (change: (now: FinanceData) => FinanceData) => answer(change(EMPTY_FINANCE)) }));
const { useSave } = await import('./change');
const { useDraft } = await import('./useDraft');

type Said = [words: string, options?: { undo?: () => void }];
const NOT = 'Could not be saved on this device. Nothing was changed.';
const said: Said[] = [];
const say = (...one: Said) => { said.push(one); };
const change = (now: FinanceData): FinanceData => ({ ...now, accounts: [{ id: 'a', name: 'Checking', kind: 'checking' }] });
let save: ReturnType<typeof useSave>;
let draft: ReturnType<typeof useDraft>;
const keep = vi.fn<(words: string) => Promise<boolean>>(async () => true);
function Probe() {
  save = useSave(say);
  draft = useDraft('', keep);
  return null;
}
const root = createRoot(document.createElement('div'));

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  said.length = 0;
  keep.mockClear();
  answer = async () => true;
  await act(async () => root.render(<Probe />));
});
afterEach(() => vi.unstubAllGlobals());

it('says what happened only after it was saved', async () => {
  let finish = (_: boolean) => {};
  answer = () => new Promise((resolve) => { finish = resolve; });
  const done = save(change, 'Imported 1 line');
  await Promise.resolve();
  expect(said).toEqual([]);
  finish(true);
  expect(await done).toBe(true);
  expect(said.map(([words]) => words)).toEqual(['Imported 1 line']);
});

it.each([['says no', async () => false], ['breaks', async () => { throw new Error('disk full'); }]])('says that nothing was changed when the store %s', async (_, how) => {
  answer = how;
  expect(await save(change, 'Imported 1 line')).toBe(false);
  expect(said.map(([words]) => words)).toEqual([NOT]);
  // A window that stays open says it itself.
  expect(await save(change, 'Imported 1 line', true)).toBe(false);
  expect(said).toHaveLength(1);
});

it('says it as well when something cannot be taken back', async () => {
  await save(change, 'Imported 1 line');
  answer = async () => { throw new Error('disk full'); };
  said[0]![1]!.undo!();
  await new Promise((resolve) => { setTimeout(resolve); });
  expect(said.map(([words]) => words)).toEqual(['Imported 1 line', NOT]);
});

it('hands over typed words while the vault still has its key, and only once', async () => {
  await act(async () => draft.change('for the flat'));
  let inTime = 0;
  await act(async () => {
    window.dispatchEvent(new Event('playground:before-vault-lock'));
    // Right after the event the key is gone, so it has to be so by now and not a moment later.
    inTime = keep.mock.calls.length;
  });
  expect(inTime).toBe(1);
  expect(keep).toHaveBeenCalledWith('for the flat');
  await act(async () => root.render(null));
  expect(keep).toHaveBeenCalledTimes(1);
});
