import { useSyncExternalStore } from 'react';
import { onAccountLeft } from '../storage/scope';
import { ignoreSecond, pressed } from './pressed';

/**
 * What lies open on top of a page: the list of today, one day, one reminder, one note, or the page to start
 * with. Each lies on the one it was opened from, like leaves of paper, and goes back to it. The page below
 * stays as it is, so nobody has to find their place again.
 *
 * Every leaf is one step in the history of the browser. So the back button of a phone closes the one on top,
 * and somebody who goes from a leaf to a page finds the leaf again on the way back. Nothing is saved.
 */
export type LeafKind = 'today' | 'day' | 'reminder' | 'note' | 'start';

export interface Leaf {
  key: string;
  kind: LeafKind;
  /** Which day, reminder or note. Empty for those there is only one of. */
  id: string;
}

const KINDS: readonly LeafKind[] = ['today', 'day', 'reminder', 'note', 'start'];
const NONE: readonly Leaf[] = [];
/** The browser answers a step back a moment later. When it never does, nothing waits for it. */
const STEP_MS = 400;

let stack = NONE;
/** Those that were just closed. They are still drawn while they shrink. */
let leaving = NONE;
let drawn = NONE;
/** What a leaf was opened from. */
const origins = new Map<string, HTMLElement>();
/** How each leaf is called, and the page below them (`page`). The one above says so on its way back. */
let names: Readonly<Record<string, string>> = {};
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const listen = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

export const leafKey = (kind: LeafKind, id = '') => `${kind}:${id}`;
const leaf = (kind: LeafKind, id = ''): Leaf => ({ key: leafKey(kind, id), kind, id });

function show(next: readonly Leaf[], isSoft = true) {
  const stays = new Set(next.map(({ key }) => key));
  const closed = isSoft ? stack.filter(({ key }) => !stays.has(key)) : NONE;
  // Whoever goes back several steps presses the same spot again and again, and that is meant. Not so where the
  // page itself, or what the page to start with was opened from, comes up under the finger.
  if (isSoft && (next.length > stack.length || closed.some(({ kind }) => kind === 'start' || !next.length))) ignoreSecond();
  leaving = [...leaving.filter(({ key }) => isSoft && !stays.has(key)), ...closed];
  stack = next;
  drawn = leaving.length ? [...stack, ...leaving] : stack;
  tell();
}

/* ---------- The history of the browser ---------- */

type Step = { leaves?: Array<[LeafKind, string]> } | null;
const written = (leaves: readonly Leaf[]) => ({ leaves: leaves.map(({ kind, id }) => [kind, id]) });
const read = (state: unknown): Leaf[] => {
  const steps = (state as Step)?.leaves;
  return Array.isArray(steps) ? steps.filter(([kind]) => KINDS.includes(kind)).map(([kind, id]) => leaf(kind, String(id))) : [];
};
const depthHere = () => read(window.history.state).length;

/** Steps back that we asked for ourselves and that the browser has not made yet, and what waits for them. */
let underway = 0;
let waiting: Array<() => void> = [];
const arrived = () => {
  underway = 0;
  const next = waiting;
  waiting = [];
  next.forEach((run) => run());
};
/** Runs once the browser has made the steps back that were asked for, or at once. Whoever adds a step waits with this. */
export const afterSteps = (run: () => void): void => {
  if (underway) waiting.push(run);
  else run();
};

function goBack(steps: number) {
  underway += 1;
  const mine = underway;
  window.history.go(-steps);
  window.setTimeout(() => underway === mine && arrived(), STEP_MS);
}

/** Follows the back button of the browser. Returns how to stop. */
export function followHistory(): () => void {
  // After a reload the page begins without leaves.
  if (depthHere()) window.history.replaceState(null, '');
  const onStep = (event: PopStateEvent) => {
    if (underway) return arrived();
    show(read(event.state));
  };
  window.addEventListener('popstate', onStep);
  return () => window.removeEventListener('popstate', onStep);
}

/* ---------- Opening and closing ---------- */

/** Opens one on top. One that lies open below already is what somebody goes back to, so no two are the same. */
export function openLeaf(kind: LeafKind, id = '', from: HTMLElement | null = pressed()): void {
  const next = leaf(kind, id);
  const at = stack.findIndex(({ key }) => key === next.key);
  if (at >= 0) return closeTo(at + 1);
  if (from) origins.set(next.key, from);
  else origins.delete(next.key);
  show([...stack, next]);
  const state = written(stack);
  afterSteps(() => window.history.pushState(state, ''));
}

function closeTo(depth: number) {
  const steps = stack.length - depth;
  if (depth < 0 || steps <= 0) return;
  show(stack.slice(0, depth));
  afterSteps(() => {
    // Only over steps that are ours. Anything else would leave the page.
    if (depthHere() === depth + steps) goBack(steps);
    else window.history.replaceState(written(stack), '');
  });
}

/** Closes the one on top. */
export const closeLeaf = () => closeTo(stack.length - 1);
/** Closes all of them. The page below is where somebody wants to be. */
export const closeLeaves = () => closeTo(0);

/** Another page takes the place of the one below. The leaves stay in the history, for the way back. */
export function leaveLeaves(): void {
  if (stack.length || leaving.length) show(NONE, false);
}
/** The page below them has changed. Those that were still shrinking had their place on the one before. */
export function forgetClosed(): void {
  if (!leaving.length) return;
  leaving = NONE;
  drawn = stack;
  tell();
}
/** The way back to a page brings back what lay on it, one step after the other. */
export function layAgain(leaves: readonly Leaf[]): void {
  afterSteps(() => leaves.forEach((_, at) => window.history.pushState(written(leaves.slice(0, at + 1)), '')));
  show(leaves, false);
}
/** One that has shrunk away is not drawn any more. */
export function leafIsGone(key: string): void {
  leaving = leaving.filter((one) => one.key !== key);
  drawn = leaving.length ? [...stack, ...leaving] : stack;
  tell();
}

// What one account had open is nothing for the next.
onAccountLeft(() => {
  names = {};
  origins.clear();
  leaveLeaves();
});

/* ---------- Reading ---------- */

export const openLeaves = () => stack;
export const useLeaves = () => useSyncExternalStore(listen, openLeaves);
/** All that are on the screen, also those that shrink away. */
export const useDrawnLeaves = () => useSyncExternalStore(listen, () => drawn);
export const isOpenLeaf = (key: string) => stack.some((one) => one.key === key);

/** What it came from, if that can still be seen. After the way back through the history that is a new part of the page. */
export function originOf({ key }: Leaf): HTMLElement | null {
  const from = origins.get(key);
  if (from?.isConnected) return from;
  return [...document.querySelectorAll<HTMLElement>('[data-opens]')].find((part) => part.dataset.opens === key) ?? null;
}

/** Says how a leaf is called, or the page (`page`), for the way back to it. With null it has no name of its own any more. */
export function nameLeaf(key: string, name: string | null): void {
  if ((names[key] ?? null) === name) return;
  const { [key]: _, ...others } = names;
  names = name === null ? others : { ...others, [key]: name };
  tell();
}
export const useLeafNames = () => useSyncExternalStore(listen, () => names);
