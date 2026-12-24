// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Notice, Share } from './api';
import Center from './Center';
import { setActiveUserScopeId } from '../storage/scope';

vi.mock('../auth/supabaseAuthAdapter', () => ({ getValidSupabaseAccessToken: async () => 'test-only' }));
vi.mock('../storage/cloudSyncAdapter', async (load) => ({
  ...(await load<object>()),
  getCloudSyncConfig: () => ({ supabaseUrl: 'https://example.invalid', supabaseAnonKey: 'test' })
}));

type Call = { action: string; args: Record<string, unknown> };
let calls: Call[];
let items: Share[];
let notices: Notice[];
/** Answers that wait until the test lets them go. */
let held: (() => void)[] | undefined;
let refuse: string | undefined;
const close = vi.fn();
const openNote = vi.fn();
const host = document.createElement('div');
let root: Root;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  [calls, items, notices, held, refuse] = [[], [], [], undefined, undefined];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const call = JSON.parse(init.body as string) as Call;
    calls.push(call);
    if (held) await new Promise<void>((go) => held!.push(go));
    if (refuse) return new Response(JSON.stringify({ message: refuse }), { status: 400 });
    return new Response(JSON.stringify(call.action === 'inbox' ? { items, notices } : true));
  }));
  // Nothing of this window may ask in a window of the browser any more.
  vi.stubGlobal('confirm', vi.fn(() => { throw new Error('A window of the browser asked'); }));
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
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  setActiveUserScopeId(null);
});

const share = (name: string, extra: Partial<Share> = {}): Share => ({
  id: name, doc: 'trip', title: 'Trip', owner: true, name, state: 'accepted', access: 'write', unread: false, ...extra
});
const guest = (title: string, extra: Partial<Share> = {}): Share =>
  share('sam', { id: title, doc: title, title, owner: false, ...extra });
const open = async (...list: Share[]) => {
  items = list;
  await act(async () => root.render(<Center uid="me" close={close} openNote={openNote} invitation={null} />));
};
const named = (label: string) => (one: Element) =>
  (one.getAttribute('aria-label') ?? one.textContent?.trim()) === label;
const button = (label: string) => [...host.querySelectorAll('button')].find(named(label));
const press = (label: string, detail = 1) => act(async () => {
  const one = button(label)!;
  one.focus();
  one.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail }));
});
const escape = () => act(async () => {
  host.querySelector('dialog')!.dispatchEvent(new Event('cancel', { cancelable: true }));
});
const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
const letGo = () => act(async () => held!.splice(0).forEach((go) => go()));
const sent = () => calls.filter(({ action }) => action !== 'inbox');
/** The questions one can see and answer. One that is closing is out of reach already. */
const asked = () => [...host.querySelectorAll('.cn-ask')]
  .filter((one) => !one.closest('[inert]')).map((one) => one.getAttribute('aria-label'));

const OLD = { doc: undefined };
const QUESTIONS: [string, Share[], string, string, string, string, Call][] = [
  ['the right to edit', [share('ben', { access: 'read' }), share('ann')], 'Allow @ben to edit',
    'Allow @ben to edit and delete shared lines?', 'Allow editing', 'Keep view only',
    { action: 'permission', args: { id: 'ben', access: 'write' } }],
  ['the end of access', [share('ann'), share('ben')], 'Stop sharing with @ann',
    'End access for @ann? Other people keep theirs.', 'Stop sharing', 'Keep sharing',
    { action: 'revoke', args: { id: 'ann' } }],
  ['an invitation taken back', [share('ann', { state: 'pending' })], 'Cancel invite to @ann',
    'End access for @ann? Other people keep theirs.', 'Cancel invite', 'Keep it',
    { action: 'revoke', args: { id: 'ann' } }],
  ['the end for everyone', [share('ann'), share('ben')], 'Delete shared copy: Trip',
    'Permanently delete the shared copy and its earlier copies for everyone? Your original stays private.',
    'Delete for everyone', 'Keep it', { action: 'delete_all', args: { id: 'ann' } }],
  ['leaving', [guest('Soup')], 'Leave note: Soup',
    'Leave this note and lose access?', 'Leave', 'Stay', { action: 'leave', args: { id: 'Soup' } }],
  ['the right to edit, on an older server', [share('ben', { ...OLD, access: 'read' })], 'Allow @ben to edit',
    'Allow this person to edit and delete shared lines?', 'Allow editing', 'Keep view only',
    { action: 'permission', args: { id: 'ben', access: 'write' } }],
  ['the end of access, on an older server', [share('ann', OLD)], 'Stop sharing with @ann',
    'End access to this shared version?', 'Stop sharing', 'Keep sharing', { action: 'revoke', args: { id: 'ann' } }],
  ['the end of a version, on an older server', [share('ann', { ...OLD, state: 'left' })], 'Delete shared version: Trip',
    'Permanently delete the shared version? Your original stays private.', 'Delete for good', 'Keep it',
    { action: 'delete', args: { id: 'ann' } }]
];

it.each(QUESTIONS)('asks about %s first, and only a yes is sent', async (_, list, sign, words, yes, no, call) => {
  await open(...list);
  // The same press, the other answer and Escape all take the question back.
  for (const back of [() => press(sign), () => press(no), escape]) {
    await press(sign);
    expect(asked()).toEqual([words]);
    expect(button(sign)!.getAttribute('aria-expanded')).toBe('true');
    await back();
    expect(asked()).toEqual([]);
    expect(document.activeElement).toBe(button(sign));
  }
  expect(close).not.toHaveBeenCalled();
  expect(sent()).toEqual([]);
  await press(sign);
  await press(yes);
  expect(sent()).toEqual([call]);
  expect(asked()).toEqual([]);
});

it('has one question at a time, and none about a list that is being loaded again', async () => {
  await open(share('ann'), share('ben', { access: 'read' }));
  await press('Stop sharing with @ann');
  await press('Allow @ben to edit');
  expect(asked()).toEqual(['Allow @ben to edit and delete shared lines?']);
  await press('Stop sharing with @ben');
  expect(asked()).toEqual(['End access for @ben? Other people keep theirs.']);
  await press('Refresh notifications');
  expect(asked()).toEqual([]);
  expect(sent()).toEqual([]);
});

it('does at once what gives nothing away and takes nothing for good', async () => {
  await open(share('ann', { unread: true }), share('cat', { state: 'left' }), guest('Soup', { unread: true }));
  await press('Make @ann a viewer');
  await press('Mark reply from @ann as read');
  await press('Remove @cat from this list');
  await press('Mark read: Soup');
  expect(sent()).toEqual([
    { action: 'permission', args: { id: 'ann', access: 'read' } },
    { action: 'seen', args: { id: 'ann' } },
    { action: 'delete', args: { id: 'cat' } },
    { action: 'seen', args: { id: 'Soup' } }
  ]);
});

it('gives a guest only what a guest may do', async () => {
  await open(guest('Soup'), guest('Plan', { access: 'read' }), guest('Gone', { state: 'revoked', unread: true }));
  const rows = [...host.querySelectorAll('.cn-card')].map((row) =>
    [...row.querySelectorAll('.row-actions button, .row-info > button')].map((one) => one.getAttribute('aria-label')));
  expect(rows).toEqual([['Open note: Soup', 'Leave note: Soup'], ['Open note: Plan', 'Leave note: Plan'], ['Mark read: Gone']]);
});

it('opens a shared note and marks all its news as read, without waiting for that', async () => {
  await open(share('ann', { state: 'declined', unread: true }), share('ben', { unread: true }), share('cat'));
  await press('Open note: Trip');
  expect(openNote).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ id: 'ben' }));
  expect(sent()).toEqual([{ action: 'seen', args: { id: 'ann' } }, { action: 'seen', args: { id: 'ben' } }]);
});

it('does one thing at a time, and does not close meanwhile', async () => {
  await open(share('ann', { unread: true }), share('ben'));
  held = [];
  await press('Mark reply from @ann as read');
  await press('Mark reply from @ann as read');
  await press('Make @ben a viewer');
  await press('Open note: Trip');
  await press('Refresh notifications');
  await press('Close notifications');
  await escape();
  expect(calls.map(({ action }) => action)).toEqual(['inbox', 'seen']);
  expect(openNote).not.toHaveBeenCalled();
  expect(close).not.toHaveBeenCalled();
  expect(host.querySelector('.cn-list')!.getAttribute('aria-busy')).toBe('true');
  expect(host.textContent).toContain('Updating…');
  await letGo();
  await letGo();
  expect(host.textContent).not.toContain('Updating…');
  await press('Close notifications');
  expect(close).toHaveBeenCalledOnce();
});

it('keeps the list and says so when something does not work', async () => {
  await open(share('ann'));
  refuse = 'unavailable';
  await press('Make @ann a viewer');
  expect(host.querySelector('[role="alert"]')!.textContent).toBe('This contribution is no longer available.');
  expect(button('Make @ann a viewer')).toBeDefined();
  refuse = undefined;
  await press('Refresh notifications');
  expect(host.querySelector('[role="alert"]')).toBeNull();
});

const invited = (title: string) => guest(title, { state: 'pending', people: 1 });
const countdown = () => [...host.querySelectorAll('[role="status"]')].map((one) => one.textContent).join('');

it('asks before the window closes with an answer that is not sent, and stands still meanwhile', async () => {
  vi.useFakeTimers();
  await open(invited('Soup'), invited('Plan'));
  await press('Accept');
  await wait(3000);
  expect(countdown()).toContain('Accepting in 2s');
  await press('Close notifications');
  expect(asked()).toEqual(['Cancel your pending response and close?']);
  expect(document.activeElement).toBe(button('Close without answering'));
  await wait(20000);
  expect(sent()).toEqual([]);
  await press('Stay here');
  expect(countdown()).toContain('Accepting in 5s');
  // Escape asks, and Escape takes the question back.
  await escape();
  expect(asked()).toHaveLength(1);
  await escape();
  expect(asked()).toEqual([]);
  expect(close).not.toHaveBeenCalled();
  await wait(4999);
  expect(sent()).toEqual([]);
  await wait(1);
  expect(sent()).toEqual([{ action: 'accept', args: { id: 'Soup', names: true } }]);
});

it('closes without sending an answer that was not sent yet', async () => {
  vi.useFakeTimers();
  await open(invited('Soup'));
  await press('Decline');
  await press('Close notifications');
  await press('Close without answering');
  expect(close).toHaveBeenCalledOnce();
  await wait(20000);
  expect(sent()).toEqual([]);
});

it('does not take an answer back with the second half of a double click', async () => {
  vi.useFakeTimers();
  await open(invited('Soup'), invited('Plan'), share('ann'));
  await press('Accept');
  expect(document.activeElement).toBe(button('Undo'));
  await press('Undo', 2);
  expect(countdown()).toContain('Accepting in 5s');
  // Everything else waits: the other invitation, the shared notes and the list itself.
  const waiting = ['Accept', 'Decline', 'Open note: Trip', 'Stop sharing with @ann', 'Refresh notifications'];
  for (const label of waiting) expect(button(label)!.matches(':disabled'), label).toBe(true);
  await press('Undo');
  for (const label of waiting) expect(button(label)!.matches(':disabled'), label).toBe(false);
  expect(document.activeElement).toBe(host.querySelector('[data-row="Soup"]'));
  await wait(20000);
  expect(sent()).toEqual([]);
});

it('says that an answer is on its way, and keeps the invitation when it does not arrive', async () => {
  vi.useFakeTimers();
  await open(invited('Soup'));
  await press('Accept');
  held = [];
  await wait(5000);
  expect(countdown()).toContain('Accepting…');
  expect(button('Undo')).toBeUndefined();
  refuse = 'unavailable';
  await letGo();
  expect(host.querySelector('[role="alert"]')).not.toBeNull();
  expect(button('Accept')).toBeDefined();
});

it('leaves the keyboard with a note, also when the first person on it is gone', async () => {
  await open(share('ann'), share('ben'), guest('Soup'));
  items = [share('ann', { state: 'revoked' }), share('ben'), guest('Soup')];
  await press('Stop sharing with @ann');
  await press('Stop sharing');
  expect(document.activeElement).toBe(host.querySelector('[data-row="trip"]'));
});

it('leaves the keyboard with the row, or with the next one when the row is gone', async () => {
  await open(guest('Soup', { state: 'revoked', unread: true }), guest('Plan'), guest('List'));
  items = items.slice(1);
  await press('Mark read: Soup');
  expect(document.activeElement).toBe(host.querySelector('[data-row="Plan"]'));
  items = [guest('Plan', { state: 'left' }), guest('List')];
  await press('Leave note: Plan');
  await press('Leave');
  expect(document.activeElement).toBe(host.querySelector('[data-row="Plan"]'));
});
