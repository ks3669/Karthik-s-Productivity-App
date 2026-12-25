import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { expect, vi } from 'vitest';
import { setActiveUserScopeId } from '../storage/scope';
import { theWord } from '../ui/useSay';
import { setDiaryKeeper, type DiaryLine } from './record';
import { setGuess } from './tasks';
import { setHidden, where } from './where';

// For tests of the diary on a real page: ways to press its real buttons, and the lines that each press wrote.

let lines: DiaryLine[] = [];
let everyLine: DiaryLine[] = [];

/** What a line says about the item itself. `facts.test.ts` looks after that. */
const FACTS = [
  'words', 'tag', 'guess', 'sure', 'late', 'repeat', 'moves', 'age', 'steps', 'steps_done', 'open', 'overdue', 'chars', 'pinned'
];
const isAboutItem = (name: string, { action, details = {} }: DiaryLine) =>
  FACTS.includes(name) || (name === 'category' && action !== 'task.category') ||
  (name === 'due' && !('due_was' in details || 'change' in details));
const inShort = (line: DiaryLine) => {
  const { action, item, details = {} } = line;
  const more = Object.entries(details).filter(([name]) => !item || !isAboutItem(name, line));
  return [action, item, ...more.map(([name, value]) => `${name}=${value}`).sort()].filter(Boolean).join(' ');
};
/** The lines since the last press, in short, without the facts about each item. */
export const written = (): string[] => lines.splice(0).map(inShort);
/** The same, but with everything that is in them. */
export const writtenInFull = (): DiaryLine[] => lines.splice(0);

const FIELDS = 'button, a[href], input, select, textarea, [role=button], [role=textbox]';
const nameOf = (one: Element) => one.getAttribute('aria-label') ?? one.textContent!.trim();
const all = () => [...document.querySelectorAll<HTMLElement>(FIELDS)];
export const names = (): string[] => all().map(nameOf);
/** Finds a button or a field by its name, or by how its name begins. */
export function find(name: string): HTMLElement {
  const found = all().find((one) => nameOf(one) === name) ?? all().find((one) => nameOf(one).startsWith(name));
  if (!found) throw new Error(`There is no "${name}" in: ${names().join(' | ')}`);
  return found;
}

export const pass = (seconds: number) => act(async () => { await vi.advanceTimersByTimeAsync(seconds * 1000); });
/** Runs something, and gives the lines that this wrote. */
export async function writing(run: () => unknown): Promise<string[]> {
  lines = [];
  await act(async () => { await run(); });
  return written();
}
/** Presses these one after the other, a second apart, and gives what the last press wrote. */
export async function press(...buttons: string[]): Promise<string[]> {
  let last: string[] = [];
  for (const name of buttons) {
    await pass(1);
    last = await writing(() => find(name).click());
  }
  return last;
}
export const key = (name: string, which: string, more: KeyboardEventInit = {}) => {
  const at = find(name);
  const { form } = at as HTMLInputElement;
  return writing(() => {
    at.dispatchEvent(new KeyboardEvent('keydown', { key: which, bubbles: true, cancelable: true, ...more }));
    if (form && which === 'Enter') form.requestSubmit();
  });
};
export const type = (name: string, words: string) => {
  const field = find(name);
  return writing(() => {
    if (field.getAttribute('role') === 'textbox') field.textContent = words;
    else Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')!.set!.call(field, words);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
};
/** Presses "Undo" in the line at the bottom, or the other thing that it offers. */
export const answerLast = (which: 'undo' | 'also' = 'undo') => {
  const last = theWord.now()!;
  return writing(which === 'undo' ? last.undo! : last.also!.run);
};

let root: Root;
/** Somebody is signed in and has this before them. Call `prepare` for what is saved already. */
export async function openPage(now: Date, screen: typeof where.screen, content: React.ReactNode, prepare: () => unknown) {
  vi.useFakeTimers({ now });
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('matchMedia', (media: string) =>
    ({ matches: false, media, addEventListener() {}, removeEventListener() {} }));
  Element.prototype.scrollIntoView = () => {};
  localStorage.clear();
  setActiveUserScopeId('ann');
  where.screen = screen;
  // It guesses the same for every task, so that `closePage` can tell whether a line went without.
  setGuess(() => ({ guess: 'home', sure: 50 }));
  await prepare();
  setDiaryKeeper({ take: (_uid, line) => { lines.push(line); everyLine.push(line); }, settle: async () => {} });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(content));
  await pass(1);
  lines = [];
}
/** They go to another page. */
export const leavePage = () => writing(() => root.render(null));
/** `words`: what stood or was typed anywhere on the page. None of it may ever be in a line. */
export async function closePage(words: RegExp) {
  await act(async () => root.unmount());
  document.body.innerHTML = '';
  const saved = JSON.stringify(everyLine);
  const unguessed = everyLine.filter(({ details }) => details?.category && 'open' in details && !details.guess);
  lines = [];
  everyLine = [];
  setDiaryKeeper(null);
  setGuess(() => ({}));
  setActiveUserScopeId(null);
  setHidden(false);
  Object.assign(where, { jumpedAt: 0, focusAt: 0, roundKeptAt: 0, madeNote: '', screen: 'home', found: null });
  vi.unstubAllGlobals();
  vi.useRealTimers();
  expect(saved).not.toMatch(words);
  expect(unguessed).toEqual([]);
}
