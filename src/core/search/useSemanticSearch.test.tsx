// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { NoteItem } from '../../domain/notes/types';
import { setBgeOptIn } from '../ml/optIn';
import { embedLocalText } from '../ml/embeddings';
import { buildSemanticIndex } from './semanticIndex';
import { buildServerIndex } from './serverIndex';
import { readOnServer, wakeServer } from './serverSearch';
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
vi.mock('./serverIndex', () => ({ buildServerIndex: vi.fn() }));
vi.mock('./serverSearch', async (original) => ({
  ...(await original<typeof import('./serverSearch')>()), readOnServer: vi.fn(), wakeServer: vi.fn()
}));

const build = vi.mocked(buildSemanticIndex);
const notes: NoteItem[] = [];
const row: DejaVuCandidate = { kind: 'reminder', itemId: 'd', title: 'Dentist', vector: [1, 0] };
let root: Root;
let latest: ReturnType<typeof useSemanticSearch>;

function Probe({ query, revision = 0, composing = false, server = null }: {
  query: string; revision?: number; composing?: boolean; server?: string | null;
}) {
  latest = useSemanticSearch(query, reminders, composing ? undefined : notes, true, revision, server);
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
  vi.clearAllMocks();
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

it('leaves the reading to our server when the account allows it, without the model on this device', async () => {
  setBgeOptIn(false);
  const at = (score: number) => [score, Math.sqrt(1 - score * score)];
  vi.mocked(buildServerIndex).mockImplementation(async (_uid, _n, _r, _s, publish) => {
    publish([{ ...row, vector: at(0.71) }, { ...row, itemId: 'm', title: 'Mow lawn', vector: at(0.7) }], 2, true);
    return true;
  });
  vi.mocked(readOnServer).mockResolvedValue([Int8Array.of(127, 0)]);
  const type = (query: string) => act(async () => root.render(<Probe query={query} server="ann" />));
  await type('');
  await wait();
  expect(vi.mocked(buildServerIndex).mock.calls[0].slice(0, 3)).toEqual(['ann', notes, reminders]);
  expect(latest.progress.status).toBe('ready');
  expect(wakeServer).not.toHaveBeenCalled();
  // The first letter wakes the server, so that it is ready when the word is complete.
  for (const text of ['c', 'check t', 'check teeth']) await type(text);
  expect(wakeServer).toHaveBeenCalledOnce();
  expect(latest.answered).toBe(false);
  await wait();
  expect(vi.mocked(readOnServer).mock.calls.map(([uid, texts]) => [uid, texts])).toEqual([['ann', ['check teeth']]]);
  expect(latest.answered).toBe(true);
  expect(latest.matches.map((match) => match.title)).toEqual(['Dentist']);
  expect(build).not.toHaveBeenCalled();
  expect(embedLocalText).not.toHaveBeenCalled();
});

it('says that it is still looking, but only when our server takes long to answer', async () => {
  vi.mocked(buildServerIndex).mockImplementation(async (_uid, _n, _r, _s, publish) => { publish([row], 1, true); return true; });
  const answers: ((codes: Int8Array[]) => void)[] = [];
  vi.mocked(readOnServer).mockImplementation(() => new Promise((resolve) => { answers.push(resolve); }));
  const type = (query: string) => act(async () => root.render(<Probe query={query} server="ann" />));
  await type('');
  await wait();
  await type('teeth');
  await wait(900);
  expect(latest.progress.status).toBe('ready');
  await type('teeth and'); // Someone who goes on typing is not waiting yet.
  await wait(900);
  expect(latest.progress.status).toBe('ready');
  await wait(200);
  expect(latest.progress.status).toBe('looking');
  await act(async () => answers.at(-1)!([Int8Array.of(127, 0)]));
  expect(latest.progress.status).toBe('ready');
  expect(latest.matches).toHaveLength(1);
});

it('says so when our server could not read the search, and recovers on retry', async () => {
  vi.mocked(buildServerIndex).mockImplementation(async (_uid, _n, _r, _s, publish) => { publish([row], 1, true); return true; });
  vi.mocked(readOnServer).mockRejectedValueOnce(new Error('offline')).mockResolvedValue([Int8Array.of(127, 0)]);
  const type = (query: string, revision = 0) =>
    act(async () => root.render(<Probe query={query} revision={revision} server="ann" />));
  await type('teeth');
  await wait();
  await wait();
  expect(latest.progress.status).toBe('failed');
  expect(latest.matches).toEqual([]);
  await type('teeth', 1);
  await wait();
  await wait();
  expect(latest.progress.status).toBe('ready');
  expect(latest.matches).toHaveLength(1);
});
