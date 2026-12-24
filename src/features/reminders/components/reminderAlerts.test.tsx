// @vitest-environment jsdom
import { act, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import type { ReminderItem } from '../../../domain/reminders/types';

/** A stand-in for the browser's storage, bridge and signed-in account. Nothing leaves this file. */
const fake = vi.hoisted(() => ({
  account: null as string | null,
  saved: new Map<string, unknown>(),
  reads: [] as string[],
  /** Reads of these keys wait until the promise settles, to act out a slow device. */
  slow: new Map<string, Promise<void>>(),
  bridge: null as null | ((path: string) => unknown)
}));

const savedKey = (key: string, account: string | null = fake.account) => `${account ?? 'guest'}::${key}`;

vi.mock('motion/react', () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) => children,
  m: {
    div: ({
      children,
      layout: _layout,
      initial: _initial,
      animate: _animate,
      exit: _exit,
      transition: _transition,
      ...rest
    }: React.HTMLAttributes<HTMLDivElement> & Record<string, unknown>) => <div {...rest}>{children}</div>
  }
}));

vi.mock('../../../core/storage/scope', () => ({
  getActiveUserScopeId: () => fake.account
}));

vi.mock('../../../core/storage/localStore', () => ({
  localStore: {
    async get(key: string, fallback: unknown) {
      fake.reads.push(key);
      // Like the real store, the account is fixed when the read starts.
      const scoped = savedKey(key);
      const value = fake.saved.has(scoped) ? structuredClone(fake.saved.get(scoped)) : fallback;
      await fake.slow.get(key);
      return value;
    },
    async set(key: string, value: unknown) {
      fake.saved.set(savedKey(key), structuredClone(value));
    },
    async change(key: string, _before: unknown, after: { items: unknown }) {
      fake.saved.set(savedKey(key), structuredClone(after.items));
    }
  }
}));

vi.mock('../../../core/bridge/localBridge', () => ({
  localBridgeFetch: async (path: string) => (fake.bridge ? fake.bridge(path) : null)
}));

import { AlertToastStack } from './AlertToastStack';
import { AlertsControls, DesktopAlertsHelp } from './AlertsControls';
import { ReminderAlertsProvider } from './ReminderAlertsContext';

class FakeNotification {
  static permission: NotificationPermission = 'default';
  static requestPermission = vi.fn(async () => FakeNotification.permission);
  static made: FakeNotification[] = [];
  onclick: (() => void) | null = null;
  onclose: (() => void) | null = null;
  constructor(
    public title: string,
    public options: NotificationOptions = {}
  ) {
    FakeNotification.made.push(this);
  }
  close() {
    this.onclose?.();
  }
}

type Permission = NotificationPermission | 'unsupported';

function setBrowserPermission(permission: Permission) {
  if (permission === 'unsupported') {
    Reflect.deleteProperty(window, 'Notification');
    return;
  }
  FakeNotification.permission = permission;
  Object.defineProperty(window, 'Notification', { configurable: true, writable: true, value: FakeNotification });
}

// Sunday May 10, 2026.
const at = (hour: number, minute: number, second = 0) => new Date(2026, 4, 10, hour, minute, second);
const MEETING_KEY = 'meeting:2026-05-10:09:30';

function makeReminder(overrides: Partial<ReminderItem> = {}): ReminderItem {
  return {
    id: 'meeting',
    title: 'Team meeting',
    tag: 'Today',
    completed: false,
    createdAt: at(7, 0).getTime(),
    subReminders: [],
    schedule: { date: '2026-05-10', time: '09:30', repeat: 'none' },
    ...overrides
  };
}

function saveReminders(list: ReminderItem[], account: string | null = fake.account) {
  fake.saved.set(savedKey(STORAGE_KEYS.REMINDERS, account), list);
}

const readSaved = <T,>(key: string, account: string | null = fake.account) =>
  fake.saved.get(savedKey(key, account)) as T | undefined;

/** Lets every pending read, save and screen update finish. */
async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function passTime(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function announce(name: string) {
  await act(async () => {
    window.dispatchEvent(new CustomEvent(name));
  });
  await settle();
}

function HeaderControls() {
  const [helpOpen, setHelpOpen] = useState(false);
  return (
    <div>
      <AlertsControls helpOpen={helpOpen} onToggleHelp={() => setHelpOpen((open) => !open)} />
      {helpOpen && <DesktopAlertsHelp onClose={() => setHelpOpen(false)} />}
    </div>
  );
}

const onOpenReminders = vi.fn();
let root: Root | null = null;

async function openApp() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(
      <ReminderAlertsProvider onOpenReminders={onOpenReminders}>
        <AlertToastStack onOpenReminders={onOpenReminders} />
        <HeaderControls />
      </ReminderAlertsProvider>
    );
  });
  await settle();
}

async function closeApp() {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
}

const cardTitles = () =>
  Array.from(document.querySelectorAll('.alert-toast-card:not(.alert-toast-summary) .truncate')).map(
    (el) => el.textContent
  );
const summaryText = () =>
  document.querySelector('.alert-toast-summary span')?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
const findButton = (text: string, within: ParentNode = document) =>
  Array.from(within.querySelectorAll('button')).find((b) => b.textContent?.trim() === text) ?? null;
const cardFor = (title: string) =>
  Array.from(document.querySelectorAll('.alert-toast-card:not(.alert-toast-summary)')).find((el) =>
    el.textContent?.includes(title)
  ) ?? document.createElement('div');
const helpNote = () => document.querySelector('[role="note"]');
const spokenText = () => document.querySelector('[role="status"]')?.textContent ?? '';

async function click(button: Element | null) {
  expect(button).not.toBeNull();
  await act(async () => {
    (button as HTMLElement).click();
  });
  await settle();
}

let tabHidden = false;

async function setTabHidden(hidden: boolean) {
  tabHidden = hidden;
  await act(async () => {
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await settle();
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.setSystemTime(at(9, 31));
  fake.account = null;
  fake.saved.clear();
  fake.reads.length = 0;
  fake.slow.clear();
  fake.bridge = null;
  FakeNotification.made.length = 0;
  FakeNotification.requestPermission.mockClear();
  FakeNotification.requestPermission.mockImplementation(async () => FakeNotification.permission);
  onOpenReminders.mockClear();
  tabHidden = false;
  Object.defineProperty(document, 'hidden', { configurable: true, get: () => tabHidden });
  setBrowserPermission('denied');
});

afterEach(async () => {
  await closeApp();
  vi.restoreAllMocks();
  vi.useRealTimers();
  Reflect.deleteProperty(document, 'hidden');
  Reflect.deleteProperty(window, 'Notification');
});

describe('reminder alerts inside the app', () => {
  it.each<Permission>(['denied', 'default', 'unsupported'])(
    'shows the alert card when browser alerts are %s',
    async (permission) => {
      setBrowserPermission(permission);
      saveReminders([makeReminder()]);

      await openApp();

      expect(cardTitles()).toEqual(['Team meeting']);
      expect(FakeNotification.made).toHaveLength(0);
      expect(FakeNotification.requestPermission).not.toHaveBeenCalled();
      expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toEqual([MEETING_KEY]);
    }
  );

  it('also sends a desktop alert when the browser allows it', async () => {
    setBrowserPermission('granted');
    saveReminders([makeReminder()]);

    await openApp();

    expect(cardTitles()).toEqual(['Team meeting']);
    expect(FakeNotification.made).toHaveLength(1);
    expect(FakeNotification.made[0].title).toContain('Team meeting');
    expect(FakeNotification.made[0].options.tag).toBe(MEETING_KEY);
  });

  it('keeps a desktop alert and its card in step', async () => {
    setBrowserPermission('granted');
    saveReminders([
      makeReminder(),
      makeReminder({ id: 'rent', title: 'Pay rent' }),
      makeReminder({ id: 'call', title: 'Call the bank' })
    ]);
    await openApp();
    expect(cardTitles()).toEqual(['Call the bank', 'Pay rent', 'Team meeting']);
    const [meeting, rent, call] = FakeNotification.made;
    const closeMeeting = vi.spyOn(meeting, 'close');

    // Dismissing a card closes its desktop alert.
    await click(findButton('Got it', cardFor('Team meeting')));
    expect(closeMeeting).toHaveBeenCalledTimes(1);
    expect(cardTitles()).toEqual(['Call the bank', 'Pay rent']);

    // Clicking a desktop alert brings the app forward, opens Reminders and clears its card.
    const focusWindow = vi.spyOn(window, 'focus').mockImplementation(() => {});
    await act(async () => rent.onclick?.());
    await settle();
    expect(focusWindow).toHaveBeenCalledTimes(1);
    expect(onOpenReminders).toHaveBeenCalledTimes(1);
    expect(cardTitles()).toEqual(['Call the bank']);

    // When the person closes a desktop alert, its card goes too.
    await act(async () => call.onclose?.());
    await settle();
    expect(cardTitles()).toEqual([]);
  });

  it('closes every desktop alert on Clear all', async () => {
    setBrowserPermission('granted');
    saveReminders([makeReminder(), makeReminder({ id: 'rent', title: 'Pay rent' })]);
    await openApp();
    const closes = FakeNotification.made.map((made) => vi.spyOn(made, 'close'));
    expect(closes).toHaveLength(2);

    await click(findButton('Clear all'));

    expect(closes.map((close) => close.mock.calls.length)).toEqual([1, 1]);
    expect(cardTitles()).toEqual([]);
  });

  it('alerts at the due time while the app stays open, with browser alerts blocked', async () => {
    vi.setSystemTime(at(9, 29, 55));
    saveReminders([makeReminder()]);

    await openApp();
    expect(cardTitles()).toEqual([]);

    await passTime(10_000);
    expect(cardTitles()).toEqual(['Team meeting']);
  });

  it('stays silent while muted and catches up when alerts are turned back on', async () => {
    fake.saved.set(savedKey(STORAGE_KEYS.ALERTS_ENABLED), false);
    saveReminders([makeReminder()]);

    await openApp();
    await passTime(30_000);
    expect(cardTitles()).toEqual([]);
    expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toBeUndefined();

    await click(findButton('Alerts Muted'));
    expect(findButton('Alerts On')).not.toBeNull();
    expect(readSaved(STORAGE_KEYS.ALERTS_ENABLED)).toBe(true);
    expect(cardTitles()).toEqual(['Team meeting']);
  });

  it('shows nothing new once muted, and still tidies a card that is on screen', async () => {
    const bank = makeReminder({
      id: 'call',
      title: 'Call the bank',
      schedule: { date: '2026-05-10', time: '09:45', repeat: 'none' }
    });
    saveReminders([makeReminder(), bank]);
    await openApp();
    expect(cardTitles()).toEqual(['Team meeting']);

    // Muting leaves the card that is already showing.
    await click(findButton('Alerts On'));
    await passTime(20 * 60_000);
    expect(cardTitles()).toEqual(['Team meeting']);
    expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toEqual([MEETING_KEY]);

    saveReminders([makeReminder({ completed: true }), bank]);
    await announce('playground:reminders-updated');
    expect(cardTitles()).toEqual([]);
  });

  it('never shows the same alert twice, even after the page is opened again', async () => {
    saveReminders([makeReminder()]);
    await openApp();
    expect(cardTitles()).toEqual(['Team meeting']);

    await announce('playground:reminders-updated');
    await passTime(30_000);
    expect(cardTitles()).toEqual(['Team meeting']);

    await click(findButton('Got it'));
    await passTime(30_000);
    expect(cardTitles()).toEqual([]);

    await closeApp();
    await openApp();
    await passTime(30_000);
    expect(cardTitles()).toEqual([]);
  });

  it('does not repeat an alert that another tab already showed', async () => {
    vi.setSystemTime(at(9, 29, 55));
    saveReminders([makeReminder()]);
    await openApp();

    // The other tab alerts first and saves that it did.
    fake.saved.set(savedKey(STORAGE_KEYS.NOTIFIED_KEYS), [MEETING_KEY]);
    await passTime(20_000);

    expect(cardTitles()).toEqual([]);
  });

  it('brings a snoozed alert back after 15 minutes, with browser alerts blocked', async () => {
    saveReminders([makeReminder()]);
    await openApp();

    await click(findButton('15m'));
    expect(cardTitles()).toEqual([]);
    expect(readSaved<unknown[]>(STORAGE_KEYS.SNOOZED_ALERTS)).toHaveLength(1);

    await passTime(14 * 60_000);
    expect(cardTitles()).toEqual([]);

    await passTime(60_000 + 10_000);
    expect(cardTitles()).toEqual(['Team meeting']);
    expect(readSaved(STORAGE_KEYS.SNOOZED_ALERTS)).toEqual([]);
  });

  it('counts a snooze from the click, even when the device is slow to answer', async () => {
    let finishRead = () => {};
    saveReminders([makeReminder()]);
    await openApp();

    fake.slow.set(STORAGE_KEYS.SNOOZED_ALERTS, new Promise<void>((resolve) => { finishRead = resolve; }));
    const clickedAt = Date.now();
    await click(findButton('15m'));
    await passTime(5 * 60_000);
    finishRead();
    fake.slow.clear();
    await settle();

    expect(readSaved(STORAGE_KEYS.SNOOZED_ALERTS)).toEqual([
      { reminderId: 'meeting', wakeAt: clickedAt + 15 * 60_000 }
    ]);
  });

  it('takes the card down when its reminder is completed', async () => {
    saveReminders([makeReminder()]);
    await openApp();
    expect(cardTitles()).toEqual(['Team meeting']);

    saveReminders([makeReminder({ completed: true })]);
    await announce('playground:reminders-updated');
    expect(cardTitles()).toEqual([]);
  });

  it('takes the card down when the last reminder is deleted', async () => {
    saveReminders([makeReminder()]);
    await openApp();
    expect(cardTitles()).toEqual(['Team meeting']);

    saveReminders([]);
    await announce('playground:reminders-updated');
    expect(cardTitles()).toEqual([]);
  });

  it('counts the alerts that do not fit instead of dropping them', async () => {
    saveReminders(
      Array.from({ length: 6 }, (_, i) => makeReminder({ id: `r${i}`, title: `Task ${i}` }))
    );
    await openApp();

    expect(cardTitles()).toEqual(['Task 5', 'Task 4', 'Task 3', 'Task 2']);
    expect(summaryText()).toBe('6 reminders due · newest 4 shown');

    // Clearing one card lets the next one that was waiting show.
    await click(findButton('Got it'));
    expect(cardTitles()).toEqual(['Task 4', 'Task 3', 'Task 2', 'Task 1']);
    expect(summaryText()).toBe('5 reminders due · newest 4 shown');

    await click(findButton('Clear all'));
    expect(cardTitles()).toEqual([]);
    expect(summaryText()).toBeNull();

    await passTime(30_000);
    expect(cardTitles()).toEqual([]);
  });

  it('shows no counter line for a single alert', async () => {
    saveReminders([makeReminder()]);
    await openApp();
    expect(summaryText()).toBeNull();
    expect(findButton('Clear all')).toBeNull();
  });

  it('opens Reminders from the card', async () => {
    saveReminders([makeReminder()]);
    await openApp();

    await click(findButton('View'));
    expect(onOpenReminders).toHaveBeenCalledTimes(1);
    expect(cardTitles()).toEqual([]);
  });

  it('tells screen readers about each new alert', async () => {
    vi.setSystemTime(at(9, 29, 55));
    saveReminders([
      makeReminder(),
      makeReminder({ id: 'call', title: 'Call the bank', schedule: { date: '2026-05-10', time: '09:45', repeat: 'none' } }),
      makeReminder({ id: 'mail', title: 'Post the letter', schedule: { date: '2026-05-10', time: '09:45', repeat: 'none' } })
    ]);
    await openApp();
    expect(spokenText()).toBe('');

    await passTime(10_000);
    expect(spokenText()).toBe('Reminder due: Team meeting');

    await passTime(15 * 60_000);
    expect(spokenText()).toBe('2 reminders due. Latest: Post the letter');
  });

  it('reads out an alert again when the same words come twice in a row', async () => {
    const spoken = () => document.querySelector('[role="status"] span');
    await openApp();

    await click(findButton('Test Alert'));
    const first = spoken();
    expect(first?.textContent).toBe('Reminder due: Prepare project demo');

    await passTime(1000);
    await click(findButton('Test Alert'));
    expect(cardTitles()).toHaveLength(2);
    expect(spoken()?.textContent).toBe('Reminder due: Prepare project demo');
    // A fresh element, because screen readers stay silent when nothing in the page changes.
    expect(spoken()).not.toBe(first);

    // Clearing one card is not news.
    const second = spoken();
    await click(findButton('Got it'));
    expect(spoken()).toBe(second);

    // With no cards left, the old words are not left lying in the page.
    await click(findButton('Got it'));
    expect(spokenText()).toBe('');
  });
});

describe('reminder alerts and accounts', () => {
  it('does not carry alerts over to another account', async () => {
    saveReminders([makeReminder()]);
    await openApp();
    expect(cardTitles()).toEqual(['Team meeting']);

    fake.account = 'ann';
    saveReminders([makeReminder({ id: 'rent', title: 'Pay rent' })]);
    await announce('playground:storage-scope-changed');

    expect(cardTitles()).toEqual(['Pay rent']);
    expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toEqual(['rent:2026-05-10:09:30']);
    expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS, null)).toEqual([MEETING_KEY]);
  });

  it('clears the cards when someone signs out to an empty workspace', async () => {
    fake.account = 'ann';
    saveReminders([makeReminder()]);
    await openApp();
    expect(cardTitles()).toEqual(['Team meeting']);

    fake.account = null;
    await announce('playground:storage-scope-changed');

    expect(cardTitles()).toEqual([]);
    expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toBeUndefined();
  });

  it('clears a card even when the next workspace has a reminder with the same id', async () => {
    fake.account = 'ann';
    saveReminders([makeReminder({ title: "Ann's private meeting" })]);
    // The guest workspace holds its own copy, and it already alerted there.
    saveReminders([makeReminder({ title: 'Guest copy' })], null);
    fake.saved.set(savedKey(STORAGE_KEYS.NOTIFIED_KEYS, null), [MEETING_KEY]);
    await openApp();
    expect(cardTitles()).toEqual(["Ann's private meeting"]);

    fake.account = null;
    await announce('playground:storage-scope-changed');

    expect(cardTitles()).toEqual([]);
  });

  it('keeps the cards when the same account only receives fresh data', async () => {
    fake.account = 'ann';
    saveReminders([makeReminder()]);
    await openApp();

    // The same event also fires after a download or a change in another tab.
    await announce('playground:storage-scope-changed');
    expect(cardTitles()).toEqual(['Team meeting']);
  });

  it('throws away data that was still loading for the previous account', async () => {
    let finishRead = () => {};
    saveReminders([makeReminder()]);
    await openApp();
    await click(findButton('Got it'));
    fake.saved.delete(savedKey(STORAGE_KEYS.NOTIFIED_KEYS));

    // A check starts for the guest workspace and its read is slow.
    fake.slow.set(STORAGE_KEYS.REMINDERS, new Promise<void>((resolve) => { finishRead = resolve; }));
    await announce('playground:reminders-updated');

    // Before it finishes, Ann signs in. She has no reminders.
    fake.account = 'ann';
    await announce('playground:storage-scope-changed');
    finishRead();
    fake.slow.clear();
    await settle();

    expect(cardTitles()).toEqual([]);
    expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toBeUndefined();
  });

  it('waits for the mute setting before it alerts', async () => {
    let finishRead = () => {};
    fake.saved.set(savedKey(STORAGE_KEYS.ALERTS_ENABLED), false);
    fake.slow.set(STORAGE_KEYS.ALERTS_ENABLED, new Promise<void>((resolve) => { finishRead = resolve; }));
    saveReminders([makeReminder()]);
    await openApp();

    // Something asks for a check while the setting is still loading.
    await announce('playground:reminders-updated');
    await passTime(10_000);
    expect(cardTitles()).toEqual([]);

    finishRead();
    fake.slow.clear();
    await settle();
    expect(findButton('Alerts Muted')).not.toBeNull();
    expect(cardTitles()).toEqual([]);
  });

  it('applies the mute setting of the account that just signed in', async () => {
    saveReminders([makeReminder()]);
    await openApp();
    await click(findButton('Got it'));

    fake.account = 'ann';
    fake.saved.set(savedKey(STORAGE_KEYS.ALERTS_ENABLED), false);
    saveReminders([makeReminder({ id: 'rent', title: 'Pay rent' })]);
    await announce('playground:storage-scope-changed');
    await passTime(30_000);

    expect(findButton('Alerts Muted')).not.toBeNull();
    expect(cardTitles()).toEqual([]);
  });

  it('stays quiet for a muted account whose data arrives after the app opened', async () => {
    fake.account = 'ann';
    await openApp();
    expect(findButton('Alerts On')).not.toBeNull();

    // Ann's reminders and her mute setting arrive together. No page has been told yet.
    fake.saved.set(savedKey(STORAGE_KEYS.ALERTS_ENABLED), false);
    saveReminders([makeReminder()]);
    await passTime(10_000);

    expect(cardTitles()).toEqual([]);
    expect(FakeNotification.made).toHaveLength(0);
    expect(findButton('Alerts Muted')).not.toBeNull();
    expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toBeUndefined();
  });

  it('alerts an account that is not muted as soon as its data arrives', async () => {
    fake.account = 'ann';
    await openApp();
    expect(cardTitles()).toEqual([]);

    saveReminders([makeReminder()]);
    await passTime(10_000);

    expect(cardTitles()).toEqual(['Team meeting']);
    expect(findButton('Alerts On')).not.toBeNull();
  });
});

describe('reminder alerts and hidden tabs', () => {
  it('stops reading storage in a hidden tab that cannot alert, and checks as soon as it is shown', async () => {
    vi.setSystemTime(at(9, 29, 55));
    saveReminders([makeReminder()]);
    await openApp();

    await setTabHidden(true);
    fake.reads.length = 0;
    await passTime(60_000);
    expect(fake.reads).toEqual([]);
    expect(cardTitles()).toEqual([]);

    await setTabHidden(false);
    expect(cardTitles()).toEqual(['Team meeting']);
  });

  it('keeps checking in a hidden tab when desktop alerts are allowed', async () => {
    setBrowserPermission('granted');
    vi.setSystemTime(at(9, 29, 55));
    saveReminders([makeReminder()]);
    await openApp();

    await setTabHidden(true);
    await passTime(10_000);

    expect(FakeNotification.made).toHaveLength(1);
  });

  it('rings in a hidden tab for a reminder that another tab just added, and at the new time for one it moved', async () => {
    setBrowserPermission('granted');
    vi.setSystemTime(at(9, 29, 55));
    const rent = makeReminder({ id: 'rent', title: 'Pay rent' });
    saveReminders([rent]);
    await openApp();
    await setTabHidden(true);

    const moved = { ...rent, schedule: { ...rent.schedule!, time: '09:35' } };
    saveReminders([makeReminder(), moved]);
    const rung = () => FakeNotification.made.map(({ options }) => options.tag);
    await passTime(10_000);
    expect(rung()).toEqual([MEETING_KEY]);
    await passTime(5 * 60_000);
    expect(rung()).toEqual([MEETING_KEY, 'rent:2026-05-10:09:35']);
  });

  it('does not read storage while muted with nothing on screen', async () => {
    fake.saved.set(savedKey(STORAGE_KEYS.ALERTS_ENABLED), false);
    saveReminders([makeReminder()]);
    await openApp();

    fake.reads.length = 0;
    await passTime(60_000);
    expect(fake.reads).toEqual([]);
  });
});

describe('reminder alerts and the Mac helper', () => {
  it('skips alerts the helper already showed while the app was closed', async () => {
    fake.bridge = (path) => {
      if (path === '/api/health') return { ok: true, json: async () => ({ ok: true }) };
      if (path === '/api/reminders') return { ok: true, json: async () => ({ notifiedKeys: [MEETING_KEY] }) };
      return null;
    };
    saveReminders([makeReminder(), makeReminder({ id: 'rent', title: 'Pay rent' })]);

    await openApp();

    expect(findButton('Mac Alerts On')).not.toBeNull();
    expect(cardTitles()).toEqual(['Pay rent']);
    expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toEqual([MEETING_KEY, 'rent:2026-05-10:09:30']);
  });

  it('waits a moment for a slow helper so its alerts are not repeated', async () => {
    let answer = () => {};
    const slowAnswer = new Promise<void>((resolve) => { answer = resolve; });
    fake.bridge = (path) =>
      path === '/api/reminders'
        ? slowAnswer.then(() => ({ ok: true, json: async () => ({ notifiedKeys: [MEETING_KEY] }) }))
        : null;
    saveReminders([makeReminder(), makeReminder({ id: 'rent', title: 'Pay rent' })]);

    await openApp();
    await passTime(500);
    expect(cardTitles()).toEqual([]);

    answer();
    await settle();
    expect(cardTitles()).toEqual(['Pay rent']);
  });

  it('stops waiting for a helper that never answers', async () => {
    fake.bridge = () => new Promise(() => {});
    saveReminders([makeReminder()]);

    await openApp();
    expect(cardTitles()).toEqual([]);

    await passTime(1500);
    expect(cardTitles()).toEqual(['Team meeting']);
  });

  it('still alerts when the helper cannot be reached', async () => {
    fake.bridge = () => {
      throw new Error('offline');
    };
    saveReminders([makeReminder()]);

    await openApp();

    expect(cardTitles()).toEqual(['Team meeting']);
  });
});

describe('alert buttons in the Reminders header', () => {
  it.each<Permission>(['denied', 'default', 'unsupported', 'granted'])(
    'gives a mute button when browser alerts are %s',
    async (permission) => {
      setBrowserPermission(permission);
      await openApp();

      const on = findButton('Alerts On');
      expect(on?.getAttribute('aria-pressed')).toBe('true');

      await click(on);
      expect(findButton('Alerts Muted')?.getAttribute('aria-pressed')).toBe('false');
      expect(readSaved(STORAGE_KEYS.ALERTS_ENABLED)).toBe(false);
    }
  );

  it('explains how to unblock desktop alerts', async () => {
    await openApp();

    const blocked = findButton('Desktop Alerts Blocked');
    expect(blocked?.getAttribute('aria-expanded')).toBe('false');
    expect(helpNote()).toBeNull();

    await click(blocked);
    expect(blocked?.getAttribute('aria-expanded')).toBe('true');
    expect(helpNote()?.id).toBe(blocked?.getAttribute('aria-controls'));
    expect(helpNote()?.textContent).toContain('You still get alerts here in the app');
    expect(helpNote()?.textContent).toContain('set Notifications to Allow');
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();

    await click(helpNote()!.querySelector('button[aria-label="Close desktop alerts help"]'));
    expect(helpNote()).toBeNull();
  });

  it('removes the help once the person unblocks desktop alerts', async () => {
    await openApp();
    await click(findButton('Desktop Alerts Blocked'));
    expect(helpNote()).not.toBeNull();

    setBrowserPermission('granted');
    await passTime(10_000);

    expect(helpNote()).toBeNull();
    expect(findButton('Desktop Alerts Blocked')).toBeNull();
  });

  it('asks the browser only when the person clicks Enable Desktop Alerts', async () => {
    setBrowserPermission('default');
    vi.setSystemTime(at(9, 29, 55));
    saveReminders([makeReminder()]);
    await openApp();
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();

    FakeNotification.requestPermission.mockImplementation(async () => {
      FakeNotification.permission = 'granted';
      return 'granted';
    });
    await click(findButton('Enable Desktop Alerts'));

    expect(FakeNotification.requestPermission).toHaveBeenCalledTimes(1);
    expect(findButton('Enable Desktop Alerts')).toBeNull();
    expect(findButton('Alerts On')).not.toBeNull();

    await passTime(10_000);
    expect(cardTitles()).toEqual(['Team meeting']);
    expect(FakeNotification.made).toHaveLength(1);
  });

  it('shows the blocked button when the person says no to the browser', async () => {
    setBrowserPermission('default');
    await openApp();

    FakeNotification.requestPermission.mockImplementation(async () => {
      FakeNotification.permission = 'denied';
      return 'denied';
    });
    await click(findButton('Enable Desktop Alerts'));

    expect(findButton('Enable Desktop Alerts')).toBeNull();
    expect(findButton('Desktop Alerts Blocked')).not.toBeNull();
    expect(findButton('Alerts On')).not.toBeNull();
  });

  it('offers no desktop button where the browser has no desktop alerts', async () => {
    setBrowserPermission('unsupported');
    await openApp();

    expect(findButton('Enable Desktop Alerts')).toBeNull();
    expect(findButton('Desktop Alerts Blocked')).toBeNull();
  });

  it('hides the desktop button while alerts are muted', async () => {
    await openApp();
    await click(findButton('Alerts On'));

    expect(findButton('Desktop Alerts Blocked')).toBeNull();
  });

  it('previews an alert without marking a real one as shown', async () => {
    await openApp();
    await click(findButton('Test Alert'));

    expect(cardTitles()).toEqual(['Prepare project demo']);
    expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toBeUndefined();
    expect(FakeNotification.made).toHaveLength(0);
  });

  it('does not let a slow settings read undo a click on mute', async () => {
    let finishRead = () => {};
    fake.slow.set(STORAGE_KEYS.ALERTS_ENABLED, new Promise<void>((resolve) => { finishRead = resolve; }));
    saveReminders([makeReminder()]);
    await openApp();

    await click(findButton('Alerts On'));
    finishRead();
    fake.slow.clear();
    await settle();
    await passTime(30_000);

    expect(findButton('Alerts Muted')).not.toBeNull();
    expect(cardTitles()).toEqual([]);
  });

  it('does not let a check that was already reading undo a click on mute', async () => {
    let finishRead = () => {};
    await openApp();

    // A check starts for a reminder that is due, and its read is slow.
    saveReminders([makeReminder()]);
    fake.slow.set(STORAGE_KEYS.ALERTS_ENABLED, new Promise<void>((resolve) => { finishRead = resolve; }));
    await announce('playground:reminders-updated');
    expect(cardTitles()).toEqual([]);

    // The person mutes before that read comes back with the older setting.
    await click(findButton('Alerts On'));
    finishRead();
    fake.slow.clear();
    await settle();
    await passTime(30_000);

    expect(findButton('Alerts Muted')).not.toBeNull();
    expect(readSaved(STORAGE_KEYS.ALERTS_ENABLED)).toBe(false);
    expect(cardTitles()).toEqual([]);
  });

  it('does not let a check that was already reading undo turning alerts back on', async () => {
    let finishRead = () => {};
    fake.saved.set(savedKey(STORAGE_KEYS.ALERTS_ENABLED), false);
    saveReminders([makeReminder()]);
    await openApp();
    await click(findButton('Test Alert'));

    // With a card on screen a muted app still checks. This check reads the older "muted".
    fake.slow.set(STORAGE_KEYS.ALERTS_ENABLED, new Promise<void>((resolve) => { finishRead = resolve; }));
    await announce('playground:reminders-updated');
    await click(findButton('Alerts Muted'));
    finishRead();
    fake.slow.clear();
    await settle();

    expect(findButton('Alerts On')).not.toBeNull();
    expect(readSaved(STORAGE_KEYS.ALERTS_ENABLED)).toBe(true);
    expect(cardTitles()).toContain('Team meeting');
  });
});
