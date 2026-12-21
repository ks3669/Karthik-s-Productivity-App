// @vitest-environment jsdom
import { Contributions, NotificationButton } from './Contributions';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { mergeSnapshot, rpc, type Share, type Snapshot } from './api';
import { SharedNote } from './SharedNote';
import Center from './Center';
import { SharedCards } from './SharedCards';
import { SharedWorkspace } from './workspace';
import { sharedText } from '../../features/notes/utils/sharedText';
import { setActiveUserScopeId } from '../storage/scope';

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { username: 'alice' } }) }));
vi.mock('../auth/supabaseAuthAdapter', () => ({
  getValidSupabaseAccessToken: async () => 'test-only',
}));
vi.mock('../storage/cloudSyncAdapter', () => ({
  getCloudSyncConfig: () => ({ supabaseUrl: 'https://example.invalid', supabaseAnonKey: 'test' }),
}));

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
  setActiveUserScopeId('alice');
  root = createRoot(host);
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setActiveUserScopeId(null);
});
it('shares only visible text, preserving paragraph and line boundaries', () => {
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
it('preserves a stale draft without overwriting a parallel edit', async () => {
  vi.useFakeTimers();
  reply(doc);
  await act(async () => root.render(<SharedNote uid="alice" share={share} />));
  await act(async () => host.querySelector<HTMLButtonElement>('.paper-tools .cn-primary')!.click());
  await act(async () =>
    host.querySelector<HTMLButtonElement>('[aria-label="Edit line 1"]')!.click(),
  );
  reply({
    ...doc,
    partial: true,
    revision: 2,
    lines: [{ ...doc.lines[0], version: 2, body: 'Changed' }],
  });
  await act(async () => vi.advanceTimersByTimeAsync(6000));
  expect(host.querySelector('textarea')?.value).toBe('First');
  expect(host.textContent).toContain('Add as separate line');
  expect(host.textContent).toContain('Changed');
  expect(host.textContent).toContain('Second');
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

async function search(fuzzy = false) {
  vi.useFakeTimers();
  await act(async () =>
    root.render(
      <Center
        uid="alice"
        close={vi.fn()}
        invitation={{ title: 'Plan', summary: 'Local summary', lines: ['A'] }}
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
  await search();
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
  expect(host.querySelector('.paper-line .theirs')?.textContent).toBe('First');
  expect(host.querySelector('.paper-line .mine')?.textContent).toBe('Second');
  await act(async () => edit.click());
  expect(host.querySelector('.mine,.theirs')).toBeNull();
});
it('lists one shared card with both avatars and opens it without requesting a body', async () => {
  const openNote = vi.fn();
  reply({ items: [{ ...share, peer: 'sam' }], avatars: { sam: 12 } });
  await act(async () =>
    root.render(
      <SharedWorkspace.Provider value={{ uid: 'alice', openNote, refresh: 0 }}>
        <SharedCards query="Plan" />
      </SharedWorkspace.Provider>,
    ),
  );
  expect(host.querySelectorAll('.shared-pair svg')).toHaveLength(2);
  await act(async () => host.querySelector('button')!.click());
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
it('checks access again on return while reusing a recent peer photo', async () => {
  const value = {
    uid: 'alice',
    openNote: vi.fn(),
    refresh: 1,
    photos: new Map(),
    setSharedCount: vi.fn(),
  };
  const items = [{ ...share, peer: 'sam' }];
  reply({ items, avatars: { sam: 12 } });
  await act(async () =>
    root.render(
      <SharedWorkspace.Provider value={value}>
        <SharedCards query="" />
      </SharedWorkspace.Provider>,
    ),
  );
  expect(value.setSharedCount).toHaveBeenCalledWith(1);
  reply({ items: [], avatars: {} });
  await act(async () =>
    root.render(
      <SharedWorkspace.Provider value={{ ...value, refresh: 2 }}>
        <SharedCards query="" />
      </SharedWorkspace.Provider>,
    ),
  );
  expect(JSON.parse(fetcher.mock.calls[1][1].body).args.known).toEqual(['sam']);
  expect(value.photos.size).toBe(0);
  expect(host.querySelector('.shared-card')).toBeNull();
});
