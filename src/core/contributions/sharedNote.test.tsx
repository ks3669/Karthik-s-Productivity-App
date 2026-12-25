// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Share } from './api';
import { SharedNote } from './SharedNote';
import { canLeaveSharedNote } from './workspace';
import { setActiveUserScopeId } from '../storage/scope';

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { username: 'me' } }) }));
vi.mock('../auth/supabaseAuthAdapter', () => ({ getValidSupabaseAccessToken: async () => 'test-only' }));
vi.mock('../storage/cloudSyncAdapter', async (load) => ({
  ...(await load<object>()),
  getCloudSyncConfig: () => ({ supabaseUrl: 'https://example.invalid', supabaseAnonKey: 'test' })
}));

type Call = { action: string; args: Record<string, unknown> };
let calls: Call[];
/** The one text on the server. Sam can save another one at any moment. */
let saved: { revision: number; text: string };
let copies: { id: string; text: string }[];
let isOnline: boolean;
const saveAsSam = (text: string) => { saved = { revision: saved.revision + 1, text }; };

function answer({ action, args }: Call): unknown {
  if (action === 'previous') return args.copy
    ? copies.find(({ id }) => id === args.copy)!.text.split('\n')
    : copies.map(({ id }) => ({ id, changed: '2026-11-30T12:00:00Z', names: ['sam'] }));
  if (action === 'delete_previous') {
    copies = copies.filter(({ id }) => id !== args.copy);
    return true;
  }
  const isSaved = action === 'document' && args.revision === saved.revision;
  if (isSaved) {
    const before = saved.text.split('\n');
    saveAsSam((args.lines as (number | string)[]).map((line) => typeof line === 'number' ? before[line - 1] : line).join('\n'));
  } else if (args.revision === saved.revision) return { unchanged: true };
  return {
    doc: 'trip', revision: saved.revision, partial: false, state: 'accepted', access: 'write', peer: 'sam', avatar: null,
    told: true, earlier: copies.length, saved: isSaved,
    people: [
      { key: 'owner', name: 'me', role: 'owner', state: 'accepted', me: true },
      { key: 'place', name: 'sam', role: 'write', state: 'accepted', me: false }
    ],
    lines: saved.text.split('\n').map((body, id) => ({ id, body, version: saved.revision, mine: false, by: 'place' }))
  };
}

const host = document.createElement('div');
let root: Root;
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  [calls, saved, copies, isOnline] = [[], { revision: 1, text: 'Leave on Friday' }, [], true];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const call = JSON.parse(init.body as string) as Call;
    calls.push(call);
    if (!isOnline) throw new TypeError('Failed to fetch');
    return new Response(JSON.stringify(answer(call)));
  }));
  vi.stubGlobal('confirm', vi.fn(() => { throw new Error('A window of the browser asked'); }));
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  localStorage.clear();
  setActiveUserScopeId('me');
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

const share: Share = {
  id: 'place', doc: 'trip', title: 'Trip', owner: true, name: 'sam', state: 'accepted', access: 'write', unread: false
};
const open = () => act(async () => root.render(<SharedNote uid="me" share={share} />));
const button = (label: string) => [...host.querySelectorAll('button')].find((one) => one.textContent?.trim() === label);
const click = (label: string) => act(async () => {
  button(label)!.focus();
  button(label)!.click();
});
const field = () => host.querySelector<HTMLTextAreaElement>('[aria-label="Shared note text"]');
const type = (value: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), value);
  field()!.dispatchEvent(new Event('input', { bubbles: true }));
});
const wait = (ms: number) => act(async () => vi.advanceTimersByTimeAsync(ms));
const only = (action: string) => calls.filter((call) => call.action === action);
const isReview = () => !!host.textContent?.includes('Review both versions before saving.');
/** The question one can see and answer. One that is closing is out of reach already. */
const asked = () => [...host.querySelectorAll('.cn-ask')].find((one) => !one.closest('[inert]'))?.getAttribute('aria-label');
const REPLACE = 'Replace the saved version with the draft below?';

/** Sam saves other words in the same line while I am writing. */
async function bothChange() {
  await open();
  await click('Edit');
  await type('Leave on Saturday');
  saveAsSam('Leave on Sunday');
  await wait(6000);
  expect(isReview()).toBe(true);
  expect(only('document')).toHaveLength(1);
}

it('asks before my draft takes the place of what somebody else has saved', async () => {
  await bothChange();
  expect(host.querySelector('.cn-text')!.textContent).toBe('Leave on Sunday');
  expect(field()!.value).toBe('Leave on Saturday');
  expect(host.querySelector('[role="alert"]')!.textContent).toBe(
    'Review both versions before saving.Your draft is below. Copy any changes you want from the saved version.');
  expect(button('Done')!.disabled).toBe(true);
  for (const back of ['Save my draft', 'Not yet']) {
    await click('Save my draft');
    expect(asked()).toBe(REPLACE);
    await click(back);
    expect(asked()).toBeUndefined();
    await wait(6000);
  }
  expect(only('document')).toHaveLength(1);
  expect(saved.text).toBe('Leave on Sunday');
  // Writing can go on while the question stands. What counts is what the draft says at the answer.
  await click('Save my draft');
  await type('Leave on Saturday at noon');
  await click('Replace it');
  expect(only('document').at(-1)!.args).toMatchObject({ revision: 2, lines: ['Leave on Saturday at noon'] });
  expect(saved.text).toBe('Leave on Saturday at noon');
  expect(isReview()).toBe(false);
  expect(host.querySelector('[role="status"]')!.textContent).toBe('Saved');
});

it('takes a question back when somebody has saved yet another text', async () => {
  await bothChange();
  await click('Save my draft');
  saveAsSam('Leave on Monday');
  await wait(6000);
  expect(host.querySelector('.cn-text')!.textContent).toBe('Leave on Monday');
  expect(asked()).toBeUndefined();
  await click('Save my draft');
  await click('Replace it');
  expect(saved.text).toBe('Leave on Saturday');
});

it('never writes over a text I have not seen, however late it came', async () => {
  await bothChange();
  await click('Save my draft');
  saveAsSam('Leave on Monday');
  await click('Replace it');
  expect(saved.text).toBe('Leave on Monday');
  expect(isReview()).toBe(true);
  expect(host.querySelector('.cn-text')!.textContent).toBe('Leave on Monday');
  expect(field()!.value).toBe('Leave on Saturday');
});

it('takes the saved text at once and gives the keyboard back to the text', async () => {
  await bothChange();
  await click('Use saved version');
  expect(isReview()).toBe(false);
  expect(field()!.value).toBe('Leave on Sunday');
  expect(document.activeElement).toBe(field());
  await wait(6000);
  expect(only('document')).toHaveLength(1);
});

it('offers no saving while the draft is too long', async () => {
  await bothChange();
  await click('Save my draft');
  await type('Line\n'.repeat(400));
  expect(host.querySelector('.notice[role="alert"]')!.textContent).toBe('Keep the note under 96 KB and 400 lines.');
  expect(asked()).toBeUndefined();
  expect(button('Save my draft')!.disabled).toBe(true);
  expect(button('Done')!.disabled).toBe(true);
  await wait(6000);
  expect(only('document')).toHaveLength(1);
});

it('keeps a draft in sight when the connection breaks, and goes on when it is back', async () => {
  await open();
  await click('Edit');
  await type('Leave on Saturday');
  isOnline = false;
  await wait(6000);
  expect(host.querySelector('.notice[role="alert"]')!.textContent).toBe('Connection interrupted. Check your network and refresh.Retry');
  expect(field()).toBeNull();
  expect(host.querySelector<HTMLTextAreaElement>('[aria-label="Unsaved draft"]')!.value).toBe('Leave on Saturday');
  isOnline = true;
  await click('Retry');
  expect(isReview()).toBe(true);
  expect(field()!.value).toBe('Leave on Saturday');
  expect(saved.text).toBe('Leave on Friday');
});

it('lets me leave with unsaved words only after a yes, and never while it is saving', async () => {
  await open();
  expect(canLeaveSharedNote()).toBe(true);
  await click('Edit');
  await type('Leave on Saturday');
  // Whoever wants to leave needs the answer at once. So this one question still is a window of the browser.
  const question = vi.fn(() => false);
  vi.stubGlobal('confirm', question);
  expect(canLeaveSharedNote()).toBe(false);
  expect(question).toHaveBeenCalledWith('Discard your unsaved edits?');
  question.mockReturnValue(true);
  expect(canLeaveSharedNote()).toBe(true);
  let finish!: () => void;
  vi.mocked(fetch).mockImplementationOnce(() => new Promise((done) => {
    finish = () => done(new Response(JSON.stringify(answer({ action: 'document', args: { revision: 1, lines: ['Leave on Saturday'] } }))));
  }));
  question.mockClear();
  await click('Done');
  expect(canLeaveSharedNote()).toBe(false);
  expect(question).not.toHaveBeenCalled();
  await act(async () => finish());
  expect(field()).toBeNull();
  expect(canLeaveSharedNote()).toBe(true);
});

it('asks before an earlier copy is deleted for good, and stays where it was', async () => {
  copies = [{ id: 'old', text: 'Leave on Thursday' }, { id: 'older', text: '' }];
  await open();
  const unfold = (words: string) => act(async () => {
    const part = [...host.querySelectorAll('details')].find((one) => one.querySelector('summary')!.textContent!.startsWith(words))!;
    part.open = true;
    part.dispatchEvent(new Event('toggle'));
  });
  expect(only('previous')).toHaveLength(0);
  await unfold('Earlier copies 2');
  expect(host.textContent).toContain('Shared with @sam · Nov 30');
  await unfold('Shared with @sam');
  const [first] = host.querySelectorAll('.cn-text');
  expect(first.textContent).toBe('Leave on Thursday');
  const DELETE = 'Permanently delete this earlier copy? This cannot be undone.';
  await click('Delete earlier copy');
  expect(asked()).toBe(DELETE);
  await click('Keep it');
  expect(asked()).toBeUndefined();
  expect(only('delete_previous')).toHaveLength(0);
  await click('Delete earlier copy');
  await click('Delete for good');
  expect(only('delete_previous').map(({ args }) => args)).toEqual([{ id: 'place', copy: 'old' }]);
  expect(copies.map(({ id }) => id)).toEqual(['older']);
  expect(host.textContent).not.toContain('Leave on Thursday');
  expect(document.activeElement?.textContent).toMatch(/^Earlier copies/);
});

it('says when an earlier copy cannot be opened, and tries again when asked', async () => {
  copies = [{ id: 'old', text: 'Leave on Thursday' }];
  await open();
  const toggle = (index: number) => act(async () => {
    const part = host.querySelectorAll('details')[index];
    part.open = true;
    part.dispatchEvent(new Event('toggle'));
  });
  await toggle(0);
  isOnline = false;
  await toggle(1);
  expect(host.querySelector('.paper-earlier [role="alert"]')!.textContent).toContain('Connection interrupted.');
  isOnline = true;
  await click('Retry');
  expect(host.querySelector('.paper-earlier .cn-text')!.textContent).toBe('Leave on Thursday');
});
