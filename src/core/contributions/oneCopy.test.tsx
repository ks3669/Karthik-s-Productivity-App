// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { groupCopies, mergeSnapshot, type Invitation, type Person, type Share, type Snapshot } from './api';
import Center from './Center';
import { SharedNote } from './SharedNote';
import { readSharedNoteCache, reconcileSharedNoteCache, upsertSharedNoteBodyCache } from './sharedSearchCache';
import { setActiveUserScopeId } from '../storage/scope';

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { username: 'me' } }) }));
vi.mock('../auth/supabaseAuthAdapter', () => ({ getValidSupabaseAccessToken: async () => 'test-only' }));
vi.mock('../storage/cloudSyncAdapter', async (load) => ({
  ...await load<typeof import('../storage/cloudSyncAdapter')>(),
  getCloudSyncConfig: () => ({ supabaseUrl: 'https://example.invalid', supabaseAnonKey: 'test' })
}));

const share = (id: string, doc: string | undefined, extra: Partial<Share> = {}): Share => ({
  id, doc, title: 'Trip', owner: true, name: id, state: 'accepted', access: 'write', unread: false, ...extra
});
const person = (key: string, extra: Partial<Person> = {}): Person =>
  ({ key, name: key, role: 'write', state: 'accepted', me: false, ...extra });
const me = person('owner', { name: 'me', role: 'owner', me: true });
const text = (doc: string, bodies: string[], people: Person[], revision = 1): Snapshot => ({
  doc, revision, people, partial: false, state: 'accepted', access: 'write', peer: 'x', avatar: null, told: true, earlier: 0,
  lines: bodies.map((body, id) => ({ id, body, version: 1, mine: id === 0, by: id === 0 ? 'owner' : people.at(-1)!.key }))
});

type Call = { action: string; args: Record<string, unknown> };
let calls: Call[];
let answer: (call: Call) => unknown;
const host = document.createElement('div');
let root: Root;
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  calls = [];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const call = JSON.parse(init.body as string) as Call;
    calls.push(call);
    const result = answer(call);
    return result instanceof Response ? result : new Response(JSON.stringify(result));
  }));
  vi.stubGlobal('confirm', vi.fn(() => { throw new Error('A window of the browser asked'); }));
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  localStorage.clear();
  setActiveUserScopeId('me');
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
const fails = (message: string) => new Response(JSON.stringify({ message }), { status: 400 });
const button = (label: string) => [...host.querySelectorAll('button')]
  .find((b) => b.textContent?.trim() === label || b.getAttribute('aria-label') === label);
const click = (label: string) => act(async () => button(label)!.click());
const only = (action: string) => calls.filter((call) => call.action === action);

const onSent = vi.fn();
const invitation = (extra: Partial<Invitation> = {}): Invitation => ({
  title: 'Trip', summary: 'Private summary', lines: ['Private line'], source: 'note-1',
  copiesOf: (items) => items, onSent, ...extra
});
const center = (note: Invitation | null) =>
  act(async () => root.render(<Center uid="me" close={vi.fn()} invitation={note} openNote={vi.fn()} />));

async function pick(name: string) {
  vi.useFakeTimers();
  const input = host.querySelector('input')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, name);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
  await act(async () => vi.advanceTimersByTimeAsync(400));
  await act(async () => host.querySelector<HTMLButtonElement>('button.cn-person')!.click());
}
const submit = () => act(async () => {
  host.querySelector('form')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
});

it('groups people by the text they open and keeps older shares apart', () => {
  expect(groupCopies([share('a', 'x'), share('b', 'y'), share('c', 'x'), share('d', undefined)])
    .map((group) => group.map(({ id }) => id))).toEqual([['a', 'c'], ['b'], ['d']]);
});

it('keeps pictures between updates, except for someone who is no longer named', () => {
  const old = text('d', ['A'], [person('ann', { avatar: 1 }), person('ben', { avatar: 2 })]);
  const next = { ...text('d', [], [person('ann'), person('ben', { name: null }), person('cat', { avatar: 3 })]), partial: true };
  expect(mergeSnapshot(old, next).people!.map(({ avatar }) => avatar)).toEqual([1, undefined, 3]);
});

it('invites a new person to the shared text without sending the private one', async () => {
  answer = ({ action }) => action === 'inbox' ? { items: [share('ann', 'x'), share('ben', 'x')] }
    : action === 'open' ? text('x', ['Shared line'], [me, person('ann')])
    : action === 'search' ? [{ id: 'cat', email: null, name: 'cat', avatar: 1 }] : 'cat-share';
  await center(invitation());
  expect(host.textContent).toContain('Joins the shared copy with @ann, @ben.');
  expect(host.querySelector('pre')!.textContent).toBe('Shared line');
  expect(host.textContent).not.toContain('Private line');
  await pick('cat');
  await submit();
  expect(only('invite')[0].args).toEqual({ document: 'x', source: 'note-1', recipient: 'cat', handle: 'cat', access: 'read' });
  expect(onSent).toHaveBeenCalledWith('cat-share');
});

it('never falls back to a separate copy when the check fails', async () => {
  answer = () => fails('boom');
  await center(invitation());
  expect(host.querySelector('form')).toBeNull();
  answer = () => ({ items: [] });
  await click('Retry');
  expect(host.querySelector('pre')!.textContent).toBe('Private line');
});

it('works with a database that still keeps separate copies', async () => {
  answer = ({ action }) => action === 'inbox' ? { items: [share('ann', undefined)] }
    : [{ id: 'cat', email: null, name: 'cat', avatar: 1 }];
  await center(invitation());
  await pick('cat');
  await submit();
  expect(only('invite')[0].args).toMatchObject({ title: 'Trip', lines: ['Private line'] });
});

it('never combines a copy with a missing document id and retries the full review', async () => {
  let missingId = true;
  answer = ({ action, args }) => {
    if (action === 'inbox') return { items: [share('ann', 'x'), share('ben', 'y')] };
    const snapshot = text(args.id === 'ann' ? 'x' : 'y', ['Start'], [me]);
    if (args.id === 'ann' && missingId) delete snapshot.doc;
    return snapshot;
  };
  await center(invitation({ combine: true }));
  expect(host.textContent).toContain('One of the copies just changed');
  expect(button('Combine copies')).toBeUndefined();
  expect(only('combine')).toHaveLength(0);
  missingId = false;
  await click('Retry');
  expect(only('open')).toHaveLength(4);
  expect(button('Combine copies')).toBeDefined();
});

it('reviews differing copies again after a late change, then combines what was reviewed', async () => {
  let revision = 4;
  let combined = false;
  const ann = person('ann');
  answer = ({ action, args }) => {
    if (action === 'inbox') return { items: [share('ann', 'x'), share('ben', combined ? 'x' : 'y')] };
    if (action === 'open') return args.id === 'ann' ? text('x', ['Start', 'Ann'], [me, ann], 2)
      : text('y', ['Start', 'Ben'], [me, person('ann', { role: 'read' }), person('ben', { state: 'pending' })], revision);
    if (revision === 4) { revision = 5; return fails('changed_copy'); }
    combined = true;
    return true;
  };
  await center(invitation({ combine: true }));
  expect(host.querySelectorAll('mark')).toHaveLength(1);
  // One place per person with the lower access.
  expect([...host.querySelectorAll('li')].map((li) => li.textContent)).toEqual(
    ['@ann · Viewer', '@ben · Editor · Awaiting reply']);
  await act(async () => host.querySelectorAll<HTMLInputElement>('input[type=radio]')[1].click());
  expect(host.querySelector('mark')!.textContent).toBe('Ann');
  await click('Combine copies');
  expect(host.textContent).toContain('One of the copies just changed');
  expect(host.querySelectorAll<HTMLInputElement>('input[type=radio]')[1].checked).toBe(true);
  await click('Combine copies');
  expect(only('combine').map(({ args }) => args)).toEqual([
    { document: 'y', revision: 4, source: 'note-1', others: { x: 2 } },
    { document: 'y', revision: 5, source: 'note-1', others: { x: 2 } }
  ]);
});

it('changes one person without touching the others', async () => {
  answer = ({ action }) => action === 'inbox' ? { items: [
    share('ann', 'x'), share('ben', 'x', { access: 'read' }), share('cat', 'x', { state: 'left' })
  ] } : true;
  await center(null);
  expect(host.querySelectorAll('.cn-card')).toHaveLength(1);
  await click('Allow @ben to edit');
  expect(host.textContent).toContain('Allow @ben to edit and delete shared lines?');
  expect(only('permission')).toHaveLength(0);
  await click('Allow editing');
  expect(only('permission')[0].args).toEqual({ id: 'ben', access: 'write' });
  await click('Stop sharing with @ann');
  expect(host.textContent).toContain('End access for @ann? Other people keep theirs.');
  expect(only('revoke')).toHaveLength(0);
  await click('Stop sharing');
  expect(only('revoke')[0].args).toEqual({ id: 'ann' });
  await click('Remove @cat from this list');
  expect(only('delete')[0].args).toEqual({ id: 'cat' });
});

it('tells an invited person who can see them before they accept', async () => {
  vi.useFakeTimers();
  answer = ({ action }) => action === 'inbox'
    ? { items: [share('sam', 'x', { owner: false, state: 'pending', people: 2 })] } : true;
  await center(null);
  expect(host.textContent).toContain('2 people are on this note. Everyone on this note can see your username');
  await click('Accept');
  await act(async () => vi.advanceTimersByTimeAsync(5000));
  expect(only('accept')[0].args).toEqual({ id: 'sam', names: true });
});

it('shows a guest everyone on the note, and asks before showing their name', async () => {
  const guest = share('ben', 'x', { owner: false, name: 'sam' });
  const doc = text('x', ['One', 'Two'], [person('owner', { name: 'sam', role: 'owner' }),
    person('ben', { me: true }), person('cat', { name: null, role: 'read' })]);
  answer = ({ action }) => action === 'open' ? { ...doc, told: calls.some((call) => call.action === 'names') } : true;
  await act(async () => root.render(<SharedNote uid="me" share={guest} />));
  expect([...host.querySelectorAll('.paper-people li')].map((li) => li.textContent)).toEqual(
    ['@sam · Owner', '@ben · Editor', 'Another guest · Viewer']);
  expect(host.textContent).not.toMatch(/original/i);
  await click('OK');
  expect(only('names')[0].args).toEqual({ id: 'ben' });
  expect(button('OK')).toBeUndefined();
  // Someone unnamed is not marked as known, so their picture can still arrive.
  expect(only('open')[1].args.known).toEqual(['owner', 'ben']);
  await click('Edit');
  expect(host.querySelector('.paper-mirror .hue-2')?.textContent).toBe('Two');
});

it('reads earlier copies only when opened, and lets only the owner delete them', async () => {
  answer = ({ action, args }) => action === 'open' ? { ...text('x', ['Now'], [me, person('ann')]), earlier: 1 }
    : args.copy ? ['Before'] : [{ id: 'old', changed: '2026-01-01T00:00:00Z', names: [] }];
  const toggle = (index: number) => act(async () => {
    const details = host.querySelectorAll('details')[index];
    details.open = true;
    details.dispatchEvent(new Event('toggle'));
  });
  await act(async () => root.render(<SharedNote uid="me" share={share('ann', 'x', { owner: false })} />));
  expect(only('previous')).toHaveLength(0);
  await toggle(0);
  await toggle(1);
  expect(host.textContent).toContain('Before');
  expect(button('Delete earlier copy')).toBeUndefined();
});

it('forgets saved search text when a share moves to a combined copy', async () => {
  await upsertSharedNoteBodyCache('me', share('ann', 'x'), 'Old words');
  await reconcileSharedNoteCache('me', [share('ann', 'x')]);
  expect((await readSharedNoteCache())[0].bodyText).toBe('Old words');
  await reconcileSharedNoteCache('me', [share('ann', 'y')]);
  expect((await readSharedNoteCache())[0].bodyText).toBe('');
});

it('does not send old text because of an invitation nobody is using', async () => {
  const gone = share('ben', 'old', { state: 'declined' });
  answer = ({ action }) => action === 'inbox' ? { items: [gone, share('dan', 'older', { state: 'left' })] }
    : action === 'open' ? text('old', ['Old words'], [me])
    : action === 'search' ? [{ id: 'cat', email: null, name: 'cat', avatar: 1 }] : 'cat-share';
  await center(invitation());
  expect(host.textContent).not.toContain('Combine');
  await click('Share my current note');
  expect(host.querySelector('pre')!.textContent).toBe('Private line');
  await pick('cat');
  await submit();
  expect(only('invite')[0].args).toMatchObject({ lines: ['Private line'], source: 'note-1' });
  expect(only('invite')[0].args.document).toBeUndefined();
});

it('names only the people still on a copy', async () => {
  answer = ({ action }) => action === 'inbox'
    ? { items: [share('ann', 'x', { state: 'revoked' }), share('ben', 'x')] } : text('x', ['Now'], [me]);
  await center(invitation());
  expect(host.textContent).toContain('Joins the shared copy with @ben.');
  expect(only('open')[0].args.id).toBe('ben');
});

it('survives another copy appearing while reviewing', async () => {
  let items = [share('ann', 'x'), share('ben', 'y')];
  answer = ({ action, args }) => {
    if (action === 'inbox') return { items };
    if (action === 'open') return text(args.id === 'ann' ? 'x' : args.id === 'ben' ? 'y' : 'z', ['A'], [me]);
    items = [...items, share('cat', 'z')];
    return fails('changed_copy');
  };
  await center(invitation({ combine: true }));
  await click('Combine copies');
  expect(host.querySelectorAll('input[type=radio]')).toHaveLength(3);
});

it('chooses the copy that was pressed last, also when the browser takes two quick presses for one double click', async () => {
  const docs: Record<string, string> = { ann: 'x', ben: 'y', cat: 'z' };
  answer = ({ action, args }) => action === 'inbox'
    ? { items: Object.entries(docs).map(([name, doc]) => share(name, doc)) } : text(docs[args.id as string], ['A'], [me]);
  await center(invitation({ combine: true }));
  for (const [copy, detail] of [[1, 1], [2, 2]])
    await act(async () => {
      host.querySelectorAll('.cn-pick')[copy].dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
    });
  expect([...host.querySelectorAll<HTMLInputElement>('input[type=radio]')].map(({ checked }) => checked)).toEqual([false, false, true]);
});

it('combines once, however often it is pressed', async () => {
  answer = ({ action, args }) => action === 'inbox' ? { items: [share('ann', 'x'), share('ben', 'y')] }
    : text(args.id === 'ann' ? 'x' : 'y', ['A'], [me]);
  await center(invitation({ combine: true }));
  let finish = () => {};
  vi.mocked(fetch).mockClear();
  vi.mocked(fetch).mockImplementationOnce(() => new Promise((done) => { finish = () => done(new Response('true')); }));
  await click('Combine copies');
  await click('Combining…');
  expect(fetch).toHaveBeenCalledTimes(1);
  await act(async () => finish());
  expect(host.textContent).toContain('Everyone now shares one copy.');
});

it('keeps the owner and their draft on the note when one person is removed', async () => {
  vi.useFakeTimers();
  let removed = false;
  let saved = false;
  answer = ({ action, args }) => {
    if (action === 'inbox') return { items: [share('ben', 'x')] };
    if (args.id === 'ann' && removed) return fails('unavailable');
    if (action === 'document') saved = true;
    return saved ? { ...text('x', ['Draft'], [me], 2), saved: action === 'document' } : text('x', ['Now'], [me]);
  };
  await act(async () => root.render(<SharedNote uid="me" share={share('ann', 'x')} />));
  await click('Edit');
  const field = host.querySelector('textarea')!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field, 'Draft');
    field.dispatchEvent(new Event('input', { bubbles: true }));
  });
  removed = true;
  await act(async () => vi.advanceTimersByTimeAsync(6000));
  await act(async () => vi.advanceTimersByTimeAsync(6000));
  expect(host.textContent).not.toContain('no longer available');
  expect(only('document').at(-1)!.args).toMatchObject({ id: 'ben', revision: 1, lines: ['Draft'] });
  expect(host.querySelector('textarea')!.value).toBe('Draft');
});

it('keeps shared words searchable through the remaining people, never through an outdated copy', async () => {
  await upsertSharedNoteBodyCache('me', share('ann', 'x'), 'Words');
  await reconcileSharedNoteCache('me', [share('ben', 'x')]);
  expect((await readSharedNoteCache())[0]).toMatchObject({ id: 'ben', bodyText: 'Words' });
  // Saved by the previous app, then combined before this one first refreshed.
  localStorage.clear();
  await upsertSharedNoteBodyCache('me', share('cat', undefined), 'Before');
  await reconcileSharedNoteCache('me', [share('cat', 'cat')]);
  expect((await readSharedNoteCache()).find(({ id }) => id === 'cat')!.bodyText).toBe('Before');
  await reconcileSharedNoteCache('me', [share('cat', 'y')]);
  expect((await readSharedNoteCache())[0].bodyText).toBe('');
});
