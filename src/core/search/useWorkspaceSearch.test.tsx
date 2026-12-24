// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, expect, it, vi } from 'vitest';
import type { Share } from '../contributions/api';
import { embedLocalText, searchRuntimeAvailable } from '../ml/embeddings';
import { setBgeOptIn } from '../ml/optIn';
import { announceWorkspace } from '../storage/scope';
import { buildSemanticIndex } from './semanticIndex';
import { buildServerIndex } from './serverIndex';
import { readOnServer, type ServerSearchState } from './serverSearch';
import { useWorkspaceSearch } from './useWorkspaceSearch';
import { loadWorkspaceSearchData, type WorkspaceSearchData } from './workspaceSearchData';

vi.mock('../ml/embeddings', () => ({
  embedLocalText: vi.fn(), searchRuntimeAvailable: vi.fn(async () => true),
  subscribeBgeState: () => () => {}
}));
vi.mock('./semanticIndex', () => ({ buildSemanticIndex: vi.fn(async () => true), loadLocalNotes: vi.fn() }));
vi.mock('./serverIndex', () => ({ buildServerIndex: vi.fn() }));
vi.mock('./serverSearch', async (original) => ({
  ...(await original<typeof import('./serverSearch')>()), readOnServer: vi.fn(), wakeServer: vi.fn()
}));
const none = { uid: null as string | null, state: 'none' as ServerSearchState, choose: vi.fn(), retry: vi.fn() };
const server = vi.hoisted(() => ({ value: {} }));
vi.mock('./useServerSearch', () => ({ useServerSearch: () => server.value }));
server.value = none;
vi.mock('./workspaceSearchData', async (original) => ({
  ...(await original<typeof import('./workspaceSearchData')>()),
  loadWorkspaceSearchData: vi.fn()
}));

const wait = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });
afterEach(() => { server.value = none; vi.clearAllMocks(); });

it('never reads a partial workspace, which would discard saved work', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setBgeOptIn(true);
  let finish!: (data: WorkspaceSearchData) => void;
  vi.mocked(loadWorkspaceSearchData).mockReturnValue(new Promise(resolve => { finish = resolve; }));
  const root = createRoot(document.createElement('div'));
  function Probe() { useWorkspaceSearch('teeth', 5); return null; }
  try {
    await act(async () => root.render(<Probe />));
    await act(async () => { await vi.waitFor(() => expect(searchRuntimeAvailable).toHaveBeenCalled()); });
    await wait(700); // Comfortably past the delay before reading starts.
    expect(buildSemanticIndex).not.toHaveBeenCalled();
    const notes = [{ id: 'n', title: 'Late', html: '', updatedAt: 1 }] as WorkspaceSearchData['notes'];
    await act(async () => finish({ notes, reminders: [], sharedById: new Map() }));
    await wait(700);
    expect(buildSemanticIndex).toHaveBeenCalledOnce();
    expect(vi.mocked(buildSemanticIndex).mock.calls[0][0]).toBe(notes);
  } finally {
    act(() => root.unmount());
    setBgeOptIn(false);
  }
});

it('swaps an item that only shares a word for the one that fits, once the model has read everything', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setBgeOptIn(true);
  const reminders = [['passport', 'Check passport'], ['dentist', 'Dentist appointment']]
    .map(([id, title]) => ({ id, title, schedule: null })) as WorkspaceSearchData['reminders'];
  vi.mocked(loadWorkspaceSearchData).mockResolvedValue({ notes: [], reminders, sharedById: new Map() });
  vi.mocked(embedLocalText).mockResolvedValue([1, 0]);
  vi.mocked(buildSemanticIndex).mockImplementation(async (_n, _r, _w, _s, publish) => {
    publish(reminders.map(({ id, title }, i) => ({ kind: 'reminder', itemId: id, title, vector: [i, 1 - i] })), 2, true);
    return true;
  });
  const root = createRoot(document.createElement('div'));
  let ids: string[] = [];
  function Probe() { ids = useWorkspaceSearch('check teeth', 5).reminders.map(hit => hit.id); return null; }
  try {
    await act(async () => root.render(<Probe />));
    expect(ids).toEqual(['passport']);
    for (let i = 0; i < 40 && !vi.mocked(embedLocalText).mock.calls.length; i++) await wait(100);
    expect(ids).toEqual(['dentist']);
  } finally {
    act(() => root.unmount());
    setBgeOptIn(false);
  }
});

it('never sends notes from other people to our server, and still finds them by their words', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  server.value = { ...none, uid: 'ann', state: 'on' };
  const share = (id: string, owner: boolean) => ({ id, title: id, owner, name: 'bob', state: 'accepted' }) as Share;
  const notes = [['mine', 'Check passport'], ['shared:1', 'Check tyres'], ['shared:2', 'Check boiler'], ['shared:3', 'Check oven']]
    .map(([id, title]) => ({ id, title, html: '', updatedAt: 1 })) as WorkspaceSearchData['notes'];
  const unknown = { ...share('3', false), owner: undefined } as unknown as Share;
  vi.mocked(loadWorkspaceSearchData).mockResolvedValue({
    notes, reminders: [],
    sharedById: new Map([['shared:1', share('1', true)], ['shared:2', share('2', false)], ['shared:3', unknown]])
  });
  vi.mocked(buildServerIndex).mockImplementation(async (_uid, sent, _r, _s, publish) => {
    publish(sent.map(({ id, title }) => ({ kind: 'note', itemId: id, title, vector: [0, 1] })), sent.length, true);
    return true;
  });
  vi.mocked(readOnServer).mockResolvedValue([Int8Array.of(127, 0)]);
  const root = createRoot(document.createElement('div'));
  let latest!: ReturnType<typeof useWorkspaceSearch>;
  function Probe() { latest = useWorkspaceSearch('check teeth', 5); return null; }
  const ids = () => latest.notes.map(hit => hit.id).sort();
  try {
    await act(async () => root.render(<Probe />));
    expect(ids()).toEqual(['mine', 'shared:1', 'shared:2', 'shared:3']);
    expect(latest.searchMode).toBe('hybrid');
    for (let i = 0; i < 40 && ids().length > 2; i++) await wait(100);
    // Nothing fits. Our server read two of them and says so. It knows nothing about the others.
    expect(ids()).toEqual(['shared:2', 'shared:3']);
    expect(vi.mocked(buildServerIndex).mock.calls[0][1].map(({ id }) => id)).toEqual(['mine', 'shared:1']);
    expect(buildSemanticIndex).not.toHaveBeenCalled();
  } finally {
    act(() => root.unmount());
  }
});

it('finds what another tab or device added, without leaving the page', async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const data = (...titles: string[]) => ({
    notes: [], reminders: titles.map((title) => ({ id: title, title, schedule: null })), sharedById: new Map()
  }) as unknown as WorkspaceSearchData;
  vi.mocked(loadWorkspaceSearchData).mockResolvedValue(data('Buy milk'));
  const root = createRoot(document.createElement('div'));
  let titles: string[] = [];
  function Probe() { titles = useWorkspaceSearch('ferns', 5).reminders.map(hit => hit.title); return null; }
  try {
    await act(async () => root.render(<Probe />));
    expect(titles).toEqual([]);
    vi.mocked(loadWorkspaceSearchData).mockResolvedValue(data('Buy milk', 'Water the ferns'));
    await act(async () => announceWorkspace(null));
    expect(titles).toEqual(['Water the ferns']);
  } finally {
    act(() => root.unmount());
  }
});

it.each([
  ['ask', 'ask', [true], 0], ['failed', 'error', [], 1], ['off', 'off', [], 0], ['none', 'off', [], 0]
] as const)('reads nothing on our server while its state is %s, and offers the right next step', async (state, kind, chosen, retried) => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  server.value = { ...none, uid: 'ann', state };
  const reminders = [{ id: 'd', title: 'Dentist', schedule: null }] as unknown as WorkspaceSearchData['reminders'];
  vi.mocked(loadWorkspaceSearchData).mockResolvedValue({ notes: [], reminders, sharedById: new Map() });
  const root = createRoot(document.createElement('div'));
  let latest!: ReturnType<typeof useWorkspaceSearch>;
  function Probe() { latest = useWorkspaceSearch('dentist', 5); return null; }
  try {
    await act(async () => root.render(<Probe />));
    await wait(700);
    expect(latest.phase.kind).toBe(kind);
    expect(latest.searchMode).toBe('disabled');
    expect(latest.reminders).toHaveLength(1);
    expect(buildServerIndex).not.toHaveBeenCalled();
    expect(readOnServer).not.toHaveBeenCalled();
    if (state === 'ask' || state === 'failed') await act(async () => latest.enableSmartSearch());
    expect(none.choose.mock.calls.flat()).toEqual(chosen);
    expect(none.retry).toHaveBeenCalledTimes(retried);
    await act(async () => { await latest.declineSmartSearch(); });
    expect(none.choose).toHaveBeenLastCalledWith(false);
  } finally {
    act(() => root.unmount());
  }
});
