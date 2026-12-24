// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { expect, it, vi } from 'vitest';
import { embedLocalText, searchRuntimeAvailable } from '../ml/embeddings';
import { setBgeOptIn } from '../ml/optIn';
import { buildSemanticIndex } from './semanticIndex';
import { useWorkspaceSearch } from './useWorkspaceSearch';
import { loadWorkspaceSearchData, type WorkspaceSearchData } from './workspaceSearchData';

vi.mock('../ml/embeddings', () => ({
  embedLocalText: vi.fn(), searchRuntimeAvailable: vi.fn(async () => true),
  subscribeBgeState: () => () => {}
}));
vi.mock('./semanticIndex', () => ({ buildSemanticIndex: vi.fn(async () => true), loadLocalNotes: vi.fn() }));
vi.mock('./workspaceSearchData', async (original) => ({
  ...(await original<typeof import('./workspaceSearchData')>()),
  loadWorkspaceSearchData: vi.fn()
}));

const wait = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });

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
