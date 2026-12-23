import { describe, expect, it } from 'vitest';
import type { ReminderItem } from '../../../domain/reminders/types';
import {
  MAX_NOTIFIED_KEYS,
  getDesktopAlertsState,
  mergeNotifiedKeys,
  planDueAlerts,
  type SnoozedEntry
} from './alertPlan';

// Sunday May 10, 2026.
const at = (hour: number, minute: number) => new Date(2026, 4, 10, hour, minute);

function makeReminder(overrides: Partial<ReminderItem> = {}): ReminderItem {
  return {
    id: 'meeting',
    title: 'Team meeting',
    tag: 'Today',
    completed: false,
    createdAt: at(7, 0).getTime(),
    subReminders: [],
    schedule: { date: '2026-05-10', time: '14:00', repeat: 'none' },
    ...overrides
  };
}

const NOTHING_ALERTED: ReadonlySet<string> = new Set();
const keysOf = (plan: { alerts: { occurrenceKey: string }[] }) => plan.alerts.map((a) => a.occurrenceKey);

describe('planDueAlerts', () => {
  it('alerts a reminder once its time has come and stays quiet before that', () => {
    const reminders = [makeReminder()];
    expect(planDueAlerts(reminders, [], NOTHING_ALERTED, at(13, 59)).alerts).toEqual([]);

    const plan = planDueAlerts(reminders, [], NOTHING_ALERTED, at(14, 0));
    expect(keysOf(plan)).toEqual(['meeting:2026-05-10:14:00']);
    expect(plan.alerts[0].reminder.title).toBe('Team meeting');
  });

  it('catches up on a reminder that came due earlier today while the app was closed', () => {
    const plan = planDueAlerts([makeReminder()], [], NOTHING_ALERTED, at(17, 30));
    expect(keysOf(plan)).toEqual(['meeting:2026-05-10:14:00']);
  });

  it('never plans an alert that was already shown', () => {
    const shown = new Set(['meeting:2026-05-10:14:00']);
    expect(planDueAlerts([makeReminder()], [], shown, at(14, 5)).alerts).toEqual([]);
  });

  it('alerts a repeating reminder again on its next day', () => {
    const daily = makeReminder({ schedule: { date: '2026-05-09', time: '14:00', repeat: 'daily' } });
    const shownYesterday = new Set(['meeting:2026-05-09:14:00']);
    expect(keysOf(planDueAlerts([daily], [], shownYesterday, at(14, 1)))).toEqual([
      'meeting:2026-05-10:14:00'
    ]);
  });

  it('skips reminders that are done, have no date, or belong to another day', () => {
    const reminders = [
      makeReminder({ id: 'done', completed: true }),
      makeReminder({ id: 'undated', schedule: null }),
      makeReminder({ id: 'yesterday', schedule: { date: '2026-05-09', time: '14:00', repeat: 'none' } }),
      makeReminder({ id: 'tomorrow', schedule: { date: '2026-05-11', time: '08:00', repeat: 'none' } })
    ];
    expect(planDueAlerts(reminders, [], NOTHING_ALERTED, at(18, 0)).alerts).toEqual([]);
  });

  it('plans every reminder that is due, however many there are', () => {
    const reminders = Array.from({ length: 6 }, (_, i) =>
      makeReminder({ id: `r${i}`, title: `Task ${i}`, schedule: { date: '2026-05-10', time: null, repeat: 'none' } })
    );
    // Reminders without a time count as due at 9:00.
    expect(planDueAlerts(reminders, [], NOTHING_ALERTED, at(8, 59)).alerts).toHaveLength(0);
    expect(planDueAlerts(reminders, [], NOTHING_ALERTED, at(9, 0)).alerts).toHaveLength(6);
  });

  it('brings a snoozed alert back when its time is up and forgets that snooze', () => {
    const wakeAt = at(14, 15).getTime();
    const snoozes: SnoozedEntry[] = [{ reminderId: 'meeting', wakeAt }];
    const shown = new Set(['meeting:2026-05-10:14:00']);

    const early = planDueAlerts([makeReminder()], snoozes, shown, at(14, 14));
    expect(early.alerts).toEqual([]);
    expect(early.snoozes).toEqual(snoozes);
    expect(early.snoozesChanged).toBe(false);

    const later = planDueAlerts([makeReminder()], snoozes, shown, at(14, 15));
    expect(keysOf(later)).toEqual([`snooze:meeting:${wakeAt}`]);
    expect(later.snoozes).toEqual([]);
    expect(later.snoozesChanged).toBe(true);
  });

  it('drops a finished snooze quietly when its reminder is done or deleted', () => {
    const snoozes: SnoozedEntry[] = [
      { reminderId: 'meeting', wakeAt: at(14, 15).getTime() },
      { reminderId: 'deleted', wakeAt: at(14, 15).getTime() },
      { reminderId: 'later', wakeAt: at(16, 0).getTime() }
    ];
    const plan = planDueAlerts([makeReminder({ completed: true })], snoozes, NOTHING_ALERTED, at(14, 30));
    expect(plan.alerts).toEqual([]);
    expect(plan.snoozes).toEqual([{ reminderId: 'later', wakeAt: at(16, 0).getTime() }]);
    expect(plan.snoozesChanged).toBe(true);
  });

  it('does not bring back a snooze that was already shown', () => {
    const wakeAt = at(14, 15).getTime();
    const shown = new Set(['meeting:2026-05-10:14:00', `snooze:meeting:${wakeAt}`]);
    const plan = planDueAlerts([makeReminder()], [{ reminderId: 'meeting', wakeAt }], shown, at(14, 20));
    expect(plan.alerts).toEqual([]);
    expect(plan.snoozesChanged).toBe(true);
  });

  it('keeps one damaged reminder from silencing the others', () => {
    const damaged = [
      null,
      'not a reminder',
      { id: 'no-title' },
      makeReminder({ id: 'bad-date', schedule: { date: 20260510, time: '09:00', repeat: 'none' } as never }),
      makeReminder({ id: 'no-subs', subReminders: undefined as never }),
      makeReminder()
    ] as unknown as ReminderItem[];

    const plan = planDueAlerts(damaged, [], NOTHING_ALERTED, at(14, 5));
    expect(keysOf(plan)).toEqual(['no-subs:2026-05-10:14:00', 'meeting:2026-05-10:14:00']);
    // The alert card lists sub-reminders, so a missing list becomes an empty one.
    expect(plan.alerts[0].reminder.subReminders).toEqual([]);
  });

  it('treats unreadable saved data as empty and clears damaged snoozes', () => {
    const nothing = planDueAlerts('oops' as never, { broken: true } as never, NOTHING_ALERTED, at(14, 5));
    expect(nothing).toEqual({ alerts: [], snoozes: [], snoozesChanged: false });

    const mixed = [{ reminderId: 'meeting' }, null, { reminderId: 'meeting', wakeAt: at(20, 0).getTime() }];
    const plan = planDueAlerts([makeReminder()], mixed as never, NOTHING_ALERTED, at(13, 0));
    expect(plan.snoozes).toEqual([{ reminderId: 'meeting', wakeAt: at(20, 0).getTime() }]);
    expect(plan.snoozesChanged).toBe(true);
  });

  it('does not change what it was given', () => {
    const reminders = [makeReminder()];
    const snoozes: SnoozedEntry[] = [{ reminderId: 'meeting', wakeAt: at(10, 0).getTime() }];
    const shown = new Set<string>();
    const before = JSON.stringify([reminders, snoozes]);

    planDueAlerts(reminders, snoozes, shown, at(15, 0));

    expect(JSON.stringify([reminders, snoozes])).toBe(before);
    expect(shown.size).toBe(0);
  });
});

describe('mergeNotifiedKeys', () => {
  it('adds new keys after the known ones without repeating any', () => {
    expect(mergeNotifiedKeys(['a', 'b'], ['b', 'c'])).toEqual(['a', 'b', 'c']);
    expect(mergeNotifiedKeys(new Set(['a']), [])).toEqual(['a']);
  });

  it('keeps only the newest keys once the limit is reached', () => {
    expect(mergeNotifiedKeys(['a', 'b', 'c'], ['d'], 3)).toEqual(['b', 'c', 'd']);
    // A key that alerts again counts as new, so it is not the one thrown away.
    expect(mergeNotifiedKeys(['a', 'b', 'c'], ['a'], 2)).toEqual(['c', 'a']);

    const many = Array.from({ length: MAX_NOTIFIED_KEYS + 50 }, (_, i) => `k${i}`);
    const kept = mergeNotifiedKeys(many, ['newest']);
    expect(kept).toHaveLength(MAX_NOTIFIED_KEYS);
    expect(kept[kept.length - 1]).toBe('newest');
  });

  it('ignores anything that is not a key', () => {
    expect(mergeNotifiedKeys(['a', 7, null] as never, [undefined, 'b'] as never)).toEqual(['a', 'b']);
  });
});

describe('getDesktopAlertsState', () => {
  it('describes what the browser allows outside the page', () => {
    expect(getDesktopAlertsState('granted', false)).toBe('on');
    expect(getDesktopAlertsState('default', false)).toBe('ask');
    expect(getDesktopAlertsState('denied', false)).toBe('blocked');
    expect(getDesktopAlertsState('unsupported', false)).toBe('unavailable');
  });

  it('counts the Mac helper as desktop alerts whatever the browser says', () => {
    expect(getDesktopAlertsState('denied', true)).toBe('on');
    expect(getDesktopAlertsState('unsupported', true)).toBe('on');
  });
});
