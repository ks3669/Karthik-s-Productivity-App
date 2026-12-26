// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Share } from './api';
import { SharedNote } from './SharedNote';
import { canLeaveSharedNote } from './workspace';
import { setActiveUserScopeId } from '../storage/scope';

vi.mock('../auth/AuthContext', () => ({ useAuth: () => ({ user: { username: 'me' } }) }));
/** The pass of the person who is signed in now. */
let pass: string;
vi.mock('../auth/supabaseAuthAdapter', () => ({ getValidSupabaseAccessToken: async () => pass }));
vi.mock('../storage/cloudSyncAdapter', async (load) => ({
  ...(await load<object>()),
  getCloudSyncConfig: () => ({ supabaseUrl: 'https://example.invalid', supabaseAnonKey: 'test' })
}));

type Call = { action: string; args: Record<string, unknown> };
const passOf = (sub: string) => `made.${btoa(JSON.stringify({ sub }))}.up`;
let calls: (Call & { keepalive: boolean; pass: string })[];
/** The one text on the server. Sam can save another one at any moment. */
let saved: { revision: number; text: string };
let copies: { id: string; text: string }[];
let isOnline: boolean;
/** The server gets every message, but its answers do not come back. */
let areAnswersLost: boolean;
/** Runs before the server reads a message. */
let onTheWay: ((call: Call) => unknown) | undefined;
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
  [areAnswersLost, onTheWay, pass] = [false, undefined, passOf('me')];
  vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
    const call = JSON.parse(init.body as string) as Call;
    const { Authorization } = init.headers as Record<string, string>;
    calls.push({ ...call, keepalive: !!init.keepalive, pass: Authorization.replace('Bearer ', '') });
    await onTheWay?.(call);
    if (!isOnline) throw new TypeError('Failed to fetch');
    const reply = JSON.stringify(answer(call));
    if (areAnswersLost) throw new TypeError('Failed to fetch');
    return new Response(reply);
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
/** Another app comes to the front, or this one comes back. */
const putAway = (isHidden: boolean) => act(async () => {
  vi.spyOn(document, 'hidden', 'get').mockReturnValue(isHidden);
  document.dispatchEvent(new Event('visibilitychange'));
});
const compose = (moment: 'start' | 'end') => act(async () => {
  field()!.dispatchEvent(new CompositionEvent('composition' + moment, { bubbles: true }));
});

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

it('takes the question away when somebody else has written the same as I in the meantime', async () => {
  await bothChange();
  saveAsSam('Leave on Saturday');
  await wait(6000);
  expect(isReview()).toBe(false);
  expect(host.querySelector('[role="status"]')!.textContent).toBe('Saved');
  expect(button('Done')!.disabled).toBe(false);
  await type('Leave on Saturday at noon');
  await wait(6000);
  expect(saved.text).toBe('Leave on Saturday at noon');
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
  expect(isReview()).toBe(false);
  expect(field()!.value).toBe('Leave on Saturday');
  expect(saved.text).toBe('Leave on Saturday');
});

it('asks after a break in the connection when somebody else has changed the same words', async () => {
  await open();
  await click('Edit');
  await type('Leave on Saturday');
  isOnline = false;
  await wait(6000);
  saveAsSam('Leave on Sunday');
  isOnline = true;
  await click('Retry');
  expect(isReview()).toBe(true);
  expect(host.querySelector('.cn-text')!.textContent).toBe('Leave on Sunday');
  expect(field()!.value).toBe('Leave on Saturday');
  await wait(12000);
  expect(saved.text).toBe('Leave on Sunday');
});

it.each([
  ['another app comes to the front', () => putAway(true)],
  ['the page is about to go', () => act(async () => { window.dispatchEvent(new Event('beforeunload')); })],
  ['the page is closed', () => act(async () => { window.dispatchEvent(new Event('pagehide')); })],
  ['another window comes to the front', () => act(async () => { window.dispatchEvent(new Event('blur')); })]
])('sends what is not saved yet as soon as %s', async (_when, leave) => {
  await open();
  await click('Edit');
  await leave();
  expect(calls).toHaveLength(1);
  await putAway(false);
  await type('Leave on Saturday');
  calls = [];
  await leave();
  expect(calls).toMatchObject([{ action: 'document', keepalive: true, args: { revision: 1, lines: ['Leave on Saturday'] } }]);
  expect(saved.text).toBe('Leave on Saturday');
});

it('goes on until everything is saved after the page was left', async () => {
  await open();
  await click('Edit');
  await type('Leave on Saturday');
  let arrive!: () => void;
  onTheWay = () => new Promise<void>((done) => { arrive = done; });
  await wait(6000);
  await type('Leave on Saturday at noon');
  await putAway(true);
  expect(only('document')).toHaveLength(1);
  onTheWay = undefined;
  await act(async () => arrive());
  expect(only('document').map(({ args }) => args.revision)).toEqual([1, 2]);
  expect(saved.text).toBe('Leave on Saturday at noon');
  await wait(60000);
  expect(only('document')).toHaveLength(2);
});

it('sends a long text in the normal way, because browsers refuse more than 64 KB when a page is left', async () => {
  await open();
  await click('Edit');
  await type(Array(10).fill('a'.repeat(7000)).join('\n'));
  await putAway(true);
  expect(only('document').map(({ keepalive }) => keepalive)).toEqual([false]);
  expect(saved.text).toHaveLength(70009);
});

it('sends it in the normal way as well when the browser refuses it because of other messages', async () => {
  await open();
  await click('Edit');
  await type('Leave on Saturday');
  vi.mocked(fetch).mockRejectedValueOnce(new TypeError('Failed to fetch'));
  await putAway(true);
  expect(only('document').map(({ keepalive }) => keepalive)).toEqual([false]);
  expect(saved.text).toBe('Leave on Saturday');
});

it('says nothing about a message that failed while nobody was looking, and sends it on coming back', async () => {
  await open();
  await click('Edit');
  await type('Leave on Saturday');
  isOnline = false;
  await putAway(true);
  isOnline = true;
  expect(host.querySelector('.notice')).toBeNull();
  expect(saved.text).toBe('Leave on Friday');
  await putAway(false);
  expect(saved.text).toBe('Leave on Saturday');
  expect(field()!.value).toBe('Leave on Saturday');
  expect(host.querySelector('[role="status"]')!.textContent).toBe('Saved');
});

it('does not wait on coming back for an answer that the phone has cut off', async () => {
  await open();
  await click('Edit');
  await type('Leave on Saturday');
  onTheWay = () => new Promise(() => {});
  await putAway(true);
  onTheWay = undefined;
  await putAway(false);
  expect(saved.text).toBe('Leave on Saturday');
  expect(host.querySelector('[role="status"]')!.textContent).toBe('Saved');
  await wait(12000);
  expect(host.querySelector('.notice')).toBeNull();
});

it('knows its own words again when only the answer got lost', async () => {
  await open();
  await click('Edit');
  await type('Leave on Saturday');
  areAnswersLost = true;
  await putAway(true);
  expect(saved.text).toBe('Leave on Saturday');
  areAnswersLost = false;
  await type('Leave on Saturday at noon');
  await putAway(false);
  await wait(6000);
  expect(isReview()).toBe(false);
  expect(saved.text).toBe('Leave on Saturday at noon');
  expect(field()!.value).toBe('Leave on Saturday at noon');
});

it('knows its own words again when somebody has gone on writing before the next answer came', async () => {
  await open();
  await click('Edit');
  await type('Leave on Saturday');
  areAnswersLost = true;
  await putAway(true);
  areAnswersLost = false;
  saveAsSam('Leave on Saturday\nBring a map');
  await type('Leave on Saturday at noon');
  await putAway(false);
  await wait(6000);
  expect(isReview()).toBe(false);
  expect(saved.text).toBe('Leave on Saturday at noon\nBring a map');
  expect(field()!.value).toBe('Leave on Saturday at noon\nBring a map');
});

it('does not bring back a line that I deleted after the answer about it got lost', async () => {
  await open();
  await click('Edit');
  await type('Leave on Friday\nBring a map\nBring water');
  areAnswersLost = true;
  await putAway(true);
  expect(saved.text).toBe('Leave on Friday\nBring a map\nBring water');
  await type('Leave on Friday\nBring a map');
  await act(async () => { window.dispatchEvent(new Event('pagehide')); });
  areAnswersLost = false;
  await putAway(false);
  await wait(6000);
  expect(isReview()).toBe(false);
  expect(field()!.value).toBe('Leave on Friday\nBring a map');
  expect(saved.text).toBe('Leave on Friday\nBring a map');
});

it('asks when an answer got lost and somebody else has changed the same words since', async () => {
  await open();
  await click('Edit');
  await type('Leave on Saturday');
  areAnswersLost = true;
  await putAway(true);
  areAnswersLost = false;
  saveAsSam('Leave on Sunday');
  await type('Leave on Saturday at noon');
  await putAway(false);
  await wait(6000);
  expect(isReview()).toBe(true);
  expect(saved.text).toBe('Leave on Sunday');
  expect(field()!.value).toBe('Leave on Saturday at noon');
});

describe('half an emoji, which the database does not take', () => {
  const refuseHalves = ({ args }: Call) => {
    if (/[\p{Cs}\0]/u.test(String(args.lines))) throw new TypeError('Only whole characters');
  };

  it('is saved as "\ufffd" once, and the note is at rest afterwards', async () => {
    onTheWay = refuseHalves;
    await open();
    await click('Edit');
    await type('Order the cake \ud83c');
    await wait(6000);
    expect(saved.text).toBe('Order the cake \ufffd');
    expect(field()!.value).toBe(saved.text);
    await wait(12000);
    expect(only('document')).toHaveLength(1);
    expect(host.querySelector('[role="status"]')!.textContent).toBe('Saved');
    await type('Order the cake \ufffd 🎂');
    await wait(6000);
    expect(isReview()).toBe(false);
    expect(saved.text).toBe('Order the cake \ufffd 🎂');
  });

  it('brings no question when I go on writing behind it', async () => {
    let arrive!: () => void;
    onTheWay = async (call) => {
      refuseHalves(call);
      if (call.action === 'document') await new Promise<void>((done) => { arrive = done; });
    };
    await open();
    await click('Edit');
    await type('Order the cake \ud83c');
    await wait(6000);
    await type('Order the cake \ud83c and tea');
    onTheWay = refuseHalves;
    await act(async () => arrive());
    await wait(6000);
    expect(isReview()).toBe(false);
    expect(saved.text).toBe('Order the cake \ufffd and tea');
    expect(field()!.value).toBe(saved.text);
  });
});

it('saves a word that the keyboard has not finished yet', async () => {
  await open();
  await click('Edit');
  await compose('start');
  await type('Leave on Sat');
  await wait(6000);
  expect(saved.text).toBe('Leave on Sat');
  await type('Leave on Satur');
  await putAway(true);
  expect(saved.text).toBe('Leave on Satur');
});

it('goes on normally when the field goes in the middle of a word', async () => {
  await open();
  await click('Edit');
  await compose('start');
  await type('Leave on Saturday');
  await click('Done');
  expect(field()).toBeNull();
  saveAsSam('Leave on Saturday at noon');
  await wait(6000);
  await click('Edit');
  expect(field()!.value).toBe('Leave on Saturday at noon');
});

it('leaves the field alone until the word is finished, and then shows what others wrote', async () => {
  saved.text = 'Leave on Friday\n\nBring a map';
  await open();
  await click('Edit');
  await compose('start');
  await type('Leave on Sat\n\nBring a map');
  saveAsSam('Leave on Friday\n\nBring a map and water');
  await wait(12000);
  expect(field()!.value).toBe('Leave on Sat\n\nBring a map');
  expect(saved.text).toBe('Leave on Sat\n\nBring a map and water');
  await type('Leave on Saturday\n\nBring a map');
  await wait(6000);
  expect(field()!.value).toBe('Leave on Saturday\n\nBring a map');
  expect(saved.text).toBe('Leave on Saturday\n\nBring a map and water');
  await compose('end');
  await wait(0);
  expect(field()!.value).toBe('Leave on Saturday\n\nBring a map and water');
  expect(host.querySelector('[role="status"]')!.textContent).toBe('Saved');
  // From here on both go on as if nothing had been held back.
  await type('Leave on Saturday now\n\nBring a map and water');
  saveAsSam('Leave on Saturday\n\nBring a map and water and bread');
  await wait(6000);
  expect(isReview()).toBe(false);
  expect(saved.text).toBe('Leave on Saturday now\n\nBring a map and water and bread');
  expect(field()!.value).toBe(saved.text);
});

it('saves at every turn, also when somebody else saves shortly before each of them', async () => {
  saved.text = 'Sam:\n\nMe:';
  await open();
  await click('Edit');
  for (const turn of ['one', 'two', 'three']) {
    await type(field()!.value.replace(/Me:.*/, 'Me: ' + turn));
    saveAsSam(saved.text.replace(/Sam:.*/, 'Sam: ' + turn));
    await wait(6000);
    expect(saved.text).toBe(`Sam: ${turn}\n\nMe: ${turn}`);
    expect(field()!.value).toBe(saved.text);
  }
  expect(isReview()).toBe(false);
  expect(host.querySelector('[role="status"]')!.textContent).toBe('Saved');
});

/** Sam is faster than my next saves, this many times. */
function samIsFaster(times: number) {
  let count = 0;
  onTheWay = ({ action }) => {
    if (action === 'document' && count++ < times) saveAsSam(saved.text.replace(/Sam:.*/, 'Sam: ' + count));
  };
}

it('tries again within moments when somebody else was faster, and says "Saving" until it is done', async () => {
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  saved.text = 'Sam:\n\nMe:';
  await open();
  await click('Edit');
  await type('Sam:\n\nMe: here');
  samIsFaster(4);
  await wait(6000);
  expect(only('document')).toHaveLength(2);
  expect(host.querySelector('[role="status"]')!.textContent).toBe('Saving…');
  await wait(1500);
  expect(saved.text).toBe('Sam: 4\n\nMe: here');
  expect(only('document')).toHaveLength(5);
  expect(host.querySelector('[role="status"]')!.textContent).toBe('Saved');
});

it('takes a rest when somebody else is always faster, and goes on at the next turn', async () => {
  saved.text = 'Sam:\n\nMe:';
  await open();
  await click('Edit');
  await type('Sam:\n\nMe: here');
  samIsFaster(100);
  await wait(6000);
  await wait(5900);
  expect(only('document').length).toBeLessThan(9);
  expect(only('document').length).toBeGreaterThan(4);
  onTheWay = undefined;
  await wait(6000);
  expect(saved.text).toMatch(/Me: here$/);
});

it('closes after "Done" as soon as the words are saved, also when somebody else was faster', async () => {
  saved.text = 'Sam:\n\nMe:';
  await open();
  await click('Edit');
  await type('Sam:\n\nMe: here');
  samIsFaster(2);
  await click('Done');
  await wait(1000);
  expect(field()).toBeNull();
  expect(saved.text).toBe('Sam: 2\n\nMe: here');
  expect(host.querySelector('.paper-text')!.textContent).toBe('Sam: 2 Me: here');
});

it('keeps the same poll deadline through edits and ignores a late failed poll after Done', async () => {
  await open();
  await click('Edit');
  let failPoll!: () => void;
  onTheWay = ({ action }) => action === 'open' && new Promise((_, reject) => {
    failPoll = () => reject(new Error('Late poll failure'));
  });
  await wait(5900);
  await open();
  await wait(100);
  expect(only('open')).toHaveLength(2);
  await type('Leave on Saturday');
  await click('Done');
  await act(async () => failPoll());
  expect(only('document')).toHaveLength(1);
  expect(host.querySelector('[role="alert"]')).toBeNull();
  expect(host.querySelector('.paper-line')?.textContent).toBe('Leave on Saturday');
  expect(button('Edit')).toBeDefined();
});

it('does not let "Done" wait for a look at the server', async () => {
  await open();
  await click('Edit');
  onTheWay = ({ action }) => action === 'open' && new Promise(() => {});
  await wait(6000);
  await type('Leave on Saturday');
  await click('Done');
  expect(saved.text).toBe('Leave on Saturday');
  expect(field()).toBeNull();
});

it('looks for the connection every six seconds as long as words are not saved', async () => {
  await open();
  await click('Edit');
  await type('Leave on Saturday');
  isOnline = false;
  await wait(90000);
  isOnline = true;
  await wait(6000);
  expect(saved.text).toBe('Leave on Saturday');
  // Without words that could be saved an hour of rest costs little.
  calls = [];
  await wait(3600000);
  expect(calls.length).toBeLessThan(135);
  await type('Line\n'.repeat(400));
  calls = [];
  await wait(3600000);
  expect(calls.length).toBeLessThan(135);
});

it.each([['the words of somebody else', 0], ['a yes to mine', 1]])(
  'keeps a letter that comes between %s and the new drawing', async (_answer, turn) => {
    const press = (letter: string) => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!.call(field(), field()!.value + letter);
      field()!.dispatchEvent(new Event('input', { bubbles: true }));
    };
    for (let moment = 0; moment < 25; moment += 1) {
      saved = { revision: 1, text: 'Sam:\n\nMe:' };
      await act(async () => root.render(<SharedNote key={moment} uid="me" share={share} />));
      await click('Edit');
      await type('Sam:\n\nMe: a');
      saveAsSam('Sam: here\n\nMe:');
      let answers = 0;
      vi.mocked(fetch).mockImplementation(async (_url, init) => ({
        ok: true,
        json: async () => {
          let steps = answers++ === turn ? moment : -1;
          const go = () => { if (steps-- === 0) press('b'); else if (steps >= 0) queueMicrotask(go); };
          queueMicrotask(go);
          return answer(JSON.parse(init!.body as string));
        }
      }) as Response);
      await wait(6000);
      await wait(6000);
      expect([moment, isReview(), saved.text, field()!.value])
        .toEqual([moment, false, 'Sam: here\n\nMe: ab', 'Sam: here\n\nMe: ab']);
    }
  });

it('keeps the cursor and a selection beside their words when somebody changes two other places at once', async () => {
  saved.text = 'Sam: 0\n\nMe: a word\n\nSam: 0';
  await open();
  await click('Edit');
  const select = (from: number, to: number) => act(async () => {
    field()!.setSelectionRange(from, to);
    document.dispatchEvent(new Event('selectionchange'));
  });
  const selected = () => field()!.value.slice(field()!.selectionStart, field()!.selectionEnd);
  await select(saved.text.indexOf('word'), saved.text.indexOf('word') + 4);
  expect(selected()).toBe('word');
  saveAsSam('Sam: 100\n\nMe: a word\n\nSam: 100');
  await wait(6000);
  expect(selected()).toBe('word');
  await select(saved.text.indexOf('word') + 4, saved.text.indexOf('word') + 4);
  saveAsSam('Sam has written this\nSam: 200\n\nMe: a word\n\nSam: 200');
  await wait(6000);
  expect(field()!.value.slice(0, field()!.selectionStart)).toMatch(/a word$/);
});

it('gives the words only to the person who typed them', async () => {
  await open();
  await click('Edit');
  await type('Leave on Saturday');
  calls = [];
  // Somebody else has signed in beside this page, which does not know it yet. Both are on this note.
  pass = passOf('bob');
  await putAway(true);
  await putAway(false);
  await wait(6000);
  // Now this page belongs to somebody else as well, and the editor goes away.
  setActiveUserScopeId(null);
  await act(async () => { window.dispatchEvent(new Event('pagehide')); });
  setActiveUserScopeId('bob');
  await act(async () => { window.dispatchEvent(new Event('pagehide')); });
  await act(async () => root.render(<SharedNote key="bob" uid="bob" share={share} />));
  await click('Edit');
  await wait(12000);
  expect(field()!.value).toBe('Leave on Friday');
  expect(JSON.stringify([calls, saved, { ...localStorage }])).not.toContain('Saturday');
  expect(calls.every((call) => call.pass === passOf('bob') && call.action === 'open')).toBe(true);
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
