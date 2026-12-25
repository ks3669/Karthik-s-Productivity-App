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
  /** Nothing can be saved, as on a device that is full. */
  isFull: false,
  bridge: null as null | ((path: string) => unknown),
  /** What the app told the Mac helper. */
  sent: [] as string[]
}));

const savedKey = (key: string, account: string | null = fake.account) => `${account ?? 'guest'}::${key}`;

vi.mock('../../../core/storage/scope', () => ({
  getActiveUserScopeId: () => fake.account,
  onAccountLeft: () => {}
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
      if (fake.isFull) throw new Error('full');
      fake.saved.set(savedKey(key), structuredClone(value));
    },
    async change(key: string, _before: unknown, after: { items: unknown }) {
      if (fake.isFull) throw new Error('full');
      fake.saved.set(savedKey(key), structuredClone(after.items));
    }
  }
}));

vi.mock('../../../core/bridge/localBridge', () => ({
  localBridgeFetch: async (path: string, init?: RequestInit) => {
    fake.sent.push(`${init?.method ?? 'GET'} ${path}`);
    return fake.bridge ? fake.bridge(path) : null;
  }
}));

import { consumePendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import { Said } from '../../../core/ui/Said';
import { theWord } from '../../../core/ui/useSay';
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
  await showApp();
}

async function showApp() {
  await act(async () => {
    root!.render(
      // Another person gets a page of their own, as in `VaultBoundary`.
      <ReminderAlertsProvider key={fake.account ?? 'guest'} onOpenReminders={onOpenReminders}>
        <AlertToastStack onOpenReminders={onOpenReminders} />
        <HeaderControls />
        <input aria-label="A note" />
        <Said />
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
  Array.from(document.querySelectorAll('.alert-toast-card .alert-toast-title')).map((el) => el.textContent);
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
  fake.isFull = false;
  fake.bridge = null;
  fake.sent.length = 0;
  theWord.clear();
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

    await click(findButton('Alerts muted'));
    expect(findButton('Alerts on')).not.toBeNull();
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
    await click(findButton('Alerts on'));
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

    await click(findButton('Later'));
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
    await click(findButton('Later'));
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

    await click(findButton('Test alert'));
    const first = spoken();
    expect(first?.textContent).toBe('Reminder due: Prepare project demo');

    await passTime(1000);
    await click(findButton('Test alert'));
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
    expect(cardTitles()).toEqual([]);

    await showApp();
    expect(cardTitles()).toEqual(['Pay rent']);
    expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toEqual(['rent:2026-05-10:09:30']);
    expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS, null)).toEqual([MEETING_KEY]);
  });

  it.each([['ann', null], [null, 'ann'], ['bob', 'ann']])(
    'leaves what is due to the page of the next person (%s, then %s)', async (first, next) => {
      setBrowserPermission('granted');
      fake.account = first;
      await openApp();

      // The storage changes first. Their page comes when everything has arrived, which can take a while.
      fake.account = next;
      await announce('playground:storage-scope-changed');
      saveReminders([makeReminder({ id: 'mom', title: 'Call mom' })]);
      await announce('playground:storage-scope-changed');
      await announce('playground:reminders-updated');
      await announce('focus');
      await passTime(30_000);
      expect(cardTitles()).toEqual([]);
      expect(FakeNotification.made).toHaveLength(0);
      expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toBeUndefined();

      await showApp();
      expect(cardTitles()).toEqual(['Call mom']);
      expect(FakeNotification.made).toHaveLength(1);
      expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toEqual(['mom:2026-05-10:09:30']);
    }
  );

  it('goes on for the person who stays when signing in did not work', async () => {
    await openApp();
    fake.account = 'ann';
    await announce('playground:storage-scope-changed');
    fake.account = null;
    saveReminders([makeReminder()]);
    await announce('playground:storage-scope-changed');
    expect(cardTitles()).toEqual(['Team meeting']);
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
    expect(findButton('Alerts muted')).not.toBeNull();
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
    await showApp();
    await passTime(30_000);

    expect(findButton('Alerts muted')).not.toBeNull();
    expect(cardTitles()).toEqual([]);
  });

  it('stays quiet for a muted account whose data arrives after the app opened', async () => {
    fake.account = 'ann';
    await openApp();
    expect(findButton('Alerts on')).not.toBeNull();

    // Ann's reminders and her mute setting arrive together. No page has been told yet.
    fake.saved.set(savedKey(STORAGE_KEYS.ALERTS_ENABLED), false);
    saveReminders([makeReminder()]);
    await passTime(10_000);

    expect(cardTitles()).toEqual([]);
    expect(FakeNotification.made).toHaveLength(0);
    expect(findButton('Alerts muted')).not.toBeNull();
    expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toBeUndefined();
  });

  it('alerts an account that is not muted as soon as its data arrives', async () => {
    fake.account = 'ann';
    await openApp();
    expect(cardTitles()).toEqual([]);

    saveReminders([makeReminder()]);
    await passTime(10_000);

    expect(cardTitles()).toEqual(['Team meeting']);
    expect(findButton('Alerts on')).not.toBeNull();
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

    expect(findButton('Mac alerts on')).not.toBeNull();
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

      const on = findButton('Alerts on');
      expect(on?.getAttribute('aria-pressed')).toBe('true');

      await click(on);
      expect(findButton('Alerts muted')?.getAttribute('aria-pressed')).toBe('false');
      expect(readSaved(STORAGE_KEYS.ALERTS_ENABLED)).toBe(false);
    }
  );

  it('explains how to unblock desktop alerts', async () => {
    await openApp();

    const blocked = findButton('Desktop alerts blocked');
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
    await click(findButton('Desktop alerts blocked'));
    expect(helpNote()).not.toBeNull();

    setBrowserPermission('granted');
    await passTime(10_000);

    expect(helpNote()).toBeNull();
    expect(findButton('Desktop alerts blocked')).toBeNull();
  });

  it('asks the browser only when the person clicks Enable desktop alerts', async () => {
    setBrowserPermission('default');
    vi.setSystemTime(at(9, 29, 55));
    saveReminders([makeReminder()]);
    await openApp();
    expect(FakeNotification.requestPermission).not.toHaveBeenCalled();

    FakeNotification.requestPermission.mockImplementation(async () => {
      FakeNotification.permission = 'granted';
      return 'granted';
    });
    await click(findButton('Enable desktop alerts'));

    expect(FakeNotification.requestPermission).toHaveBeenCalledTimes(1);
    expect(findButton('Enable desktop alerts')).toBeNull();
    expect(findButton('Alerts on')).not.toBeNull();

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
    await click(findButton('Enable desktop alerts'));

    expect(findButton('Enable desktop alerts')).toBeNull();
    expect(findButton('Desktop alerts blocked')).not.toBeNull();
    expect(findButton('Alerts on')).not.toBeNull();
  });

  it('offers no desktop button where the browser has no desktop alerts', async () => {
    setBrowserPermission('unsupported');
    await openApp();

    expect(findButton('Enable desktop alerts')).toBeNull();
    expect(findButton('Desktop alerts blocked')).toBeNull();
  });

  it('hides the desktop button while alerts are muted', async () => {
    await openApp();
    await click(findButton('Alerts on'));

    expect(findButton('Desktop alerts blocked')).toBeNull();
  });

  it('previews an alert without marking a real one as shown', async () => {
    await openApp();
    await click(findButton('Test alert'));

    expect(cardTitles()).toEqual(['Prepare project demo']);
    expect(readSaved(STORAGE_KEYS.NOTIFIED_KEYS)).toBeUndefined();
    expect(FakeNotification.made).toHaveLength(0);
  });

  it('does not let a slow settings read undo a click on mute', async () => {
    let finishRead = () => {};
    fake.slow.set(STORAGE_KEYS.ALERTS_ENABLED, new Promise<void>((resolve) => { finishRead = resolve; }));
    saveReminders([makeReminder()]);
    await openApp();

    await click(findButton('Alerts on'));
    finishRead();
    fake.slow.clear();
    await settle();
    await passTime(30_000);

    expect(findButton('Alerts muted')).not.toBeNull();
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
    await click(findButton('Alerts on'));
    finishRead();
    fake.slow.clear();
    await settle();
    await passTime(30_000);

    expect(findButton('Alerts muted')).not.toBeNull();
    expect(readSaved(STORAGE_KEYS.ALERTS_ENABLED)).toBe(false);
    expect(cardTitles()).toEqual([]);
  });

  it('does not let a check that was already reading undo turning alerts back on', async () => {
    let finishRead = () => {};
    fake.saved.set(savedKey(STORAGE_KEYS.ALERTS_ENABLED), false);
    saveReminders([makeReminder()]);
    await openApp();
    await click(findButton('Test alert'));

    // With a card on screen a muted app still checks. This check reads the older "muted".
    fake.slow.set(STORAGE_KEYS.ALERTS_ENABLED, new Promise<void>((resolve) => { finishRead = resolve; }));
    await announce('playground:reminders-updated');
    await click(findButton('Alerts muted'));
    finishRead();
    fake.slow.clear();
    await settle();

    expect(findButton('Alerts on')).not.toBeNull();
    expect(readSaved(STORAGE_KEYS.ALERTS_ENABLED)).toBe(true);
    expect(cardTitles()).toContain('Team meeting');
  });
});

describe('answering an alert card', () => {
  const saidWords = () => document.querySelector('.said-words')?.textContent ?? null;
  const circle = (title: string) => cardFor(title).querySelector<HTMLInputElement>('.tick');
  const words = (title: string) =>
    Array.from(cardFor(title).querySelectorAll('.alert-toast-when')).map((el) => el.textContent);
  const laterTimes = () => Array.from(document.querySelectorAll('.alert-snooze-chip')).map((el) => el.textContent);
  const savedList = () => readSaved<ReminderItem[]>(STORAGE_KEYS.REMINDERS)!;
  const milk = makeReminder({
    id: 'milk',
    title: 'Buy milk',
    completed: false,
    schedule: { date: '2026-05-12', time: '18:00', repeat: 'none' }
  });
  const plants = makeReminder({
    id: 'plants',
    title: 'Water the plants',
    subReminders: [{ id: 's1', title: 'Fill the can', completed: true }],
    schedule: { date: '2026-05-10', time: '09:00', repeat: 'daily' }
  });

  async function press(target: Element, key: string) {
    const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
    await act(async () => {
      target.dispatchEvent(event);
    });
    await settle();
    return event;
  }

  it('ticks the reminder, lets the tick be seen, and offers the way back', async () => {
    saveReminders([milk, makeReminder({ postponeCount: 2 })]);
    await openApp();
    const told = vi.fn();
    window.addEventListener('playground:reminders-updated', told);
    fake.sent.length = 0;

    await click(circle('Team meeting'));

    const doneAt = at(9, 31).getTime();
    expect(savedList()).toEqual([
      milk,
      makeReminder({ postponeCount: 2, completed: true, completedAt: doneAt, updatedAt: doneAt })
    ]);
    // An open list hears of it, and so does the Mac helper.
    expect(told).toHaveBeenCalledTimes(1);
    expect(fake.sent).toContain('PUT /api/reminders');
    expect(saidWords()).toBe('Done: Team meeting');
    // It is done, and still there for a moment with its tick.
    expect(circle('Team meeting')?.checked).toBe(true);

    await passTime(700);
    expect(cardTitles()).toEqual([]);

    await click(findButton('Undo'));
    expect(savedList()[1]).toMatchObject({ completed: false, completedAt: null, postponeCount: 2 });
    // It is open again, but its alert was answered and does not come a second time.
    await passTime(30_000);
    expect(cardTitles()).toEqual([]);
    window.removeEventListener('playground:reminders-updated', told);
  });

  it('keeps the ticked card in its place among the others', async () => {
    saveReminders([makeReminder({ id: 'a', title: 'A' }), makeReminder({ id: 'b', title: 'B' }), makeReminder({ id: 'c', title: 'C' })]);
    await openApp();
    expect(cardTitles()).toEqual(['C', 'B', 'A']);

    fake.sent.length = 0;
    await click(circle('B'));
    await click(circle('B'));
    // A second press in a hurry does nothing more.
    expect(fake.sent).toEqual(['PUT /api/reminders']);
    expect(cardTitles()).toEqual(['C', 'B', 'A']);
    expect(savedList().map(({ completed }) => completed)).toEqual([false, true, false]);

    await passTime(700);
    expect(cardTitles()).toEqual(['C', 'A']);
  });

  it('can bring a repeating one back for its next day, and undo that too', async () => {
    saveReminders([plants]);
    await openApp();
    await click(circle('Water the plants'));

    await click(findButton('Bring it back tomorrow'));
    expect(savedList()[0]).toMatchObject({
      completed: false,
      schedule: { date: '2026-05-11', time: '09:00', repeat: 'daily' },
      subReminders: [{ id: 's1', completed: false }]
    });
    expect(saidWords()).toBe('It comes back tomorrow');

    await click(findButton('Undo'));
    expect(savedList()[0]).toMatchObject({
      completed: true,
      schedule: { date: '2026-05-10' },
      subReminders: [{ id: 's1', completed: true }]
    });
  });

  it('does not take back what was done meanwhile on another device', async () => {
    saveReminders([plants]);
    await openApp();
    await click(circle('Water the plants'));
    await click(findButton('Bring it back tomorrow'));
    const doneThere = { ...savedList()[0], completed: true, completedAt: at(9, 32).getTime() };
    saveReminders([doneThere]);

    await click(findButton('Undo'));
    expect(savedList()).toEqual([doneThere]);
  });

  it('comes for a rhythm that was saved without any day, on the weekday it was made', async () => {
    const weekly = { date: null, time: '09:00', repeat: 'weekly' } as const;
    const made = (day: number) => new Date(2026, 4, day, 15).getTime();
    saveReminders([
      makeReminder({ id: 'sunday', title: 'Call Mia', createdAt: made(3), schedule: weekly }),
      makeReminder({ id: 'monday', title: 'Call Tom', createdAt: made(4), schedule: weekly })
    ]);
    await openApp();
    expect(cardTitles()).toEqual(['Call Mia']);
    expect(savedList()[0].schedule).toEqual(weekly);

    await click(circle('Call Mia'));
    await click(findButton('Bring it back on May 17'));
    expect(savedList()[0]).toMatchObject({ completed: false, schedule: { ...weekly, date: '2026-05-17' } });
  });

  it('offers no next day for one that comes only once', async () => {
    saveReminders([makeReminder()]);
    await openApp();
    await click(circle('Team meeting'));
    expect(Array.from(document.querySelectorAll('.said button')).map((el) => el.textContent)).toEqual(['Undo']);
  });

  it('leaves the card and says so when the tick cannot be saved', async () => {
    saveReminders([makeReminder()]);
    await openApp();
    fake.isFull = true;

    await click(circle('Team meeting'));

    expect(saidWords()).toBe('That could not be saved. It is still open');
    expect(circle('Team meeting')?.checked).toBe(false);
    expect(savedList()[0].completed).toBe(false);
    await passTime(700);
    expect(cardTitles()).toEqual(['Team meeting']);
  });

  it('writes nothing for the example of a test alert', async () => {
    saveReminders([milk]);
    await openApp();
    await click(findButton('Test alert'));
    fake.sent.length = 0;
    await click(circle('Prepare project demo'));
    await passTime(700);

    expect(cardTitles()).toEqual([]);
    expect(savedList()).toEqual([milk]);
    expect(fake.sent).not.toContain('PUT /api/reminders');
    expect(saidWords()).toBeNull();
  });

  it('never writes the list of one account over that of the next', async () => {
    let finishRead = () => {};
    saveReminders([makeReminder()]);
    await openApp();

    // The tick reads slowly. Before it is done, Ann signs in.
    fake.slow.set(STORAGE_KEYS.REMINDERS, new Promise<void>((resolve) => { finishRead = resolve; }));
    await click(circle('Team meeting'));
    fake.account = 'ann';
    saveReminders([milk]);
    await announce('playground:storage-scope-changed');
    // Not for a moment does she see what belongs to the one before her.
    expect(cardTitles()).toEqual([]);
    finishRead();
    fake.slow.clear();
    await settle();

    expect(savedList()).toEqual([milk]);
    expect(readSaved<ReminderItem[]>(STORAGE_KEYS.REMINDERS, null)![0].completed).toBe(false);
    expect(saidWords()).toBeNull();
  });

  it('tells the page how much room the cards take, only while they are there', async () => {
    const room = () => ['high', 'wide'].map((side) => document.documentElement.style.getPropertyValue(`--alerts-${side}`));
    saveReminders([makeReminder()]);
    expect(room()).toEqual(['', '']);
    await openApp();
    // Nothing has a size in this test, so it is 0. The browser check measures the real page.
    expect(room()).toEqual(['0px', '0px']);
    await click(findButton('Got it'));
    expect(room()).toEqual(['', '']);
  });

  it('takes damaged entries as they are', async () => {
    saveReminders([null as unknown as ReminderItem, makeReminder()]);
    await openApp();
    await click(circle('Team meeting'));
    expect(savedList()).toEqual([null, expect.objectContaining({ id: 'meeting', completed: true })]);
  });

  it('opens the later choices in place, one card at a time, and closes them again', async () => {
    saveReminders([makeReminder(), makeReminder({ id: 'rent', title: 'Pay rent' })]);
    await openApp();
    expect(laterTimes()).toEqual([]);

    const later = () => findButton('Later', cardFor('Team meeting'));
    expect(later()?.getAttribute('aria-expanded')).toBe('false');
    await click(later());
    expect(laterTimes()).toEqual(['15m', '1h', 'Tomorrow']);
    expect(later()?.getAttribute('aria-expanded')).toBe('true');

    // The words open it as well.
    await click(cardFor('Pay rent').querySelector('.alert-toast-title'));
    expect(laterTimes()).toEqual(['15m', '1h', 'Tomorrow']);
    expect(later()?.getAttribute('aria-expanded')).toBe('false');
    await click(cardFor('Pay rent').querySelector('.alert-toast-title'));
    expect(laterTimes()).toEqual([]);

    // Going on with the page closes it, and nothing is answered by that.
    await click(later());
    await act(async () => {
      document.querySelector('input[aria-label="A note"]')!.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    await settle();
    expect(laterTimes()).toEqual([]);
    expect(cardTitles()).toEqual(['Pay rent', 'Team meeting']);
  });

  it('keeps an Escape that closes a card from a window behind it', async () => {
    saveReminders([makeReminder()]);
    await openApp();
    const heard = vi.fn();
    document.addEventListener('keydown', heard);

    await click(findButton('Later'));
    await press(circle('Team meeting')!, 'Escape');
    expect(laterTimes()).toEqual([]);
    expect(heard).not.toHaveBeenCalled();

    // With nothing open it is not for the card.
    await press(circle('Team meeting')!, 'Escape');
    expect(heard).toHaveBeenCalledTimes(1);
    expect(cardTitles()).toEqual(['Team meeting']);
    document.removeEventListener('keydown', heard);
  });

  it('moves it to tomorrow, says so, and brings it back', async () => {
    saveReminders([makeReminder({ postponeCount: 1 })]);
    await openApp();
    await click(findButton('Later'));
    await click(findButton('Tomorrow'));

    expect(cardTitles()).toEqual([]);
    expect(savedList()[0]).toMatchObject({ postponeCount: 2, schedule: { date: '2026-05-11', time: '09:30' } });
    expect(saidWords()).toBe('Moved to tomorrow');

    await click(findButton('Undo'));
    expect(savedList()[0]).toMatchObject({ postponeCount: 1, schedule: { date: '2026-05-10', time: '09:30' } });
    expect(savedList()[0].lastPostponedAt).toBeUndefined();
  });

  it.each([
    ['15m', 'It comes back in 15 minutes'],
    ['1h', 'It comes back in 1 hour']
  ])('says when it comes back after %s', async (choice, said) => {
    saveReminders([makeReminder()]);
    await openApp();
    await click(findButton('Later'));
    await click(findButton(choice));
    expect(saidWords()).toBe(said);
    expect(savedList()).toEqual([makeReminder()]);
  });

  it('shows open steps when the card is open, three at most, and only their number before', async () => {
    const subReminders = ['One', 'Two', 'Three', 'Four', 'Five', 'Six'].map((title, i) => ({ id: title, title, completed: i === 0 }));
    saveReminders([makeReminder({ subReminders })]);
    await openApp();
    const steps = () => Array.from(document.querySelectorAll('.alert-toast-steps li')).map((el) => el.textContent);
    expect(steps()).toEqual([]);
    expect(words('Team meeting')).toEqual(['since 9:30 AM', '5 steps']);

    await click(findButton('Later'));
    expect(steps()).toEqual(['Two', 'Three', 'Four', '+2 more']);
    expect(words('Team meeting')).toEqual(['since 9:30 AM']);
  });

  it('says when it is due in the words of the list', async () => {
    saveReminders([
      plants,
      makeReminder({ id: 'milk', title: 'Buy milk', schedule: { date: '2026-05-10', time: null, repeat: 'none' } }),
      makeReminder()
    ]);
    vi.setSystemTime(at(9, 30, 5));
    await openApp();
    expect(words('Water the plants')).toEqual(['since 9:00 AM, daily']);
    expect(words('Buy milk')).toEqual(['any time']);
    // Due this very minute, so not late yet. The words go on with the clock.
    expect(words('Team meeting')).toEqual(['9:30 AM']);
    expect(cardFor('Team meeting').querySelector('.is-late')).toBeNull();
    await passTime(60_000);
    expect(words('Team meeting')).toEqual(['since 9:30 AM']);
    expect(cardFor('Team meeting').querySelector('.is-late')).not.toBeNull();

    await click(findButton('Later', cardFor('Buy milk')));
    expect(words('Buy milk')).toEqual(['today']);
  });

  it('shows on the page which one View was for', async () => {
    saveReminders([makeReminder()]);
    await openApp();
    await click(findButton('View'));
    expect(consumePendingHighlightTarget('reminder')).toEqual({ id: 'meeting' });
  });

  it('folds several away into one line, and opens again for a new one', async () => {
    vi.setSystemTime(at(9, 29, 55));
    const early = { date: '2026-05-10', time: '09:00', repeat: 'none' } as const;
    saveReminders([
      ...Array.from({ length: 5 }, (_, i) => makeReminder({ id: `r${i}`, title: `Task ${i}`, schedule: early })),
      makeReminder()
    ]);
    await openApp();
    expect(summaryText()).toBe('5 reminders due · newest 4 shown');
    const fold = () => document.querySelector('.alert-toast-fold');
    expect(fold()?.getAttribute('aria-expanded')).toBe('true');

    await click(fold());
    expect(fold()?.getAttribute('aria-expanded')).toBe('false');
    expect(cardTitles()).toEqual([]);
    expect(summaryText()).toBe('5 reminders due');
    expect(findButton('Clear all')).not.toBeNull();

    // Nobody misses the next one because the others were folded away.
    await passTime(10_000);
    expect(cardTitles()).toEqual(['Team meeting', 'Task 4', 'Task 3', 'Task 2']);
    expect(summaryText()).toBe('6 reminders due · newest 4 shown');

    await click(fold());
    await click(findButton('Clear all'));
    expect(summaryText()).toBeNull();
    expect(cardTitles()).toEqual([]);
  });

  it('never takes the keyboard from somebody who writes', async () => {
    vi.setSystemTime(at(9, 29, 55));
    saveReminders([makeReminder()]);
    await openApp();
    const note = document.querySelector<HTMLInputElement>('input[aria-label="A note"]')!;
    note.focus();

    await passTime(10_000);
    expect(cardTitles()).toEqual(['Team meeting']);
    expect(document.activeElement).toBe(note);

    // A press with the mouse answers the card and does not take the keyboard either.
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    findButton('Got it')!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    await click(findButton('Got it'));
    expect(cardTitles()).toEqual([]);
    expect(document.activeElement).toBe(note);
  });

  it('gives the keyboard to the next card, and after the last one back to where it came from', async () => {
    saveReminders([makeReminder(), makeReminder({ id: 'rent', title: 'Pay rent' })]);
    await openApp();
    const note = document.querySelector<HTMLInputElement>('input[aria-label="A note"]')!;
    note.focus();
    const gotIt = (title: string) => findButton('Got it', cardFor(title)) as HTMLElement;

    gotIt('Pay rent').focus();
    await click(gotIt('Pay rent'));
    expect(document.activeElement).toBe(circle('Team meeting'));

    gotIt('Team meeting').focus();
    await click(gotIt('Team meeting'));
    expect(document.activeElement).toBe(note);
  });

  it('lets the last card fade as a picture that nobody can press, and not for another account', async () => {
    const ended: Array<() => void> = [];
    const animate = vi.fn(() => {
      const fading = { onfinish: null as null | (() => void), oncancel: null };
      ended.push(() => fading.onfinish?.());
      return fading;
    });
    Object.assign(Element.prototype, { animate });
    window.matchMedia = (() => ({ matches: false, addEventListener() {}, removeEventListener() {} })) as never;
    const pictures = () => Array.from(document.querySelectorAll<HTMLElement>('.is-leaving.alert-toast-box'));
    try {
      saveReminders([makeReminder()]);
      await openApp();
      await click(findButton('Got it'));
      expect(document.querySelector('.alert-toast-stack')).toBeNull();
      expect(pictures()).toHaveLength(1);
      expect(pictures()[0].inert).toBe(true);
      expect(pictures()[0].getAttribute('aria-hidden')).toBe('true');
      ended.forEach((end) => end());
      expect(pictures()).toHaveLength(0);

      await click(findButton('Test alert'));
      expect(cardTitles()).toHaveLength(1);
      fake.account = 'ann';
      await announce('playground:storage-scope-changed');
      expect(cardTitles()).toEqual([]);
      expect(pictures()).toHaveLength(0);
    } finally {
      Reflect.deleteProperty(Element.prototype, 'animate');
      Reflect.deleteProperty(window, 'matchMedia');
    }
  });
});

describe('a second press at the same place', () => {
  const stack = () => document.querySelector<HTMLElement>('.alert-toast-stack')!;
  const gotIt = (title: string) => findButton('Got it', cardFor(title));
  /** The spot of the last press, where nothing more can be pressed for a moment. */
  const resting = () => document.querySelector<HTMLElement>('.alert-toast-rest');
  /** What stands in the box from the top. An empty place is a line. */
  const places = () =>
    Array.from(document.querySelector('.alert-toast-stack [role="list"]')?.children ?? []).map(
      (part) => part.querySelector('.alert-toast-title')?.textContent ?? '-'
    );
  /** The mouse or a finger is on this part now. */
  const pointAt = async (part: Element, pointerType = 'mouse') => {
    const event = Object.assign(new MouseEvent('pointerover', { bubbles: true }), { pointerType });
    await act(async () => void part.dispatchEvent(event));
    await settle();
  };
  /** A real press, as from a mouse or a finger. One from the keyboard has no place. */
  const pressAt = async (part: Element | null, x: number, y: number) => {
    expect(part).not.toBeNull();
    await act(async () => {
      part!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y }));
    });
    await settle();
  };
  const due = (...titles: string[]) => saveReminders(titles.map((title) => makeReminder({ id: title, title })));

  it('finds an empty place as long as the mouse is on the box, and nothing else moves', async () => {
    due('Apples', 'Bread', 'Cheese', 'Dates');
    await openApp();
    await pointAt(stack());
    await click(gotIt('Dates'));
    expect(places()).toEqual(['-', 'Cheese', 'Bread', 'Apples']);
    expect(summaryText()).toBe('3 reminders due');
    await click(gotIt('Bread'));
    expect(places()).toEqual(['-', 'Cheese', '-', 'Apples']);
    await click(gotIt('Apples'));
    // The line with "Clear all" stays as well, although one card alone would not have it.
    expect(places()).toEqual(['-', 'Cheese', '-', '-']);
    expect(summaryText()).toBe('1 reminder due');

    await pointAt(document.body);
    expect(places()).toEqual(['Cheese']);
    expect(summaryText()).toBeNull();
  });

  it('closes the box up when the mouse leaves the window as well', async () => {
    due('Apples', 'Bread', 'Cheese');
    await openApp();
    await pointAt(cardFor('Bread'));
    await click(gotIt('Bread'));
    expect(places()).toEqual(['Cheese', '-', 'Apples']);
    await act(async () => void document.documentElement.dispatchEvent(new Event('pointerleave')));
    expect(places()).toEqual(['Cheese', 'Apples']);
  });

  it('finds it empty after every other answer too, and after the tick was seen', async () => {
    due('Apples', 'Bread', 'Cheese', 'Dates');
    await openApp();
    await pointAt(stack());
    await click(cardFor('Dates').querySelector('.tick'));
    expect(places()).toEqual(['Dates', 'Cheese', 'Bread', 'Apples']);
    await passTime(700);
    expect(places()).toEqual(['-', 'Cheese', 'Bread', 'Apples']);
    await click(findButton('View', cardFor('Cheese')));
    expect(places()).toEqual(['-', '-', 'Bread', 'Apples']);
    await click(findButton('Later', cardFor('Bread')));
    await click(findButton('1h', cardFor('Bread')));
    expect(places()).toEqual(['-', '-', '-', 'Apples']);
  });

  it('lets a new one in above the others, and those that did not fit only when the mouse has left', async () => {
    vi.setSystemTime(at(9, 29, 55));
    const early = { date: '2026-05-10', time: '09:00', repeat: 'none' } as const;
    saveReminders([
      ...['Apples', 'Bread', 'Cheese', 'Dates', 'Eggs'].map((title) => makeReminder({ id: title, title, schedule: early })),
      makeReminder()
    ]);
    await openApp();
    await pointAt(stack());
    await click(gotIt('Dates'));
    expect(places()).toEqual(['Eggs', '-', 'Cheese', 'Bread']);
    expect(summaryText()).toBe('4 reminders due · newest 3 shown');

    await passTime(10_000);
    expect(places()).toEqual(['Team meeting', 'Eggs', '-', 'Cheese', 'Bread']);
    await click(gotIt('Team meeting'));
    expect(places()).toEqual(['-', 'Eggs', '-', 'Cheese', 'Bread']);

    await pointAt(document.body);
    expect(places()).toEqual(['Eggs', 'Cheese', 'Bread', 'Apples']);
    expect(summaryText()).toBe('4 reminders due');
  });

  it('never leaves a box in which everything is empty', async () => {
    due('Apples', 'Bread', 'Cheese', 'Dates', 'Eggs');
    await openApp();
    await pointAt(stack());
    for (const title of ['Eggs', 'Dates', 'Cheese']) await click(gotIt(title));
    expect(places()).toEqual(['-', '-', '-', 'Bread']);
    await click(gotIt('Bread'));
    expect(places()).toEqual(['Apples']);
    expect(summaryText()).toBeNull();
  });

  it('closes the box up at once for a finger, because that is not on it between two taps', async () => {
    due('Apples', 'Bread', 'Cheese');
    await openApp();
    await pointAt(stack(), 'touch');
    await click(gotIt('Bread'));
    expect(places()).toEqual(['Cheese', 'Apples']);
  });

  it('does nothing where the first one was, for a second, also when the last card is gone', async () => {
    due('Apples', 'Bread');
    await openApp();
    const note = document.querySelector<HTMLInputElement>('input[aria-label="A note"]')!;
    note.focus();
    await pressAt(gotIt('Bread'), 700, 500);
    expect([resting()?.style.left, resting()?.style.top]).toEqual(['700px', '500px']);
    expect(resting()?.getAttribute('aria-hidden')).toBe('true');
    await passTime(1100);
    expect(resting()).toBeNull();

    await pressAt(gotIt('Apples'), 710, 520);
    expect(document.querySelector('.alert-toast-stack')).toBeNull();
    expect([resting()?.style.left, resting()?.style.top]).toEqual(['710px', '520px']);
    // Whoever writes goes on writing, also when the second press lands here.
    const down = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    resting()!.dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    await passTime(900);
    expect(resting()).not.toBeNull();
    await passTime(200);
    expect(resting()).toBeNull();
  });

  it('counts that second from when the card goes, which is later for one that was ticked', async () => {
    due('Apples', 'Bread');
    await openApp();
    await pressAt(cardFor('Bread').querySelector('.tick'), 300, 500);
    await passTime(700);
    expect(cardTitles()).toEqual(['Apples']);
    await passTime(800);
    expect(resting()).not.toBeNull();
    await passTime(300);
    expect(resting()).toBeNull();
  });

  it('keeps the box and an open card as they are when the mouse is on that spot', async () => {
    due('Apples', 'Bread', 'Cheese');
    await openApp();
    await click(findButton('Later', cardFor('Apples')));
    await pointAt(stack());
    await pressAt(gotIt('Cheese'), 700, 500);
    await pointAt(resting()!);
    await act(async () => void resting()!.dispatchEvent(new Event('pointerdown', { bubbles: true })));
    await settle();
    expect(places()).toEqual(['-', 'Bread', 'Apples']);
    expect(findButton('1h', cardFor('Apples'))).not.toBeNull();
  });

  it('leaves no such spot where a card only opens, because that has a pause of its own', async () => {
    due('Apples', 'Bread');
    await openApp();
    await pressAt(findButton('Later', cardFor('Apples')), 700, 500);
    expect(findButton('1h')).not.toBeNull();
    expect(resting()).toBeNull();
    // Folding the box away uncovers the page, so there it does.
    await pressAt(document.querySelector('.alert-toast-fold span'), 700, 500);
    expect(resting()).not.toBeNull();
  });

  it('leaves no such place for the keyboard, which has none', async () => {
    due('Apples', 'Bread');
    await openApp();
    await click(gotIt('Bread'));
    expect(cardTitles()).toEqual(['Apples']);
    expect(resting()).toBeNull();
  });
});
