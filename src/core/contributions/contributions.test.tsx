// @vitest-environment jsdom
import { Contributions, NotificationButton } from './Contributions';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mergeSnapshot, rpc, type Share, type Snapshot } from './api';
import { SharedNote } from './SharedNote';
import Center from './Center';
import { useSharedLibrary } from './sharedLibrary';
import { NotesLibrary } from '../../features/notes/components/NotesLibrary';
import { libraryRows, visibleRows } from '../../features/notes/utils/libraryRows';
import type { NoteItem } from '../../domain/notes/types';
import { SharedWorkspace } from './workspace';
import { sharedText } from './sharedText';
import { setActiveUserScopeId } from '../storage/scope';

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { username: 'alice' } }) }));
vi.mock('../auth/supabaseAuthAdapter', () => ({
  getValidSupabaseAccessToken: async () => 'test-only',
}));
vi.mock('../storage/cloudSyncAdapter', async (load) => ({
  ...await load<typeof import('../storage/cloudSyncAdapter')>(),
  getCloudSyncConfig: () => ({ supabaseUrl: 'https://example.invalid', supabaseAnonKey: 'test' }),
}));

function Library({ query = '', notes = [], open = vi.fn() }: {
  query?: string; notes?: NoteItem[]; open?: (id: string) => void;
}) {
  const [shared, filter] = React.useState(false);
  const sharing = useSharedLibrary(true);
  const library = libraryRows(notes, sharing.library?.items ?? []);
  return <NotesLibrary rows={visibleRows(library, notes, query, shared)}
    sharing={sharing} sharedOnly={shared} onFilter={filter} unfolded={new Set()} onFold={vi.fn()} searchQuery={query}
    onOpenNote={open} onTogglePin={vi.fn()} onDeleteNote={vi.fn()}
    onNewNote={vi.fn()} onOpenImport={vi.fn()} />;
}

const share: Share = {
  id: 'one',
  title: 'Plan',
  owner: false,
  name: 'Sam',
  state: 'accepted',
  access: 'write',
  unread: false,
};
const doc: Snapshot = {
  revision: 1,
  partial: false,
  state: 'accepted',
  access: 'write',
  peer: 'sam',
  avatar: 3,
  lines: [
    { id: 1, mine: false, body: 'First', version: 1 },
    { id: 2, mine: true, body: 'Second', version: 1 },
  ],
};
const host = document.createElement('div');
let root: ReturnType<typeof createRoot>;
const fetcher = vi.fn();
const reply = (data: unknown, status = 200) =>
  fetcher.mockResolvedValueOnce(new Response(JSON.stringify(data), { status }));
beforeEach(() => {
  vi.stubGlobal('React', React);
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.stubGlobal('fetch', fetcher.mockReset());
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  setActiveUserScopeId('alice');
  root = createRoot(host);
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setActiveUserScopeId(null);
});
it('shares only visible text, preserving paragraph and line boundaries', () => {
  expect(sharedText(
    '<ul data-type="taskList">' +
    '<li data-type="taskItem" data-checked="true"><label><input type="checkbox" checked></label><div><p>Done</p></div></li>' +
    '<li data-type="taskItem" data-checked="false"><p>Next</p></li></ul>'
  )).toEqual(['☑ Done', '☐ Next']);
  expect(
    sharedText('<p>First <strong>line</strong></p><p>Next<br>End</p><script>private()</script>'),
  ).toEqual(['First line', 'Next', 'End']);
});
it('merges changed lines in order and respects a full reset after deletion', () => {
  const patch = {
    ...doc,
    partial: true,
    avatar: null,
    lines: [
      { ...doc.lines[0], body: 'New' },
      { ...doc.lines[1], id: 3 },
    ],
  };
  const merged = mergeSnapshot(doc, patch);
  expect(merged.lines.map((l) => l.body)).toEqual(['New', 'Second', 'Second']);
  expect(merged.avatar).toBe(3);
  expect(mergeSnapshot(merged, { ...doc, lines: [] }).lines).toEqual([]);
});
it('sends whole characters, also when a text was cut inside an emoji', async () => {
  reply({});
  await rpc('alice', 'share', { title: 'Order the cake \ud83c', body: 'Cake 🎂' });
  const { args } = JSON.parse(fetcher.mock.calls[0][1].body);
  expect(args).toEqual({ title: 'Order the cake �', body: 'Cake 🎂' });
});

it('blocks dispatch after an account switch', async () => {
  setActiveUserScopeId('bob');
  await expect(rpc('alice', 'inbox')).rejects.toThrow();
  expect(fetcher).not.toHaveBeenCalled();
});
it.each(['accept', 'decline'])('allows undo before submitting %s', async (decision) => {
  vi.useFakeTimers();
  reply({ items: [{ ...share, state: 'pending', unread: true }] });
  await act(async () => root.render(<Center uid="alice" close={vi.fn()} invitation={null} />));
  expect(host.textContent).toContain('Note invites');
  expect(host.textContent).not.toContain('Open note');
  reply(true);
  reply({ items: decision === 'accept' ? [share] : [] });
  await act(async () =>
    Array.from(host.querySelectorAll('button'))
      .find((b) => b.textContent?.toLowerCase() === decision)!
      .click(),
  );
  await act(async () => vi.advanceTimersByTimeAsync(4999));
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () =>
    Array.from(host.querySelectorAll('button'))
      .find((b) => b.textContent === 'Undo')!
      .click(),
  );
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(fetcher).toHaveBeenCalledTimes(1);
  await act(async () =>
    Array.from(host.querySelectorAll('button'))
      .find((b) => b.textContent?.toLowerCase() === decision)!
      .click(),
  );
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(fetcher.mock.calls.map((call) => JSON.parse(call[1].body).action)).toEqual([
    'inbox',
    decision,
    'inbox',
  ]);
  expect(host.textContent?.includes('Open note')).toBe(decision === 'accept');
});
it('renders untrusted lines as text and hides editing from viewers', async () => {
  reply({ ...doc, access: 'read', lines: [{ ...doc.lines[0], body: '<script>test()</script>' }] });
  await act(async () => root.render(<SharedNote uid="alice" share={share} />));
  expect(host.querySelector('script')).toBeNull();
  expect(host.textContent).toContain('<script>');
  expect(host.querySelector('button')).toBeNull();
});
async function typeDocument(value: string) {
  const field = host.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, value);
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
}

async function beginDocument() {
  vi.useFakeTimers();
  reply(doc);
  await act(async () => root.render(<SharedNote uid="alice" share={share} />));
  await act(async () => host.querySelector<HTMLButtonElement>('.paper-tools .cn-primary')!.click());
}

it('preserves a stale draft without overwriting a parallel edit', async () => {
  await beginDocument();
  await typeDocument('Local\nSecond');
  reply({
    ...doc, saved: false, partial: true, revision: 2,
    lines: [{ ...doc.lines[0], version: 2, body: 'Changed' }],
  });
  await act(async () => vi.advanceTimersByTimeAsync(6000));
  expect(host.querySelector('textarea')?.value).toBe('Local\nSecond');
  expect(host.textContent).toContain('Review both versions');
  expect(host.textContent).toContain('Changed');
  reply({ unchanged: true });
  await act(async () => vi.advanceTimersByTimeAsync(6000));
  expect(JSON.parse(fetcher.mock.calls[2][1].body).action).toBe('open');
});

it('merges different paragraphs, sends the result at once, one patch at a time, and preserves later typing', async () => {
  await beginDocument();
  await typeDocument('First\nMine');
  expect(fetcher).toHaveBeenCalledTimes(1);
  reply({ ...doc, saved: false, revision: 2, partial: true, lines: [{ ...doc.lines[0], body: 'Sam' }] });
  let finish!: (r: Response) => void;
  fetcher.mockImplementationOnce(() => new Promise<Response>(resolve => { finish = resolve; }));
  await act(async () => vi.advanceTimersByTimeAsync(6000));
  expect(host.querySelector('textarea')?.value).toBe('Sam\nMine');
  expect(JSON.parse(fetcher.mock.calls[2][1].body)).toEqual({
    action: 'document', args: { id: share.id, revision: 2, lines: [1, 'Mine'] },
  });
  await act(async () => vi.advanceTimersByTimeAsync(6000));
  expect(fetcher).toHaveBeenCalledTimes(3);
  await typeDocument('Sam\nMine\nMore');
  await act(async () => finish(new Response(JSON.stringify({
    ...doc, saved: true, revision: 3, partial: true, lines: [{ ...doc.lines[1], body: 'Mine' }],
  }))));
  expect(host.querySelector('textarea')?.value).toBe('Sam\nMine\nMore');
  expect(host.textContent).toContain('Unsaved changes');
});

it('preserves a failed draft and stops writing on loss of permission', async () => {
  await beginDocument();
  await typeDocument('Keep this');
  reply({ message: 'read_only' }, 403);
  await act(async () => vi.advanceTimersByTimeAsync(6000));
  expect(host.querySelector('textarea')?.readOnly).toBe(true);
  reply({ ...doc, access: 'read', revision: 2 });
  await act(async () => vi.advanceTimersByTimeAsync(6000));
  expect(host.querySelector('textarea')?.value).toBe('Keep this');
  expect(host.querySelector('.paper-tools .cn-primary')).toBeNull();
  expect(JSON.parse(fetcher.mock.calls[2][1].body).action).toBe('open');
});

it('uses one request for home, sidebar and header and hides empty home notifications', async () => {
  vi.useFakeTimers();
  reply(2);
  await act(async () =>
    root.render(
      <Contributions uid="alice">
        <NotificationButton placement="home" />
        <NotificationButton placement="sidebar" />
        <NotificationButton placement="header" />
      </Contributions>,
    ),
  );
  expect(host.querySelectorAll('.cn-count')).toHaveLength(3);
  expect(host.querySelector('.cn-home')?.textContent).toContain('2');
  expect(fetcher).toHaveBeenCalledTimes(1);
  reply(0);
  await act(async () => vi.advanceTimersByTimeAsync(120000));
  expect(host.querySelector('.cn-home')).toBeNull();
  expect(host.querySelectorAll('.cn-count')).toHaveLength(0);
});

it('does not poll an open note in a hidden tab', async () => {
  vi.useFakeTimers();
  reply(doc);
  await act(async () => root.render(<SharedNote uid="alice" share={share} />));
  const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
  try {
    await act(async () => vi.advanceTimersByTimeAsync(18000));
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    hidden.mockRestore();
  }
});

async function search(fuzzy = false, onSent = vi.fn()) {
  vi.useFakeTimers();
  await act(async () =>
    root.render(
      <Center
        uid="alice"
        close={vi.fn()}
        invitation={{ title: 'Plan', summary: 'Local summary', lines: ['A'], onSent }}
      />,
    ),
  );
  const input = host.querySelector('input')!;
  const type = (text: string) =>
    act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, text);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
  await type('sa');
  await act(async () => vi.advanceTimersByTimeAsync(500));
  expect(fetcher).not.toHaveBeenCalled();
  reply([{ id: 'sam', email: fuzzy ? null : 'sam@example.com', name: 'Sam', avatar: 12 }]);
  await type('sam');
  await type('@Sam');
  await act(async () => vi.advanceTimersByTimeAsync(401));
  expect(fetcher).toHaveBeenCalledTimes(1);
  expect(host.textContent).toContain(fuzzy ? 'Email hidden' : 'sam@example.com');
  await act(async () => host.querySelector<HTMLButtonElement>('button.cn-person')!.click());
  expect(host.textContent).toContain('Local summary');
}
it.each(['read', 'write'])('confirms the selected recipient with %s access', async (access) => {
  const onSent = vi.fn();
  await search(false, onSent);
  if (access === 'write')
    await act(async () =>
      host
        .querySelectorAll('button[aria-pressed]')[1]
        .dispatchEvent(new MouseEvent('click', { bubbles: true })),
    );
  reply('new-id');
  reply({ items: [] });
  await act(async () => {
    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  expect(onSent).toHaveBeenCalledWith('new-id');
  expect(JSON.parse(fetcher.mock.calls[1][1].body)).toEqual({
    action: 'invite',
    args: { recipient: 'sam', email: 'sam@example.com', access, title: 'Plan', lines: ['A'] },
  });
});
it('does not submit an invite when cancelled', async () => {
  await search();
  await act(async () => host.querySelector<HTMLButtonElement>('footer button')!.click());
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('opens a plain document with both avatars and only tints text in edit mode', async () => {
  reply(doc);
  await act(async () => root.render(<SharedNote uid="alice" share={share} />));
  expect(host.querySelectorAll('.paper-people svg')).toHaveLength(2);
  expect(host.querySelector('.mine,.theirs,dialog')).toBeNull();
  expect(host.querySelector('.paper-line')?.textContent).toBe('First');
  const edit = host.querySelector<HTMLButtonElement>('.paper-tools button')!;
  await act(async () => edit.click());
  expect(host.querySelector('.paper-mirror .theirs')?.textContent).toBe('First');
  expect(host.querySelector('.paper-mirror .mine')?.textContent).toBe('Second');
  await act(async () => edit.click());
  expect(host.querySelector('.mine,.theirs')).toBeNull();
});
it('lists one shared card with both avatars and opens it without requesting a body', async () => {
  const openNote = vi.fn();
  reply({ items: [{ ...share, peer: 'sam' }], avatars: { sam: 12 } });
  await act(async () =>
    root.render(
      <SharedWorkspace.Provider value={{ uid: 'alice', openNote, refresh: 0 }}>
        <Library query="Plan" />
      </SharedWorkspace.Provider>,
    ),
  );
  expect(host.querySelectorAll('.shared-pair svg')).toHaveLength(2);
  await act(async () => host.querySelector<HTMLButtonElement>('.note-library-card')!.click());
  expect(openNote).toHaveBeenCalledWith(expect.objectContaining({ id: 'one' }));
  expect(fetcher).toHaveBeenCalledTimes(1);
});
it('uses a handle and ID for a fuzzy match with a hidden email', async () => {
  await search(true);
  reply('id');
  reply({ items: [] });
  await act(async () => {
    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
  });
  expect(JSON.parse(fetcher.mock.calls[1][1].body).args).toEqual({
    title: 'Plan',
    lines: ['A'],
    recipient: 'sam',
    handle: 'Sam',
    access: 'read',
  });
});
it('backs off to one request per 30s after a minute without changes', async () => {
  vi.useFakeTimers();
  reply(doc);
  fetcher.mockImplementation(async () => new Response('{"unchanged":true}'));
  await act(async () => root.render(<SharedNote uid="alice" share={share} />));
  await act(async () => vi.advanceTimersByTimeAsync(120000));
  expect(fetcher).toHaveBeenCalledTimes(13);
});
it('pauses shared note polling on window blur and resumes on focus', async () => {
  vi.useFakeTimers();
  fetcher.mockImplementation(async () => new Response(JSON.stringify(doc), { status: 200 }));
  await act(async () => root.render(<SharedNote uid="alice" share={share} />));
  expect(fetcher).toHaveBeenCalledTimes(1);

  await act(async () => {
    window.dispatchEvent(new Event('blur'));
    await vi.advanceTimersByTimeAsync(30000);
  });
  expect(fetcher).toHaveBeenCalledTimes(1);

  await act(async () => {
    window.dispatchEvent(new Event('focus'));
  });
  expect(fetcher).toHaveBeenCalledTimes(2);
});
it('checks access again on return while reusing a recent peer photo', async () => {
  const value = {
    uid: 'alice',
    openNote: vi.fn(),
    refresh: 1,
    photos: new Map(),

  };
  const items = [{ ...share, peer: 'sam' }];
  reply({ items, avatars: { sam: 12 } });
  await act(async () =>
    root.render(
      <SharedWorkspace.Provider value={value}>
        <Library query="" />
      </SharedWorkspace.Provider>,
    ),
  );
  expect(host.querySelectorAll('.note-library-card')).toHaveLength(1);
  reply({ items: [], avatars: {} });
  await act(async () =>
    root.render(
      <SharedWorkspace.Provider value={{ ...value, refresh: 2 }}>
        <Library query="" />
      </SharedWorkspace.Provider>,
    ),
  );
  expect(JSON.parse(fetcher.mock.calls[1][1].body).args.known).toEqual(['sam']);
  expect(value.photos.size).toBe(0);
  expect(host.querySelector('.shared-pair')).toBeNull();
});

const original = { id: 'private', title: 'Plan', html: '<p>Two words</p>', updatedAt: 100 };
const owned = { ...share, owner: true, peer: 'sam' };

it('shows one owner card, preserves both destinations and filters without refetching', async () => {
  const openNote = vi.fn();
  const open = vi.fn();
  const notes = [original, { ...original, id: 'other', title: 'Other' }];
  reply({ items: [owned], avatars: {} });
  await act(async () => root.render(
    <SharedWorkspace.Provider value={{ uid: 'alice', openNote, refresh: 0 }}>
      <Library notes={notes} open={open} />
    </SharedWorkspace.Provider>
  ));
  const count = () => host.querySelectorAll('[role=listitem]').length;
  expect(count()).toBe(2);
  expect(host.querySelector('.note-library-summary')?.textContent).toContain('Two words');
  expect(host.querySelectorAll('.note-library-meta .shared-pair svg')).toHaveLength(2);
  const [all, shared] = host.querySelectorAll<HTMLButtonElement>('.library-filter button');
  await act(async () => shared.click());
  expect(count()).toBe(1);
  expect(shared.getAttribute('aria-pressed')).toBe('true');
  await act(async () => host.querySelector<HTMLElement>('.note-library-card')!.click());
  expect(openNote).toHaveBeenCalledWith(owned);
  await act(async () => host.querySelector<HTMLButtonElement>('.library-version')!.click());
  expect(open).toHaveBeenCalledWith('private');
  expect(openNote).toHaveBeenCalledTimes(1);
  await act(async () => all.click());
  expect(count()).toBe(2);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

it('uses links after renames, never groups incoming copies, and does not guess ambiguous titles', () => {
  const other = { ...original, id: 'other' };
  expect(libraryRows([original, other], [owned]).separate).toHaveLength(1);
  expect(libraryRows([original], [owned], [other]).separate).toHaveLength(1);
  expect(libraryRows([original], [{ ...owned, owner: false }]).separate).toHaveLength(1);
  const renamed = { ...original, title: 'New', shareIds: ['one', 'two'] };
  const rows = libraryRows([renamed, other], [owned, { ...owned, id: 'two', peer: 'pat' },
    { ...owned, id: '3', state: 'pending' }]);
  expect(rows.separate).toEqual([]);
  expect(visibleRows(rows, [], '@sam', true)).toEqual([expect.objectContaining({
    note: renamed, shares: [owned, expect.objectContaining({ id: 'two' })]
  })]);
  expect(visibleRows(rows, [], 'missing', false)).toEqual([]);
  expect(visibleRows(libraryRows([renamed], []), [renamed], '', true)).toEqual([]);
});

it('lets a user retry when membership lookup fails', async () => {
  reply({}, 503);
  await act(async () => root.render(
    <SharedWorkspace.Provider value={{ uid: 'alice', openNote: vi.fn(), refresh: 0 }}>
      <Library />
    </SharedWorkspace.Provider>
  ));
  const retry = Array.from(host.querySelectorAll('button')).find(b => b.textContent?.includes('Retry'));
  reply({ items: [owned], avatars: {} });
  await act(async () => retry!.click());
  expect(host.querySelector('.shared-pair')).toBeTruthy();
});
