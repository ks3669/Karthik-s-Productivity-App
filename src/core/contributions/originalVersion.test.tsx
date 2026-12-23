// @vitest-environment jsdom
import { act, useContext } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Share } from './api';
import { Contributions } from './Contributions';
import { SharedNote } from './SharedNote';
import { readSharedNoteCache, reconcileSharedNoteCache, refreshSharedNotesForSearch, upsertSharedNoteBodyCache } from './sharedSearchCache';
import { SharedWorkspace } from './workspace';
import { setActiveUserScopeId } from '../storage/scope';

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { username: 'alice' } }) }));
vi.mock('../auth/supabaseAuthAdapter', () => ({ getValidSupabaseAccessToken: async () => 'test-only' }));
vi.mock('../storage/cloudSyncAdapter', async (load) => ({
  ...await load<typeof import('../storage/cloudSyncAdapter')>(),
  getCloudSyncConfig: () => ({ supabaseUrl: 'https://example.invalid', supabaseAnonKey: 'test' })
}));

const share: Share = {
  id: 'one', title: 'Plan', owner: true, name: 'Sam', state: 'accepted', access: 'write', unread: false
};
const fetcher = vi.fn();
const reply = (data: unknown, status = 200) =>
  fetcher.mockImplementation(async () => new Response(JSON.stringify(data), { status }));
const host = document.createElement('div');
let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetcher.mockReset());
  localStorage.clear();
  root = createRoot(host);
  reply({ revision: 1, partial: false, state: 'accepted', access: 'write', peer: 'sam', avatar: null, lines: [] });
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.unstubAllGlobals();
  setActiveUserScopeId(null);
});
const button = () => [...host.querySelectorAll('button')].find(b => b.textContent === 'See original version');

it('tells the owner which version this is and opens the original', async () => {
  setActiveUserScopeId('alice');
  const open = vi.fn();
  await act(async () => root.render(<SharedNote uid="alice" share={share} original={{ deleted: false, open }} />));
  expect(host.textContent).toContain('This is the shared version, not your private original.');
  await act(async () => button()!.click());
  expect(open).toHaveBeenCalledOnce();
});

it('explains a deleted original instead of offering it', async () => {
  setActiveUserScopeId('alice');
  await act(async () => root.render(<SharedNote uid="alice" share={share} original={{ deleted: true, open: vi.fn() }} />));
  expect(host.textContent).toContain('Recycle Bin');
  expect(button()).toBeUndefined();
});

it.each(['read', 'write'] as const)('never mentions an original to a guest with %s access', async (access) => {
  setActiveUserScopeId('bob');
  await act(async () => root.render(<SharedNote uid="bob" share={{ ...share, owner: false, access }}
    original={{ deleted: false, open: vi.fn() }} />));
  expect(host.textContent).not.toMatch(/original/i);
  expect(button()).toBeUndefined();
});

it('closes the shared page, respects unsaved edits and forgets the request on account change', async () => {
  setActiveUserScopeId('alice');
  let workspace!: NonNullable<React.ContextType<typeof SharedWorkspace>>;
  function Probe() { workspace = useContext(SharedWorkspace)!; return null; }
  const render = (uid: string) => act(async () => root.render(<Contributions uid={uid} inNotes goNotes={vi.fn()}><Probe /></Contributions>));
  await render('alice');
  await act(async () => workspace.openNote(share));
  const veto = (event: Event) => event.preventDefault();
  window.addEventListener('playground:leave-shared-note', veto);
  await act(async () => workspace.openOriginal!('mine'));
  window.removeEventListener('playground:leave-shared-note', veto);
  expect(workspace.page).toBe(share);
  expect(workspace.original).toBeUndefined();
  await act(async () => workspace.openOriginal!('mine'));
  expect(workspace.page).toBeUndefined();
  expect(workspace.original).toMatchObject({ id: 'mine' });
  setActiveUserScopeId('bob');
  await render('bob');
  expect(workspace.original).toBeUndefined();
});

it('drops a note that is no longer shared when searching, with few requests', async () => {
  vi.useFakeTimers({ toFake: ['Date'] });
  setActiveUserScopeId('carol');
  await upsertSharedNoteBodyCache('carol', { ...share, owner: false }, 'Private to Sam now');
  reply({}, 503);
  await refreshSharedNotesForSearch();
  await refreshSharedNotesForSearch();
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(await readSharedNoteCache()).toHaveLength(1);
  vi.setSystemTime(Date.now() + 61_000);
  reply({ items: [] });
  await refreshSharedNotesForSearch();
  expect(await readSharedNoteCache()).toEqual([]);
  vi.setSystemTime(Date.now() + 9 * 60_000);
  await refreshSharedNotesForSearch();
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(JSON.parse(fetcher.mock.calls[1][1].body).action).toBe('inbox');
});

it('ignores a refresh that finishes after switching accounts, and sends nothing for guests', async () => {
  setActiveUserScopeId(null);
  await refreshSharedNotesForSearch();
  expect(fetcher).not.toHaveBeenCalled();
  setActiveUserScopeId('dave');
  fetcher.mockImplementation(async () => {
    setActiveUserScopeId('erin');
    return new Response(JSON.stringify({ items: [share] }));
  });
  await refreshSharedNotesForSearch();
  expect(await readSharedNoteCache()).toEqual([]);
});

it('does not treat the two kinds of list as a change', async () => {
  setActiveUserScopeId('frank');
  await reconcileSharedNoteCache('frank', [{ ...share, unread: true }]);
  const changed = vi.fn();
  window.addEventListener('playground:shared-notes-updated', changed);
  await reconcileSharedNoteCache('frank', [{ ...share, peer: 'sam' } as Share]);
  window.removeEventListener('playground:shared-notes-updated', changed);
  expect(changed).not.toHaveBeenCalled();
});
