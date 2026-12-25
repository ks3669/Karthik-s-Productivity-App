// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteItem, TrashedNoteItem } from '../../domain/notes/types';
import { STORAGE_KEYS } from './keys';
import { localStore } from './localStore';
import { setActiveUserScopeId } from './scope';
import { filterActiveByTombstones } from './syncMerge';
import {
  executeConfirmedPermanentDelete,
  executeConfirmedRestore
} from './trashSync';

const USER_ID = '77777777-8888-9999-0000-111111111111';

describe('Recycle Bin DB-confirmed delete & conflict detection (trashSync)', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    window.localStorage.clear();
    setActiveUserScopeId(null);
  });

  function setupSignedInSession() {
    vi.stubEnv('VITE_SUPABASE_URL', 'https://proj.supabase.co');
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'anon_key_123');
    window.localStorage.setItem(
      'karthik_playground_supabase_session_v1',
      JSON.stringify({
        access_token: 'tok_trash',
        refresh_token: 'ref_trash',
        expires_at: Math.floor(Date.now() / 1000) + 3600,
        user: { id: USER_ID, email: 'k@example.com' }
      })
    );
    setActiveUserScopeId(USER_ID);
  }

  it('warns on Delete permanently when another device just Put It Back, and supports forceDelete', async () => {
    setupSignedInSession();

    const trashedAt = 1000;
    const restoredAt = 2000;
    const localTrash: TrashedNoteItem[] = [
      { id: 'n1', title: 'Project Roadmap', html: '<p>Plan</p>', updatedAt: 500, deletedAt: trashedAt }
    ];
    window.localStorage.setItem(`u_${USER_ID}::${STORAGE_KEYS.NOTES_TRASH}`, JSON.stringify(localTrash));
    window.localStorage.setItem(`u_${USER_ID}::${STORAGE_KEYS.NOTES}`, JSON.stringify([]));

    let pushedRows: Array<{ key: string; value: unknown }> = [];
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes(`/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(USER_ID)}`)) {
        // Remote shows Mac already Put It Back (moved to NOTES and removed from NOTES_TRASH).
        return new Response(
          JSON.stringify([
            {
              key: STORAGE_KEYS.NOTES_TRASH,
              value: [],
              updated_at: '2026-12-15T09:00:02.000Z'
            },
            {
              key: STORAGE_KEYS.NOTES,
              value: [
                {
                  id: 'n1',
                  title: 'Project Roadmap',
                  html: '<p>Plan</p>',
                  updatedAt: restoredAt
                }
              ],
              updated_at: '2026-12-15T09:00:02.000Z'
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/rest/v1/playground_kv?on_conflict=user_id,key')) {
        pushedRows = JSON.parse(String(init?.body || '[]')) as Array<{ key: string; value: unknown }>;
        return new Response(null, { status: 201 });
      }
      return new Response('Not found', { status: 404 });
    });

    // First click catches conflict and does NOT erase Mac's restored note.
    const res1 = await executeConfirmedPermanentDelete<NoteItem, TrashedNoteItem>({
      id: 'n1',
      activeKey: STORAGE_KEYS.NOTES,
      trashKey: STORAGE_KEYS.NOTES_TRASH
    });
    expect(res1.status).toBe('conflict-restored');
    expect(res1.notice?.canForceDelete).toBe(true);
    expect(res1.notice?.message).toContain('restored on another device');
    const activeAfterConflict = await localStore.get<NoteItem[]>(STORAGE_KEYS.NOTES, []);
    expect(activeAfterConflict.some((n) => n.id === 'n1')).toBe(true);

    // Clicking "Delete everywhere" (forcePurge: true) removes from NOTES and writes purged tombstone to DB.
    const res2 = await executeConfirmedPermanentDelete<NoteItem, TrashedNoteItem>({
      id: 'n1',
      activeKey: STORAGE_KEYS.NOTES,
      trashKey: STORAGE_KEYS.NOTES_TRASH,
      forcePurge: true
    });
    expect(res2.status).toBe('ok');
    const activeAfterForce = await localStore.get<NoteItem[]>(STORAGE_KEYS.NOTES, []);
    expect(activeAfterForce).toEqual([]);
    const pushedTrash = pushedRows.find((r) => r.key === STORAGE_KEYS.NOTES_TRASH)?.value as TrashedNoteItem[];
    expect(pushedTrash[0]?.purged).toBe(true);
  });

  it('rolls back local deletion if DB fails to confirm permanent delete', async () => {
    setupSignedInSession();

    const localTrash: TrashedNoteItem[] = [
      { id: 'n2', title: 'Keep If Offline', html: '<p>Body</p>', updatedAt: 500, deletedAt: 1000 }
    ];
    window.localStorage.setItem(`u_${USER_ID}::${STORAGE_KEYS.NOTES_TRASH}`, JSON.stringify(localTrash));

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes(`/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(USER_ID)}`)) {
        return new Response(JSON.stringify([]), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (url.includes('/rest/v1/playground_kv?on_conflict=user_id,key')) {
        return new Response('DB unavailable', { status: 500 });
      }
      return new Response('Not found', { status: 404 });
    });

    const res = await executeConfirmedPermanentDelete<NoteItem, TrashedNoteItem>({
      id: 'n2',
      activeKey: STORAGE_KEYS.NOTES,
      trashKey: STORAGE_KEYS.NOTES_TRASH
    });

    expect(res.status).toBe('error');
    expect(res.notice?.type).toBe('error');
    const trashAfterFail = await localStore.get<TrashedNoteItem[]>(STORAGE_KEYS.NOTES_TRASH, []);
    expect(trashAfterFail.some((t) => t.id === 'n2' && !t.purged)).toBe(true);
  });

  it('blocks Put It Back when another device already permanently deleted the item newer', async () => {
    setupSignedInSession();

    window.localStorage.setItem(
      `u_${USER_ID}::${STORAGE_KEYS.NOTES_TRASH}`,
      JSON.stringify([
        { id: 'n3', title: 'Gone Everywhere', html: '<p>x</p>', updatedAt: 500, deletedAt: 1000 }
      ])
    );

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes(`/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(USER_ID)}`)) {
        return new Response(
          JSON.stringify([
            {
              key: STORAGE_KEYS.NOTES_TRASH,
              value: [
                { id: 'n3', title: 'Gone Everywhere', deletedAt: 1000, purged: true, purgedAt: 2000 }
              ],
              updated_at: '2026-12-15T09:00:05.000Z'
            }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      return new Response(null, { status: 201 });
    });

    const res = await executeConfirmedRestore<NoteItem, TrashedNoteItem>({
      id: 'n3',
      activeKey: STORAGE_KEYS.NOTES,
      trashKey: STORAGE_KEYS.NOTES_TRASH,
      toActiveItem: (t, ts) => ({ id: t.id, title: t.title, html: t.html, updatedAt: ts })
    });

    expect(res.status).toBe('conflict-purged');
    expect(res.notice?.message).toContain('permanently deleted on another device');
    const notesAfter = await localStore.get<NoteItem[]>(STORAGE_KEYS.NOTES, []);
    expect(notesAfter).toEqual([]);
  });

  it.each(['answers late', 'cannot be reached'])('tells the open page at once what was put back when the server %s', async (server) => {
    setupSignedInSession();
    let pushStarted = () => {};
    const pushing = new Promise<void>((resolve) => { pushStarted = resolve; });
    let answerPush = () => {};
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes(`/rest/v1/playground_kv?user_id=eq.${encodeURIComponent(USER_ID)}`)) {
        const at = new Date().toISOString();
        return new Response(
          JSON.stringify([
            {
              key: STORAGE_KEYS.NOTES_TRASH,
              value: [{ id: 'n4', title: 'Trip', html: '<p>x</p>', updatedAt: 500, deletedAt: 1000 }],
              updated_at: at
            },
            { key: STORAGE_KEYS.NOTES, value: [], updated_at: at }
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/rest/v1/playground_kv?on_conflict=user_id,key')) {
        const answered = new Promise<void>((resolve) => { answerPush = resolve; });
        pushStarted();
        await answered;
        if (server === 'cannot be reached') throw new TypeError('Failed to fetch');
        return new Response(null, { status: 201 });
      }
      return new Response('Not found', { status: 404 });
    });
    // An open page reads its lists again when it hears of a change. What it holds is saved next.
    let onThePage: string[] = [];
    const reload = async () => {
      onThePage = (await localStore.get<NoteItem[]>(STORAGE_KEYS.NOTES, [])).map((note) => note.id);
    };
    window.addEventListener('playground:storage-scope-changed', reload);

    const restoring = executeConfirmedRestore<NoteItem, TrashedNoteItem>({
      id: 'n4',
      activeKey: STORAGE_KEYS.NOTES,
      trashKey: STORAGE_KEYS.NOTES_TRASH,
      toActiveItem: (t, ts) => ({ id: t.id, title: t.title, html: t.html, updatedAt: ts })
    });
    await pushing;
    expect(onThePage).toEqual(['n4']);

    answerPush();
    expect((await restoring).status).toBe(server === 'answers late' ? 'ok' : 'error');
    expect(onThePage).toEqual(['n4']);
    window.removeEventListener('playground:storage-scope-changed', reload);
  });

  it('keeps a note that is deleted while a permanent delete waits for the server and fails', async () => {
    setupSignedInSession();
    const old = { id: 'n4', title: 'Trip', html: '<p>x</p>', updatedAt: 500, deletedAt: 1000 };
    const open: NoteItem = { id: 'n5', title: 'Open note', html: '<p>y</p>', createdAt: 1, updatedAt: 600 };
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
      if (!String(input).includes('on_conflict')) {
        const updated_at = new Date().toISOString();
        return Response.json([
          { key: STORAGE_KEYS.NOTES_TRASH, value: [old], updated_at }, { key: STORAGE_KEYS.NOTES, value: [open], updated_at }
        ]);
      }
      // Meanwhile somebody goes on working: the open note goes to the bin.
      const [items, bin] = [await localStore.get<NoteItem[]>(STORAGE_KEYS.NOTES, []), await localStore.get<TrashedNoteItem[]>(STORAGE_KEYS.NOTES_TRASH, [])];
      await localStore.change(STORAGE_KEYS.NOTES, { items, bin }, { items: [], bin: [{ ...open, deletedAt: Date.now() }, ...bin] });
      return new Response(null, { status: 503 });
    });

    const { status } = await executeConfirmedPermanentDelete<NoteItem, TrashedNoteItem>({
      id: 'n4', activeKey: STORAGE_KEYS.NOTES, trashKey: STORAGE_KEYS.NOTES_TRASH
    });
    expect(status).toBe('error');
    const bin = await localStore.get<TrashedNoteItem[]>(STORAGE_KEYS.NOTES_TRASH, []);
    expect(bin.map(({ title, purged }) => [title, purged])).toEqual([['Open note', undefined], ['Trip', undefined]]);
  });

  it('reconciles active lists against tombstones by timestamp', () => {
    const tombstones = [{ id: 'a', deletedAt: 100, purged: true, purgedAt: 500 }];
    expect(filterActiveByTombstones([{ id: 'a', updatedAt: 400 }], tombstones)).toEqual([]);
    expect(filterActiveByTombstones([{ id: 'a', updatedAt: 600 }], tombstones)).toHaveLength(1);
  });
});
