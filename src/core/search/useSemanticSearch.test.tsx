// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { NoteItem } from '../../domain/notes/types';
import { setBgeOptIn } from '../ml/optIn';
import { buildSemanticIndex } from './semanticIndex';
import type { DejaVuCandidate } from './similarity';
import { useSemanticSearch } from './useSemanticMatches';

const vault = vi.hoisted(() => ({ state: { userId: null as string | null, status: 'unencrypted', kid: null } }));
vi.mock('../crypto/e2eeSession', async (original) => ({
  ...(await original<typeof import('../crypto/e2eeSession')>()),
  getE2eeState: () => vault.state
}));
vi.mock('../ml/embeddings', () => ({
  embedLocalText: vi.fn(async () => [1, 0]), searchRuntimeAvailable: vi.fn(async () => true)
}));
vi.mock('./semanticIndex', () => ({ buildSemanticIndex: vi.fn(), loadLocalNotes: vi.fn(async () => []) }));

const build = vi.mocked(buildSemanticIndex);
const notes: NoteItem[] = [];
const row: DejaVuCandidate = { kind: 'reminder', itemId: 'd', title: 'Dentist', vector: [1, 0] };
let root: Root;
let latest: ReturnType<typeof useSemanticSearch>;

function Probe({ query, revision = 0, composing = false }: { query: string; revision?: number; composing?: boolean }) {
  latest = useSemanticSearch(query, reminders, composing ? undefined : notes, true, revision);
  return null;
}
const reminders: [] = [];
const show = (query: string, revision?: number) =>
  act(async () => root.render(<Probe query={query} revision={revision} />));
const wait = (ms = 1000) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vault.state = { userId: null, status: 'unencrypted', kid: null };
  setBgeOptIn(true);
  root = createRoot(document.createElement('div'));
});
afterEach(() => {
  act(() => root.unmount());
  setBgeOptIn(false);
  build.mockReset();
  vi.useRealTimers();
});

it('reads notes before anything is typed and does not start over while typing', async () => {
  build.mockImplementation(async (_n, _r, _w, _s, publish) => { publish([row], 1, true); return true; });
  await show('');
  expect(latest.progress.status).toBe('reading');
  await wait();
  expect(latest.progress).toEqual({ status: 'ready', done: 1, total: 1 });
  for (const text of ['t', 'tee', 'teeth']) await show(text);
  await wait();
  expect(latest.matches.map(m => m.title)).toEqual(['Dentist']);
  expect(build).toHaveBeenCalledOnce();
});

it('waits for a real search on vault accounts, whose results never reach the disk', async () => {
  vault.state = { userId: null, status: 'unlocked', kid: null };
  build.mockResolvedValue(true);
  await show('');
  await wait();
  expect(build).not.toHaveBeenCalled();
  expect(latest.progress.status).toBe('idle');
  await show('teeth');
  await wait();
  expect(build).toHaveBeenCalledOnce();
});

it.each([
  ['an error', async () => { throw new Error('crash'); }],
  ['stopping early', async () => false]
])('reports %s, keeps what was found, and recovers on retry', async (_name, end) => {
  build.mockImplementationOnce(async (_n, _r, _w, _s, publish) => { publish([row], 2, true); return end(); });
  await show('teeth');
  await wait(); // Read the notes,
  await wait(); // then look up the words typed.
  expect(latest.progress).toEqual({ status: 'failed', done: 1, total: 2 });
  expect(latest.matches).toHaveLength(1);
  build.mockResolvedValueOnce(true);
  await show('teeth', 1);
  await wait();
  expect(latest.progress.status).toBe('ready');
});

it.each([
  ['everything was read', 1, true, true, true],
  ['one text could not be read', 2, true, true, false],
  ['the device left some out', 1, false, true, false],
  ['it stopped early', 1, true, false, false]
])('knows whether the model has read it all: %s', async (_name, total, whole, finished, expected) => {
  build.mockImplementation(async (_n, _r, _w, _s, publish) => { publish([row], total, whole); return finished; });
  await show('teeth');
  expect(latest.readAll).toBe(false);
  await wait();
  expect(latest.readAll).toBe(expected);
});

it('finds looser matches in search than in suggestions while writing a reminder', async () => {
  const at = (score: number) => [score, Math.sqrt(1 - score * score)];
  const rows: DejaVuCandidate[] = [
    { kind: 'note', itemId: 'n', title: 'Pension', vector: at(0.6) },
    { kind: 'reminder', itemId: 'r', title: 'Mow lawn', vector: at(0.6) }
  ];
  build.mockImplementation(async (_n, _r, _w, _s, publish) => { publish(rows, 2, true); return true; });
  await show('retirement');
  await wait();
  await wait();
  expect(latest.matches.map(m => m.title)).toEqual(['Pension']);
  await act(async () => root.render(<Probe query="retirement" composing />));
  await wait();
  await wait();
  expect(latest.progress.status).toBe('ready');
  expect(latest.matches).toEqual([]);
});
