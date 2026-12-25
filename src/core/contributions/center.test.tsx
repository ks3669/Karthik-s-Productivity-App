// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Notice, Share } from './api';
import Center from './Center';
import { setActiveUserScopeId } from '../storage/scope';
import { Said } from '../ui/Said';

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
  // What still waits goes on without its window, so it is let go before the next test.
  const waiting = held;
  held = undefined;
  await act(async () => waiting?.forEach((go) => go()));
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
/** Says what it is made with, or not, and when it was made. */
const pointing = (type: string, pointerType?: string, detail = 1, timeStamp = performance.now()) =>
  Object.defineProperties(new MouseEvent(type, { bubbles: true, cancelable: true, detail }), {
    timeStamp: { value: timeStamp },
    ...(pointerType !== undefined && { pointerType: { value: pointerType } })
  });
/** Presses with whatever says so: the press when it goes down, the click, both or none of them. */
const pressWith = (label: string, down?: string, click?: string, detail = 1, madeAt?: number) => act(async () => {
  const one = button(label)!;
  one.focus();
  if (down) one.dispatchEvent(pointing('pointerdown', down, detail, madeAt));
  one.dispatchEvent(pointing('click', click, detail, madeAt));
});
const press = (label: string, detail = 1) => pressWith(label, 'mouse', 'mouse', detail);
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

/** Says yes to the end of access for one person. */
const stopSharing = async (name: string) => {
  await press(`Stop sharing with @${name}`);
  await press('Stop sharing');
};
/** The list as it is now comes at once, while a change is still on its way. */
const refreshed = async (...list: Share[]) => {
  const waiting = held;
  [items, held] = [list, undefined];
  await press('Refresh notifications');
  held = waiting;
};
const waits = () => [...host.querySelectorAll('.cn-people li')].filter((row) => row.querySelector('.cn-soon'))
  .map((row) => row.querySelector('bdi')!.textContent);
const alert = () => host.querySelector('[role="alert"]')?.textContent;

it('never loses a yes: what is pressed meanwhile waits, and is sent in the order of the presses', async () => {
  await open(share('sam', { unread: true }), share('ann'), share('ben'));
  held = [];
  await press('Mark reply from @sam as read');
  await stopSharing('sam');
  await stopSharing('ann');
  await press('Make @ben a viewer');
  // The same again is no second wish, also while the list is not there yet.
  await stopSharing('ann');
  expect(sent().map(({ action }) => action)).toEqual(['seen']);
  expect(waits()).toEqual(['@sam', '@ann', '@ben']);
  expect(host.querySelector('.cn-list')!.getAttribute('aria-busy')).toBe('true');
  for (let n = 0; n < 4; n += 1) await letGo();
  await stopSharing('ann');
  expect(waits()).toEqual(['@sam', '@ann', '@ben']);
  items = [share('sam', { state: 'revoked' }), share('ann', { state: 'revoked' }), share('ben', { access: 'read' })];
  await letGo();
  expect(sent()).toEqual([
    { action: 'seen', args: { id: 'sam' } },
    { action: 'revoke', args: { id: 'sam' } },
    { action: 'revoke', args: { id: 'ann' } },
    { action: 'permission', args: { id: 'ben', access: 'read' } }
  ]);
  // The list is loaded once, after all of them.
  expect(calls.map(({ action }) => action).lastIndexOf('inbox')).toBe(calls.length - 1);
  expect(calls.filter(({ action }) => action === 'inbox')).toHaveLength(2);
  expect(waits()).toEqual([]);
  expect(host.textContent).not.toContain('Updating…');
  expect(alert()).toBeUndefined();
});

it('sends the same press again after something else was said yes to for the same person', async () => {
  await open(share('sam'), share('ann'), share('ben'));
  held = [];
  await press('Make @sam a viewer');
  await stopSharing('ann');
  await letGo();
  await refreshed(share('sam', { access: 'read' }), share('ann'), share('ben'));
  await press('Allow @sam to edit');
  await press('Allow editing');
  await press('Make @ben a viewer');
  await letGo();
  await letGo();
  await refreshed(share('sam'), share('ann', { state: 'revoked' }), share('ben'));
  await press('Make @sam a viewer');
  await letGo();
  await letGo();
  expect(sent().map(({ args }) => [args.id, args.access])).toEqual([
    ['sam', 'read'], ['ann', undefined], ['sam', 'write'], ['ben', 'read'], ['sam', 'read']
  ]);
});

it('sends the same press again when a newer list shows that it was changed back somewhere else', async () => {
  const list = [share('sam'), share('ann'), share('ben')];
  await open(...list);
  held = [];
  await press('Make @sam a viewer');
  await stopSharing('ann');
  await press('Make @ben a viewer');
  await letGo();
  // On the list from before it is no second wish, although the first one is through.
  await press('Make @sam a viewer');
  await refreshed(...list);
  for (let n = 0; n < 2; n += 1) await press('Make @sam a viewer');
  // What still waits is not sent twice, whatever list one presses it on.
  await press('Make @ben a viewer');
  for (let n = 0; n < 4; n += 1) await letGo();
  expect(sent().map(({ args }) => args.id)).toEqual(['sam', 'ann', 'ben', 'sam']);
});

it('ends with the last press, although the same one still waits and another device was faster', async () => {
  await open(share('sam'), share('ann'));
  held = [];
  await stopSharing('ann');
  await press('Make @sam a viewer');
  await refreshed(share('sam', { access: 'read' }), share('ann'));
  await press('Allow @sam to edit');
  await press('Allow editing');
  await refreshed(share('sam'), share('ann'));
  await press('Make @sam a viewer');
  for (let n = 0; n < 4; n += 1) await letGo();
  expect(sent().map(({ args }) => args.access)).toEqual([undefined, 'read', 'write', 'read']);
});

it.each([
  ['closes', () => press('Close notifications'), close],
  ['closes with Escape', () => escape(), close],
  ['opens the note', () => press('Open note: Trip'), openNote]
])('%s as soon as everything is through, not before', async (_, go, done) => {
  await open(share('sam'), share('ann'));
  held = [];
  await stopSharing('sam');
  await stopSharing('ann');
  await go();
  await letGo();
  expect(done).not.toHaveBeenCalled();
  await letGo();
  expect(sent().map(({ args }) => args.id)).toEqual(['sam', 'ann']);
  expect(done).toHaveBeenCalledOnce();
});

it('closes at once while the list is only being loaded, because nothing gets lost by that', async () => {
  await open(share('sam'));
  held = [];
  await press('Refresh notifications');
  await press('Close notifications');
  expect(close).toHaveBeenCalledOnce();
});

it('stays when somebody goes on in the window after wanting to close it', async () => {
  await open(share('sam'), share('ann'));
  held = [];
  await stopSharing('sam');
  await press('Close notifications');
  await press('Stop sharing with @ann');
  await letGo();
  await letGo();
  expect(close).not.toHaveBeenCalled();
  expect(asked()).toEqual(['End access for @ann? Other people keep theirs.']);
});

it('says which one did not work, goes on with the others, and does not close over it', async () => {
  await open(share('sam', { unread: true }), share('ann'));
  held = [];
  await press('Mark reply from @sam as read');
  await stopSharing('sam');
  await stopSharing('ann');
  await press('Close notifications');
  refuse = 'unavailable';
  await letGo();
  refuse = undefined;
  await letGo();
  await letGo();
  // What waited for the same person is not sent, and the window says that too.
  expect(sent().map(({ action, args }) => `${action} ${args.id}`)).toEqual(['seen sam', 'revoke ann']);
  expect(alert()).toBe('“Mark reply from @sam as read” did not work. This contribution is no longer available. '
    + '“Stop sharing with @sam” did not happen, because “Mark reply from @sam as read” did not work.');
  expect(close).not.toHaveBeenCalled();
  // It stays until the same is pressed again, or until the list is refreshed.
  held = undefined;
  await press('Make @ann a viewer');
  expect(alert()).toContain('Stop sharing with @sam');
  await stopSharing('sam');
  expect(alert()).toBe('“Mark reply from @sam as read” did not work. This contribution is no longer available.');
  await press('Refresh notifications');
  expect(alert()).toBeUndefined();
});

it('closes for somebody who has seen what did not work, as soon as the rest is through', async () => {
  await open(share('sam'), share('ann'));
  held = [];
  await stopSharing('sam');
  await stopSharing('ann');
  refuse = 'unavailable';
  await letGo();
  refuse = undefined;
  expect(alert()).toContain('Stop sharing with @sam');
  await press('Close notifications');
  expect(close).not.toHaveBeenCalled();
  await letGo();
  expect(close).toHaveBeenCalledOnce();
});

it('shows at everybody on a note that it is about to go', async () => {
  await open(share('ann'), share('ben'), share('cat', { doc: 'other', title: 'Other' }));
  held = [];
  await press('Delete shared copy: Trip');
  await press('Delete for everyone');
  expect(waits()).toEqual(['@ann', '@ben']);
});

it('says it in one sentence when several did not work for the same reason', async () => {
  await open(share('sam'), share('ann'));
  held = [];
  await stopSharing('sam');
  await stopSharing('ann');
  refuse = 'unavailable';
  await letGo();
  await letGo();
  expect(alert()).toBe('“Stop sharing with @sam”, “Stop sharing with @ann” did not work. This contribution is no longer available.');
  // Nothing has changed, so there is no new list to look at.
  expect(calls.map(({ action }) => action)).toEqual(['inbox', 'revoke', 'revoke']);
});

it('leaves a question open while the list is renewed, as long as its row is there', async () => {
  await open(share('sam'), share('ann'), share('ben'));
  held = [];
  await stopSharing('sam');
  await press('Stop sharing with @ann');
  items = [share('sam', { state: 'revoked' }), share('ann')];
  await letGo();
  await letGo();
  expect(host.textContent).not.toContain('@ben');
  expect(asked()).toEqual(['End access for @ann? Other people keep theirs.']);
  await press('Make @ann a viewer');
  await press('Stop sharing with @ann');
  items = [share('sam', { state: 'revoked' })];
  await letGo();
  await letGo();
  expect(asked()).toEqual([]);
  // So Escape is for the window again, and not for a question nobody sees.
  await escape();
  expect(close).toHaveBeenCalledOnce();
});

it('asks before the browser is closed over something that still waits', async () => {
  const leavingThePage = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }));
  await open(share('sam'), share('ann'));
  held = [];
  await stopSharing('sam');
  await stopSharing('ann');
  expect(leavingThePage()).toBe(false);
  await letGo();
  expect(leavingThePage()).toBe(false);
  await letGo();
  expect(leavingThePage()).toBe(true);
  await letGo();
  expect(leavingThePage()).toBe(true);
});

it('sends nothing for another account', async () => {
  await open(share('sam'), share('ann'));
  held = [];
  await stopSharing('sam');
  await stopSharing('ann');
  setActiveUserScopeId('somebody else');
  await letGo();
  await letGo();
  expect(sent()).toEqual([{ action: 'revoke', args: { id: 'sam' } }]);
});

it('goes on without its window, and the line of the page says what did not work', async () => {
  await open(share('sam'), share('ann'), share('ben'));
  held = [];
  await stopSharing('sam');
  await stopSharing('ann');
  await stopSharing('ben');
  await act(async () => root.render(<Said />));
  await letGo();
  expect(host.textContent).toBe('');
  refuse = 'unavailable';
  await letGo();
  expect(sent().map(({ args }) => args.id)).toEqual(['sam', 'ann', 'ben']);
  expect(host.textContent).toBe('“Stop sharing with @ann” did not work. This contribution is no longer available.');
  // The next account must not read about the notes of this one.
  await act(async () => setActiveUserScopeId('somebody else'));
  await letGo();
  expect(host.textContent).toBe('');
});

it('is gone for the app too when the browser closes it by itself', async () => {
  await open(share('ann'));
  const window = host.querySelector('dialog')!;
  window.open = true;
  await act(async () => window.dispatchEvent(new Event('close')));
  expect(close).not.toHaveBeenCalled();
  window.open = false;
  await act(async () => window.dispatchEvent(new Event('close')));
  expect(close).toHaveBeenCalledOnce();
});

it('counts a double click once, but two quick presses on two places as two', async () => {
  await open(share('ann'), share('ben'));
  await press('Stop sharing with @ann');
  await press('Stop sharing with @ann', 2);
  expect(asked()).toEqual(['End access for @ann? Other people keep theirs.']);
  // The question may open under a finger that taps twice.
  for (const answer of ['Stop sharing', 'Keep sharing']) await press(answer, 2);
  expect(asked()).toHaveLength(1);
  expect(sent()).toEqual([]);
  await press('Make @ben a viewer', 2);
  expect(sent()).toEqual([{ action: 'permission', args: { id: 'ben', access: 'read' } }]);
});

/** What the press says when it goes down, what the click says, its count, and whether that answers at once. */
const MADE_WITH: [string, string | undefined, string | undefined, number, boolean][] = [
  ['a mouse', 'mouse', 'mouse', 1, true],
  ['a mouse in an older Safari, whose click does not say it', 'mouse', undefined, 1, true],
  ['the keyboard', undefined, '', 0, true],
  ['the keyboard in an older Safari', undefined, undefined, 0, true],
  ['a finger', 'touch', 'touch', 1, false],
  ['a finger in an older Safari', 'touch', undefined, 1, false],
  ['a finger that was down before the question was there', undefined, 'touch', 1, false],
  ['a finger whose click looks like one of the keyboard', undefined, 'touch', 0, false],
  ['a pen', 'pen', 'pen', 1, false],
  ['something that does not say what it is', undefined, undefined, 1, false]
];
it.each(MADE_WITH.flatMap(([what, ...made]) => [200, 500, 700].map((ms) => [what, ms, ...made] as const)))(
  'knows whether %s can have read a question after %i ms', async (_, ms, down, click, detail, isAtOnce) => {
    vi.useFakeTimers();
    await open(share('ann', { access: 'read' }));
    // What an earlier question was answered with says nothing about this one.
    await press('Allow @ann to edit');
    await press('Keep view only');
    await press('Allow @ann to edit');
    await wait(ms);
    await pressWith('Allow editing', down, click, detail);
    expect(sent()).toHaveLength(isAtOnce || ms === 700 ? 1 : 0);
  }
);

it.each([
  ['Delete shared copy: Trip', 'Delete for everyone', 'touch'],
  ['Allow @ann to edit', 'Allow editing', 'touch'],
  ['Allow @ann to edit', 'Allow editing', undefined]
])('"%s" is not done for somebody who taps "%s" on and on (%s)', async (sign, yes, down) => {
  vi.useFakeTimers();
  await open(share('ann', { access: 'read' }));
  await press(sign);
  for (let taps = 0; taps < 10; taps += 1) {
    await wait(180);
    await pressWith(yes, down);
  }
  // One that goes beside the question is one of them too.
  await wait(500);
  await act(async () => host.querySelector('h2')!.dispatchEvent(pointing('pointerdown', 'touch')));
  await wait(200);
  await pressWith(yes, down);
  expect(asked()).toHaveLength(1);
  expect(sent()).toEqual([]);
  await wait(700);
  await pressWith(yes, down);
  expect(sent()).toHaveLength(1);
});

it('takes nothing that was tapped while the phone was stuck, before the question was there or read', async () => {
  vi.useFakeTimers();
  const frames: FrameRequestCallback[] = [];
  vi.stubGlobal('requestAnimationFrame', (draw: FrameRequestCallback) => frames.push(draw));
  await open(share('ann', { access: 'read' }));
  const now = performance.now();
  await press('Allow @ann to edit');
  await wait(1500);
  // Nothing is drawn yet.
  await pressWith('Allow editing', 'touch', 'touch', 1, now + 1000);
  await act(async () => frames.splice(0).forEach((draw) => draw(0)));
  await wait(1500);
  // Drawn, and stuck again.
  await pressWith('Allow editing', 'touch', 'touch', 1, now + 1900);
  expect(sent()).toEqual([]);
  await wait(700);
  await pressWith('Allow editing', 'touch');
  expect(sent()).toHaveLength(1);
});

it.each([['counts from 1970', () => Date.now()], ['always says 0', () => 0]])(
  'takes the answer of a finger also from a browser that %s', async (_, clock) => {
    vi.useFakeTimers();
    await open(share('ann', { access: 'read' }));
    await wait(60_000);
    await press('Allow @ann to edit');
    await wait(100);
    await pressWith('Allow editing', 'touch', 'touch', 1, clock());
    expect(sent()).toEqual([]);
    await wait(700);
    await pressWith('Allow editing', 'touch', 'touch', 1, clock());
    expect(sent()).toHaveLength(1);
  }
);

it.each([['a finger', 'touch'], ['something that does not say what it is', undefined]])(
  'begins anew for %s when another question of the same person takes the place', async (_, down) => {
    vi.useFakeTimers();
    await open(share('ann', { access: 'read' }));
    await press('Stop sharing with @ann');
    await wait(1000);
    await press('Allow @ann to edit');
    await wait(100);
    await pressWith('Allow editing', down);
    expect(asked()).toEqual(['Allow @ann to edit and delete shared lines?']);
    expect(sent()).toEqual([]);
    await wait(700);
    await pressWith('Allow editing', down);
    expect(sent()).toEqual([{ action: 'permission', args: { id: 'ann', access: 'write' } }]);
  }
);

it('keeps the list and says so when something does not work', async () => {
  await open(share('ann'));
  refuse = 'unavailable';
  await press('Make @ann a viewer');
  expect(alert()).toBe('“Make @ann a viewer” did not work. This contribution is no longer available.');
  expect(button('Make @ann a viewer')).toBeDefined();
  refuse = undefined;
  await press('Refresh notifications');
  expect(alert()).toBeUndefined();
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

it('takes an answer while something else is being sent, and sends it after that', async () => {
  vi.useFakeTimers();
  await open(invited('Soup'), share('ann'));
  held = [];
  await press('Make @ann a viewer');
  await press('Accept');
  await wait(5000);
  expect(sent()).toHaveLength(1);
  expect(countdown()).toContain('Accepting…');
  await letGo();
  expect(sent()[1]).toEqual({ action: 'accept', args: { id: 'Soup', names: true } });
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
