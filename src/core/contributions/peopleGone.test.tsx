// @vitest-environment jsdom
import { act, useContext } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { NoteItem } from '../../domain/notes/types';
import type { Notice, Share } from './api';
import Center from './Center';
import { Contributions } from './Contributions';
import { SharedNote } from './SharedNote';
import { SharedWorkspace } from './workspace';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { setActiveUserScopeId } from '../storage/scope';

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { username: 'me' } }) }));
vi.mock('../auth/supabaseAuthAdapter', () => ({ getValidSupabaseAccessToken: async () => 'test-only' }));
vi.mock('../storage/cloudSyncAdapter', async (load) => ({
  ...(await load<object>()),
  isCloudSyncConfigured: () => false,
  getCloudSyncConfig: () => ({ supabaseUrl: 'https://example.invalid', supabaseAnonKey: 'test' })
}));

type Call = { action: string; args: Record<string, unknown> };
let calls: Call[];
let answer: (call: Call) => unknown;
let user = 0;
let uid: string;
const host = document.createElement('div');
let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    if (!String(url).includes('/rpc/contribution')) return new Response('{}');
    const call = JSON.parse(init!.body as string) as Call;
    calls.push(call);
    const result = await answer(call);
    return result instanceof Response ? result : new Response(JSON.stringify(result));
  }));
  vi.stubGlobal('confirm', vi.fn(() => { throw new Error('A window of the browser asked'); }));
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  localStorage.clear();
  uid = 'owner' + ++user;
  setActiveUserScopeId(uid);
  HTMLDialogElement.prototype.showModal = vi.fn();
  HTMLDialogElement.prototype.close = vi.fn();
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  setActiveUserScopeId(null);
});

const notice = (extra: Partial<Notice> = {}): Notice => ({
  id: 'n1', share: 's1', doc: 'd1', title: 'Trip', source: 'mine', name: 'ann', reason: 'deleted',
  others: 0, last: true, edited: true, earlier: 0, ...extra
});
const mine: NoteItem = { id: 'mine', title: 'Trip', html: '<p>One</p><p>Two</p>', updatedAt: 1 };
const fails = (message: string) => new Response(JSON.stringify({ message }), { status: 400 });
const only = (action: string) => calls.filter((call) => call.action === action);
const button = (label: string) => [...host.querySelectorAll('button')].find((b) => b.textContent?.trim() === label);
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done)); });
const click = async (label: string) => { await act(async () => button(label)!.click()); await settle(); };
const savedNotes = () => localStore.get<NoteItem[]>(STORAGE_KEYS.NOTES, []);

async function center(notices: Notice[], text: string[], notes: NoteItem[] = [mine]) {
  await localStore.set(STORAGE_KEYS.NOTES, notes);
  let left = notices;
  answer = ({ action, args }) => {
    if (action === 'inbox') return { items: [], notices: left };
    if (action === 'notice_text') return text;
    left = left.filter(({ id }) => !(args.ids as string[]).includes(id));
    return true;
  };
  await act(async () => root.render(<Center uid={uid} close={vi.fn()} invitation={null} openNote={vi.fn()} />));
  await settle();
}

it('tells the owner once, in one card, when there is nothing to decide', async () => {
  await center([
    notice({ edited: false }),
    notice({ id: 'n2', doc: 'd2', title: 'Plan', reason: 'blocked', others: 2, last: false })
  ], []);
  expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
    '@ann’s account was deleted. Trip is a normal note again.',
    '@ann’s account was blocked. Plan is still shared with the other people on it.'
  ]);
  expect(only('notice_text')).toHaveLength(0);
  await click('OK');
  expect(only('notice_done')).toEqual([{ action: 'notice_done', args: { ids: ['n1', 'n2'] } }]);
  expect(host.textContent).not.toContain('@ann');
  expect(await savedNotes()).toHaveLength(1);
});

it('does not ask about a shared text that matches the original', async () => {
  await center([notice()], ['One', 'Two']);
  expect(button('Save as a note')).toBeUndefined();
  expect(button('OK')).toBeDefined();
});

it('saves a shared version that differs, before ending it, without touching the original', async () => {
  await center([notice(), notice({ id: 'n2', share: 's2', name: 'ben', reason: 'blocked' })], ['One', '<b>Three</b>', '']);
  expect(host.textContent).toContain('@ann’s account was deleted. @ben’s account was blocked.');
  expect(button('OK')).toBeUndefined();
  await click('Save as a note');
  const notes = await savedNotes();
  expect(notes).toHaveLength(2);
  expect(notes[0]).toMatchObject({ id: 'shared-d1', title: 'Trip (shared version)', html: '<p>One</p><p>&lt;b&gt;Three&lt;/b&gt;</p><p></p>' });
  expect(notes[1]).toEqual(mine);
  expect(only('notice_done')[0].args).toEqual({ ids: ['n1', 'n2'] });
  expect(host.textContent).toContain('Saved to your notes as “Trip (shared version)”.');
});

it('makes one note when the connection drops after saving', async () => {
  await center([notice()], ['Changed']);
  const working = answer;
  answer = (call) => call.action === 'notice_done' ? fails('boom') : working(call);
  await click('Save as a note');
  expect(host.textContent).toContain('Could not complete this request');
  answer = working;
  await click('Save as a note');
  expect(await savedNotes()).toHaveLength(2);
  expect(button('Save as a note')).toBeUndefined();
});

it('never deletes a text whose saving did not work, however quickly that is pressed', async () => {
  await center([notice(), notice({ id: 'n2', doc: 'd2', title: 'Plan', last: false, others: 1 })], ['Changed']);
  const working = answer;
  let go!: () => void;
  // "OK" takes its time. Both presses about the other text wait behind it.
  answer = (call) => call.action === 'notice_done' && (call.args.ids as string[])[0] === 'n2'
    ? new Promise((done) => { go = () => done(working(call)); }) : working(call);
  vi.spyOn(localStore, 'change').mockResolvedValue();
  await click('OK');
  await click('Save as a note');
  await click('Delete shared version');
  await click('Delete for good');
  await act(async () => go());
  await settle();
  expect(only('notice_done').map(({ args }) => args.ids)).toEqual([['n2']]);
  expect(host.querySelector('[role="alert"]')!.textContent).toBe(
    '“Save as a note: Trip” did not work. Could not save the note on this device. Nothing was deleted. '
      + '“Delete shared version: Trip” did not happen, because “Save as a note: Trip” did not work.');
  expect(button('Save as a note')).toBeDefined();
});

it('takes back the question about deleting when the saving before it did not work', async () => {
  await center([notice()], ['Changed']);
  let go!: () => void;
  vi.spyOn(localStore, 'change').mockReturnValue(new Promise((done) => { go = done; }));
  await click('Save as a note');
  await click('Delete shared version');
  expect(host.querySelector('.unfold.is-on .cn-ask')).not.toBeNull();
  await act(async () => go());
  await settle();
  expect(host.textContent).toContain('Nothing was deleted.');
  expect(host.querySelector('.unfold.is-on .cn-ask')).toBeNull();
  expect(only('notice_done')).toEqual([]);
});

it('never ends the shared text when the note could not be saved', async () => {
  await center([notice()], ['Changed']);
  vi.spyOn(localStore, 'change').mockResolvedValue();
  await click('Save as a note');
  expect(host.textContent).toContain('Nothing was deleted.');
  expect(only('notice_done')).toHaveLength(0);
});

it('offers the shared text when the original was deleted, even if nobody changed it', async () => {
  await localStore.set(STORAGE_KEYS.NOTES_TRASH, [{ ...mine, deletedAt: 1 }]);
  // A namesake is not the original.
  await center([notice({ edited: false })], ['One'], [{ ...mine, id: 'other' }]);
  expect(host.textContent).toContain('this is the only copy');
  await click('Save as a note');
  expect((await savedNotes())[0]).toMatchObject({ id: 'shared-d1', title: 'Trip' });
});

it('asks before deleting a shared version, and mentions earlier copies', async () => {
  await center([notice({ earlier: 2 })], ['Changed']);
  expect(host.textContent).toContain('earlier copies (2)');
  await click('Delete shared version');
  expect(host.textContent).toContain('Permanently delete the shared version? This cannot be undone.');
  await click('Keep it');
  expect(only('notice_done')).toHaveLength(0);
  await click('Delete shared version');
  expect(only('notice_done')).toHaveLength(0);
  await click('Delete for good');
  expect(only('notice_done')).toHaveLength(1);
  expect(await savedNotes()).toEqual([mine]);
});

it('offers a retry, and no way to lose the text, when it cannot be read', async () => {
  await center([notice()], ['Changed']);
  const working = answer;
  answer = (call) => call.action === 'notice_text' ? fails('boom') : working(call);
  await act(async () => root.render(<div />));
  await act(async () => root.render(<Center uid={uid} close={vi.fn()} invitation={null} />));
  await settle();
  expect(button('OK') ?? button('Delete shared version')).toBeUndefined();
  answer = working;
  await click('Retry');
  expect(button('Save as a note')).toBeDefined();
});

it('works with a database that has no notices', async () => {
  answer = () => ({ items: [] });
  await act(async () => root.render(<Center uid={uid} close={vi.fn()} invitation={null} />));
  await settle();
  expect(host.textContent).toContain('Open a note and choose Invite');
});

const share: Share = {
  id: 's1', doc: 'd1', title: 'Trip', owner: true, name: 'ann', state: 'accepted', access: 'write', unread: false
};
const text = { doc: 'd1', revision: 1, partial: false, state: 'accepted', access: 'write', peer: 'x', avatar: null,
  people: [{ key: 'owner', name: 'me', role: 'owner', state: 'accepted', me: true }],
  lines: [{ id: 1, body: 'One', version: 1, mine: true }] };

async function openThenLose(notices: Notice[], items: Share[], owner = true, draft = false) {
  vi.useFakeTimers();
  let gone = false;
  answer = ({ action, args }) => action === 'inbox' ? { items, notices }
    : gone && args.id === 's1' ? fails('unavailable') : text;
  const onEnded = vi.fn();
  await act(async () => root.render(<SharedNote uid={uid} share={{ ...share, owner }} onEnded={onEnded} />));
  if (draft) {
    await act(async () => button('Edit')!.click());
    const field = host.querySelector('textarea')!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'My draft');
      field.dispatchEvent(new Event('input', { bubbles: true }));
    });
  }
  gone = true;
  await act(async () => vi.advanceTimersByTimeAsync(6100));
  return onEnded;
}

it('leaves an open shared note as soon as the last person is gone', async () => {
  expect(await openThenLose([notice()], [])).toHaveBeenCalled();
});

it('tells the page as it is now, also when it changed while the answer was on its way', async () => {
  vi.useFakeTimers();
  const page = async (onEnded: () => void) =>
    act(async () => root.render(<SharedNote uid={uid} share={share} onEnded={onEnded} />));
  const [first, second, newest] = [vi.fn(), vi.fn(), vi.fn()];
  answer = () => text;
  await page(first);
  await page(second);
  let end = () => {};
  const waits = new Promise<void>((done) => { end = done; });
  answer = async ({ action }) => {
    if (action === 'inbox') return { items: [], notices: [notice()] };
    await waits;
    return fails('unavailable');
  };
  await act(async () => vi.advanceTimersByTimeAsync(6100));
  await page(newest);
  await act(async () => { end(); await vi.advanceTimersByTimeAsync(10); });
  expect([first, second, newest].map((told) => told.mock.calls.length)).toEqual([0, 0, 1]);
});

it('stays on the note while someone else is on it', async () => {
  const onEnded = await openThenLose([notice({ others: 1, last: false })], [{ ...share, id: 's2', name: 'ben' }]);
  expect(onEnded).not.toHaveBeenCalled();
  expect(host.textContent).not.toContain('no longer');
});

it('keeps unsaved edits on screen instead of leaving', async () => {
  const onEnded = await openThenLose([notice()], [], true, true);
  expect(onEnded).not.toHaveBeenCalled();
  expect(host.textContent).toContain('it is a normal note again. Copy your draft');
  expect(host.querySelector<HTMLTextAreaElement>('[aria-label="Unsaved draft"]')!.value).toBe('My draft');
});

it('never asks about notices for a guest', async () => {
  const onEnded = await openThenLose([notice()], [], false);
  expect(onEnded).not.toHaveBeenCalled();
  expect(only('inbox')).toHaveLength(0);
});

it('shows the original and the notice when sharing ends, and asks for notices in the badge', async () => {
  answer = ({ action }) => action === 'count' ? 1 : { items: [], notices: [notice({ edited: false })] };
  await localStore.set(STORAGE_KEYS.NOTES, [mine]);
  let workspace!: NonNullable<React.ContextType<typeof SharedWorkspace>>;
  function Probe() { workspace = useContext(SharedWorkspace)!; return null; }
  await act(async () => root.render(<Contributions uid={uid} inNotes goNotes={vi.fn()}><Probe /></Contributions>));
  expect(only('count')[0].args).toEqual({ notices: true });
  await act(async () => workspace.openNote(share));
  await act(async () => workspace.endSharing!('mine'));
  await act(async () => { await import('./Center'); });
  await settle();
  expect(workspace.page).toBeUndefined();
  expect(workspace.original).toMatchObject({ id: 'mine' });
  expect(host.textContent).toContain('Trip is a normal note again.');
});
