// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../../../core/storage/keys';

/** A stand-in for this device's storage. Nothing leaves this file. */
const fake = vi.hoisted(() => ({
  saved: new Map<string, unknown>(),
  failReads: false
}));

vi.mock('../../../core/storage/localStore', () => ({
  localStore: {
    async get(key: string, fallback: unknown) {
      if (fake.failReads) throw new Error('storage is not available');
      return fake.saved.has(key) ? structuredClone(fake.saved.get(key)) : fallback;
    }
  }
}));

// The real builder, wrapped only so a test can count how often the card is worked out.
vi.mock('../../../core/ai/buildBriefingContext', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../core/ai/buildBriefingContext')>();
  return { ...real, buildBriefingInput: vi.fn(real.buildBriefingInput) };
});

import { buildBriefingInput } from '../../../core/ai/buildBriefingContext';
import { useDailyBriefing } from '../../../core/ai/useDailyBriefing';
import { consumePendingHighlightTarget } from '../../../core/bridge/playgroundBridge';
import { BriefingCard } from './BriefingCard';

const TODAY = '2026-12-23';
const TOMORROW = '2026-12-24';
/** Wednesday December 23, 2026. */
const at = (hour: number, minute: number, second = 0) => new Date(2026, 11, 23, hour, minute, second);

function one(title: string, date: string | null, time: string | null = null) {
  return {
    id: title,
    title,
    tag: 'General',
    completed: false,
    subReminders: [],
    schedule: date === null && time === null ? null : { date, time, repeat: 'none' }
  };
}

function saveReminders(reminders: unknown[]) {
  fake.saved.set(STORAGE_KEYS.REMINDERS, reminders);
}

/** Lets every pending read and screen update finish. */
async function settle() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

/** Time passes with the page awake: the clock and the page's timers move together. */
async function passTime(ms: number) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

/** The computer sleeps: the clock moves on but no timer in the page runs. */
function sleepUntil(time: Date) {
  vi.setSystemTime(time);
}

async function announce(target: EventTarget, name: string) {
  await act(async () => {
    target.dispatchEvent(new Event(name));
  });
  await settle();
}

const onOpenService = vi.fn();
let root: Root | null = null;

/** Home loads the summary once and hands it to the card. The card is drawn here the same way. */
function CardOnHome() {
  const { briefing, isRefreshing, refresh } = useDailyBriefing();
  return (
    <BriefingCard
      briefing={briefing}
      isRefreshing={isRefreshing}
      refresh={refresh}
      prefetchService={() => {}}
      onOpenService={onOpenService}
    />
  );
}

async function openHome() {
  const container = document.createElement('div');
  document.body.appendChild(container);
  root = createRoot(container);
  await act(async () => {
    root!.render(<CardOnHome />);
  });
  await settle();
}

async function closeHome() {
  await act(async () => root?.unmount());
  root = null;
  document.body.innerHTML = '';
}

/** What a column shows: each row's title, the text beside it, and whether that text is marked late. */
function rows(column: 'left' | 'right') {
  return Array.from(document.querySelectorAll(`.briefing-col-${column} .briefing-point-btn`)).map((row) => {
    const due = row.querySelector('.briefing-point-due');
    return [
      row.querySelector('.briefing-point-label')?.textContent ?? null,
      due?.textContent ?? null,
      due ? due.classList.contains('is-late') : null
    ];
  });
}
const todayRows = () => rows('left');
const tomorrowRows = () => rows('right');
const nudge = () => document.querySelector('.briefing-card p')?.textContent ?? null;
const timesBuilt = () => vi.mocked(buildBriefingInput).mock.calls.length;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.useFakeTimers();
  vi.setSystemTime(at(10, 15));
  fake.saved.clear();
  fake.failReads = false;
  vi.mocked(buildBriefingInput).mockClear();
  onOpenService.mockClear();
});

afterEach(async () => {
  await closeHome();
  vi.useRealTimers();
});

describe('the Today & Tomorrow card on Home', () => {
  it('draws each time beside its reminder, in time order, and marks what is overdue', async () => {
    saveReminders([
      one('Buy milk', TODAY),
      one('Call the bank', TODAY, '15:00'),
      one('Standup', TODAY, '09:00'),
      one('Renew passport', '2026-12-19'),
      one('Dentist', TOMORROW, '14:30'),
      one('Someday', null)
    ]);
    await openHome();

    expect(todayRows()).toEqual([
      ['Renew passport', 'Overdue · Dec 19', true],
      ['Standup', 'Overdue · 9:00 AM', true],
      ['Call the bank', '3:00 PM', false],
      ['Buy milk', null, null],
      ['1 reminder with no date', null, null]
    ]);
    expect(tomorrowRows()).toEqual([['Dentist', '2:30 PM', false]]);
    expect(nudge()).toBe('Next up: "Call the bank" (3:00 PM)');
  });

  it('opens the reminder a row stands for, overdue rows included', async () => {
    saveReminders([one('Renew passport', '2026-12-19'), one('Standup', TODAY, '11:00')]);
    await openHome();

    const overdueRow = document.querySelector('.briefing-col-left .briefing-point-btn') as HTMLElement;
    await act(async () => overdueRow.click());

    expect(onOpenService).toHaveBeenCalledWith('reminder');
    expect(consumePendingHighlightTarget('reminder')).toEqual({ id: 'Renew passport' });
  });

  it('marks a reminder overdue by itself once its time passes, and moves "Next up" on', async () => {
    saveReminders([one('Standup', TODAY, '10:30'), one('Lunch', TODAY, '12:30')]);
    await openHome();
    expect(todayRows()).toEqual([
      ['Standup', '10:30 AM', false],
      ['Lunch', '12:30 PM', false]
    ]);
    expect(nudge()).toBe('Next up: "Standup" (10:30 AM)');

    // Half past ten: it is due now, not late yet.
    await passTime(15 * 60_000);
    expect(nudge()).toBe('Next up: "Standup" (10:30 AM)');
    expect(timesBuilt()).toBe(1);

    await passTime(60_000);
    expect(todayRows()).toEqual([
      ['Standup', 'Overdue · 10:30 AM', true],
      ['Lunch', '12:30 PM', false]
    ]);
    expect(nudge()).toBe('Next up: "Lunch" (12:30 PM)');
    expect(timesBuilt()).toBe(2);

    // And again for the next one, with nothing left ahead afterwards.
    await passTime(2 * 60 * 60_000);
    expect(todayRows()).toEqual([
      ['Standup', 'Overdue · 10:30 AM', true],
      ['Lunch', 'Overdue · 12:30 PM', true]
    ]);
    expect(nudge()).toBe('Nothing else is due today. 2 overdue reminders to catch up on.');
    expect(timesBuilt()).toBe(3);
  });

  it('starts the new day at midnight without being asked', async () => {
    vi.setSystemTime(at(23, 59, 30));
    saveReminders([one('Buy milk', TODAY), one('Dentist', TOMORROW, '14:30')]);
    await openHome();
    expect(todayRows()).toEqual([['Buy milk', null, null]]);
    expect(tomorrowRows()).toEqual([['Dentist', '2:30 PM', false]]);

    await passTime(40_000);
    expect(todayRows()).toEqual([
      ['Buy milk', 'Overdue · Dec 23', true],
      ['Dentist', '2:30 PM', false]
    ]);
    expect(tomorrowRows()).toEqual([['Nothing scheduled yet. Click to plan tomorrow', null, null]]);
    expect(nudge()).toBe('Next up: "Dentist" (2:30 PM)');
  });

  it('catches up as soon as the tab is looked at again after the computer slept', async () => {
    saveReminders([one('Standup', TODAY, '10:30'), one('Dentist', TOMORROW, '14:30')]);
    await openHome();
    expect(nudge()).toBe('Next up: "Standup" (10:30 AM)');

    // Asleep through the night. No timer ran, so the card still shows yesterday.
    sleepUntil(new Date(2026, 11, 24, 7, 0));
    expect(nudge()).toBe('Next up: "Standup" (10:30 AM)');

    await announce(window, 'focus');
    expect(todayRows()).toEqual([
      ['Standup', 'Overdue · Dec 23', true],
      ['Dentist', '2:30 PM', false]
    ]);
    expect(nudge()).toBe('Next up: "Dentist" (2:30 PM)');
  });

  it('catches up when the tab becomes visible again', async () => {
    saveReminders([one('Standup', TODAY, '10:30')]);
    await openHome();

    sleepUntil(at(11, 0));
    await announce(document, 'visibilitychange');
    expect(todayRows()).toEqual([['Standup', 'Overdue · 10:30 AM', true]]);
  });

  it('catches up within ten seconds of waking even when nothing else happens', async () => {
    saveReminders([one('Standup', TODAY, '10:30')]);
    await openHome();

    sleepUntil(at(11, 0));
    await passTime(10_000);
    expect(todayRows()).toEqual([['Standup', 'Overdue · 10:30 AM', true]]);
  });

  it('works the card out once and leaves it alone while nothing can have changed', async () => {
    saveReminders([one('Call the bank', TODAY, '15:00'), one('Buy milk', TODAY)]);
    await openHome();
    expect(timesBuilt()).toBe(1);

    await passTime(4 * 60 * 60_000);
    await announce(window, 'focus');
    await announce(document, 'visibilitychange');
    expect(timesBuilt()).toBe(1);

    // One refresh for the one moment that passes, however many ways it is noticed.
    sleepUntil(at(15, 1));
    await announce(window, 'focus');
    await announce(document, 'visibilitychange');
    await passTime(30_000);
    expect(timesBuilt()).toBe(2);
    expect(todayRows()[0]).toEqual(['Call the bank', 'Overdue · 3:00 PM', true]);
  });

  it('picks up a reminder that was just ticked or added', async () => {
    saveReminders([one('Standup', TODAY, '11:00'), one('Lunch', TODAY, '12:30')]);
    await openHome();
    expect(nudge()).toBe('Next up: "Standup" (11:00 AM)');

    saveReminders([{ ...one('Standup', TODAY, '11:00'), completed: true }, one('Lunch', TODAY, '12:30')]);
    await announce(window, 'playground:reminders-updated');
    await passTime(2_000);

    expect(todayRows()).toEqual([['Lunch', '12:30 PM', false]]);
    expect(nudge()).toBe('Next up: "Lunch" (12:30 PM)');
  });

  it('says which row is a note and not a task', async () => {
    saveReminders([one('Standup', TODAY, '11:00')]);
    fake.saved.set(STORAGE_KEYS.NOTES, [
      { id: 'trip', title: 'Weekend trip', html: '<p>By the lake</p>', createdAt: 1, updatedAt: 1 }
    ]);
    await openHome();

    expect(todayRows()).toEqual([
      ['Standup', '11:00 AM', false],
      ['Weekend trip', 'Note', false]
    ]);
  });

  it('keeps the card when a saved reminder is damaged', async () => {
    saveReminders([
      null,
      { id: 'broken', title: 'Broken', tag: 'General', completed: false, schedule: { date: 20261223, repeat: 'none' } },
      one('Standup', TODAY, '11:00')
    ]);
    await openHome();

    expect(document.querySelector('.briefing-card')).not.toBeNull();
    expect(todayRows()).toEqual([
      ['Standup', '11:00 AM', false],
      ['1 reminder with no date', null, null]
    ]);
  });

  it('draws two saved reminders that share an id as two rows, and names the one still ahead', async () => {
    // React says so on the console when two rows of a list are given the same key.
    const complaints = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      saveReminders([
        { ...one('Morning copy', TODAY, '08:00'), id: 'same' },
        { ...one('Afternoon copy', TODAY, '15:00'), id: 'same' }
      ]);
      await openHome();

      expect(todayRows()).toEqual([
        ['Morning copy', 'Overdue · 8:00 AM', true],
        ['Afternoon copy', '3:00 PM', false]
      ]);
      expect(nudge()).toBe('Next up: "Afternoon copy" (3:00 PM)');
      expect(complaints).not.toHaveBeenCalled();
    } finally {
      complaints.mockRestore();
    }
  });

  it('keeps the reminder that is next in view when the day is too long for the list', async () => {
    saveReminders(
      ['11', '12', '13', '14', '15', '16', '17', '18', '19'].map((hour) => one(`At ${hour}`, TODAY, `${hour}:00`))
    );
    vi.setSystemTime(at(18, 30));
    await openHome();

    expect(nudge()).toBe('Next up: "At 19" (7:00 PM)');
    expect(todayRows().slice(-2)).toEqual([
      ['At 19', '7:00 PM', false],
      ['+1 more today', null, null]
    ]);
  });

  it('hides the card when storage cannot be read, and does not keep retrying on the clock', async () => {
    fake.failReads = true;
    saveReminders([one('Standup', TODAY, '10:30')]);
    await openHome();
    expect(document.querySelector('.briefing-card')).toBeNull();
    expect(timesBuilt()).toBe(1);

    await passTime(60 * 60_000);
    expect(timesBuilt()).toBe(1);
  });

  it('stops checking the clock once Home is closed', async () => {
    saveReminders([one('Standup', TODAY, '10:30')]);
    await openHome();
    expect(vi.getTimerCount()).toBeGreaterThan(0);

    await closeHome();
    expect(vi.getTimerCount()).toBe(0);
    sleepUntil(at(11, 0));
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(timesBuilt()).toBe(1);
  });
});
