// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { embedLocalText, searchRuntimeAvailable } from '../ml/embeddings';
import { setBgeOptIn } from '../ml/optIn';
import { setActiveUserScopeId } from '../storage/scope';
import { buildSemanticIndex, candidates } from './semanticIndex';
import { buildDejaVuKey, listDejaVuVectors, pruneDejaVuVectors, upsertDejaVuVector } from './dejaVuStore';
import { createWorkspaceSearch } from './searchEngine';
import { findDejaVuMatches, hashEmbeddingText } from './similarity';

vi.mock('../ml/embeddings', () => ({
  embedLocalText: vi.fn(async () => [1, 0]), searchRuntimeAvailable: vi.fn(async () => true)
}));
vi.mock('./dejaVuStore', async importOriginal => ({
  ...await importOriginal<typeof import('./dejaVuStore')>(),
  listDejaVuVectors: vi.fn(async () => []), upsertDejaVuVector: vi.fn(), pruneDejaVuVectors: vi.fn()
}));

const notes = Array.from({ length: 12 }, (_, i) => ({
  id: String(i), title: 'Entry ' + i, html: '<p>Travel plans</p>', updatedAt: 1
}));
const run = (publish = vi.fn(), signal = new AbortController().signal) =>
  buildSemanticIndex(notes, [], true, signal, publish);

beforeEach(() => {
  vi.useFakeTimers();
  setBgeOptIn(true);
});
afterEach(() => {
  setBgeOptIn(false);
  setActiveUserScopeId(null);
  vi.clearAllMocks();
  vi.useRealTimers();
});

it('continues beyond eight, reuses unchanged vectors and prunes missing records', async () => {
  const cached = {
    scopeId: 'guest', kind: 'note' as const, itemId: '0', updatedAt: 1,
    key: buildDejaVuKey('guest', 'note', '0'), vector: Float32Array.of(1, 0),
    textHash: hashEmbeddingText('Entry 0. Travel plans')
  };
  vi.mocked(listDejaVuVectors).mockResolvedValueOnce([cached, { ...cached, key: 'removed' }]);
  const publish = vi.fn();
  const task = run(publish);
  await vi.runAllTimersAsync();
  expect(await task).toBe(true);
  // Reports saved work first, and the full amount from the start.
  expect(publish.mock.calls[0][0]).toHaveLength(1);
  expect(publish.mock.calls.every(([, total, whole]) => total === 12 && whole)).toBe(true);
  expect(pruneDejaVuVectors).toHaveBeenCalledOnce();
  expect(embedLocalText).toHaveBeenCalledTimes(11);
  expect(publish.mock.calls.at(-1)?.[0]).toHaveLength(12);
  expect(JSON.stringify(vi.mocked(upsertDejaVuVector).mock.calls)).not.toContain('Travel plans');
});

it('says so when a small device leaves something out', async () => {
  const device = vi.spyOn(navigator, 'hardwareConcurrency', 'get').mockReturnValue(2);
  const many = Array.from({ length: 1025 }, (_, i) => ({ ...notes[0], id: String(i) }));
  const controller = new AbortController();
  const publish = vi.fn(() => controller.abort());
  try {
    const task = buildSemanticIndex(many, [], true, controller.signal, publish);
    await vi.runAllTimersAsync();
    await task;
  } finally { device.mockRestore(); }
  expect(publish).toHaveBeenCalledExactlyOnceWith([], 1024, false);
});

it('covers the end of long and untitled notes, ranking each note only once', () => {
  const passages = [...candidates([{ id: 'a', title: '', html: 'word '.repeat(200) + 'Passport' }], [])];
  expect(passages.at(-1)?.text).toContain('Passport');
  const hits = findDejaVuMatches([1, 0], passages.map((entry, i) => ({
    ...entry, vector: [1, passages.length - 1 - i]
  })));
  expect(hits).toHaveLength(1);
  expect(hits[0].score).toBe(1);
});

it('skips unavailable runtime, opt-out and locked accounts', async () => {
  vi.mocked(searchRuntimeAvailable).mockResolvedValueOnce(false);
  expect(await run()).toBe(false);
  setBgeOptIn(false);
  await run();
  setBgeOptIn(true);
  setActiveUserScopeId('locked');
  localStorage.setItem('playground:vault:locked', '1');
  try { await run(); } finally { localStorage.removeItem('playground:vault:locked'); }
  expect(listDejaVuVectors).not.toHaveBeenCalled();
  expect(embedLocalText).not.toHaveBeenCalled();
});

it.each(['switch', 'abort', 'disable'])('discards a late embedding after %s', async action => {
  const controller = new AbortController();
  vi.mocked(embedLocalText).mockImplementationOnce(async () => {
    if (action === 'switch') setActiveUserScopeId('other');
    if (action === 'abort') controller.abort();
    if (action === 'disable') setBgeOptIn(false);
    return [1, 0];
  });
  const publish = vi.fn();
  const task = run(publish, controller.signal);
  await vi.runAllTimersAsync();
  expect(await task).toBe(false);
  expect(upsertDejaVuVector).not.toHaveBeenCalled();
  expect(publish.mock.calls.every(([rows]) => rows.length === 0)).toBe(true);
});

it('keeps keyword results first, validates live IDs, deduplicates and respects the cap', () => {
  const search = createWorkspaceSearch(notes, []);
  const exact = search('Travel', 1);
  const hits = search.enrich(exact, ['deleted', exact.notes[0].id, '8', '9'].map(itemId => ({
    kind: 'note', itemId, title: 'stale', score: 0.9
  })), 2);
  expect(hits.notes).toHaveLength(2);
  expect(hits.notes[0]).toEqual(exact.notes[0]);
  expect(hits.notes[1]).toMatchObject({ related: true, title: 'Entry 8' });
  expect(exact.notes).toHaveLength(1);
});

it('keeps a related result visible when fuzzy hits fill the group', () => {
  const search = createWorkspaceSearch(notes, []);
  const exact = search('Travel', 5);
  const hits = search.enrich(exact, ['10', '11'].map(itemId => ({
    kind: 'note', itemId, title: 'Entry', score: 0.8
  })), 5);
  expect(hits.notes.slice(0, 5)).toEqual(exact.notes);
  expect(hits.notes).toHaveLength(6);
  expect(hits.notes[5].related).toBe(true);
});
