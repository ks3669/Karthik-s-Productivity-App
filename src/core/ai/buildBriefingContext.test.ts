// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../storage/keys';
import { toIsoDate } from '../../domain/reminders/schedule';
import { buildBriefingInput } from './buildBriefingContext';

describe('buildBriefingInput', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  beforeEach(() => {
    window.localStorage.clear();
  });

  it('separates today, tomorrow, and unscheduled Urgent/General counts plus TipTap & legacy note checklists', async () => {
    const now = new Date();
    const todayIso = toIsoDate(now);
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const tomorrowIso = toIsoDate(tomorrow);

    window.localStorage.setItem(
      STORAGE_KEYS.REMINDERS,
      JSON.stringify([
        {
          id: 'r1',
          title: 'Morning standup',
          tag: 'Today',
          completed: false,
          schedule: { date: todayIso, time: '09:00', repeat: 'none' },
          subReminders: [{ id: 's1', title: 'Update board', completed: false }]
        },
        {
          id: 'r2',
          title: 'Urgent call',
          tag: 'Urgent',
          completed: false,
          subReminders: []
        },
        {
          id: 'r3',
          title: 'Submit tax form',
          tag: 'General',
          completed: false,
          schedule: { date: tomorrowIso, time: '14:30', repeat: 'none' },
          subReminders: []
        },
        {
          id: 'r4',
          title: 'Backlog read',
          tag: 'General',
          completed: false,
          subReminders: []
        }
      ])
    );

    window.localStorage.setItem(
      STORAGE_KEYS.NOTES,
      JSON.stringify([
        {
          id: 'n1',
          title: 'Sprint Plan',
          updatedAt: Date.now(),
          html:
            '<ul data-type="taskList">' +
            '<li data-type="taskItem" data-checked="false"><p>Ship TipTap editor</p></li>' +
            '<li data-type="taskItem" data-checked="true"><p>Done item</p></li>' +
            '</ul>' +
            '<div class="note-check-row"><input type="checkbox"><span class="note-check-text">Legacy open item</span></div>'
        }
      ])
    );

    const { payload, dateKey, localFallback } = await buildBriefingInput();

    expect(dateKey).toBe(todayIso);
    expect(localFallback.dateKey).toBe(todayIso);
    expect(payload.dueToday.map((r) => r.id)).toEqual(['r1', 'r2']);
    expect(payload.dueTomorrow.map((r) => r.id)).toEqual(['r3']);
    expect(payload.unscheduledActiveCount).toBe(1);
    expect(payload.notes[0]?.openChecks).toEqual([
      'Legacy open item',
      'Ship TipTap editor'
    ]);

    const notePoint = localFallback.todayPoints.find((p) => p.targetView === 'notes');
    expect(notePoint?.label).toBe('Sprint Plan');

    // Prose edits do not change which checklist entries appear.
    const existingNotes = JSON.parse(window.localStorage.getItem(STORAGE_KEYS.NOTES) || '[]');
    existingNotes[0].html += '<p>Extra paragraph typed while brainstorming</p>';
    window.localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(existingNotes));
    const afterProseEdit = await buildBriefingInput();
    expect(afterProseEdit.payload.notes[0].openChecks).toEqual(payload.notes[0].openChecks);

    // Focus progress is calculated locally.
    window.localStorage.setItem(
      STORAGE_KEYS.POMODORO_STATE,
      JSON.stringify({ durations: { focus: 25 }, completedFocusSessions: 2 })
    );
    const afterPomodoro = await buildBriefingInput();
    expect(
      afterPomodoro.localFallback.todayPoints.some((p) => p.label.includes('50m focused'))
    ).toBe(true);

    // New checklist items appear on refresh.
    existingNotes[0].html +=
      '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>New check</p></li></ul>';
    window.localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(existingNotes));
    const afterTaskEdit = await buildBriefingInput();
    expect(afterTaskEdit.payload.notes[0].openChecks).toContain('New check');
  });
});

describe('the Home summary tells the truth', () => {
  /** Wednesday December 23, 2026, a quarter past ten in the morning. */
  const NOW = new Date(2026, 11, 23, 10, 15);
  const TODAY = '2026-12-23';
  const TOMORROW = '2026-12-24';

  beforeEach(() => {
    window.localStorage.clear();
  });

  type Saved = { title: string; date?: string | null; time?: string | null; tag?: string; completed?: boolean };

  function saveReminders(reminders: unknown) {
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
  }

  /** A one-off reminder. Leave the date out for a reminder with no schedule at all. */
  function one({ title, date, time = null, tag = 'General', completed = false }: Saved) {
    return {
      id: title,
      title,
      tag,
      completed,
      subReminders: [],
      schedule: date === undefined ? null : { date, time, repeat: 'none' }
    };
  }

  async function summaryAt(now: Date) {
    const { localFallback, payload, goodUntil } = await buildBriefingInput(now);
    const rows = (points: typeof localFallback.todayPoints) =>
      points.map((point) => [point.label, point.due ?? null, point.late ?? null]);
    return {
      today: rows(localFallback.todayPoints),
      tomorrow: rows(localFallback.tomorrowPoints),
      nudge: localFallback.nudge,
      points: localFallback.todayPoints,
      payload,
      goodUntil
    };
  }

  it('lists today by time with each time shown, and reminders without a time last', async () => {
    saveReminders([
      one({ title: 'Water plants', tag: 'Today' }),
      one({ title: 'Call the bank', date: TODAY, time: '15:00' }),
      one({ title: 'Buy milk', date: TODAY }),
      one({ title: 'Standup', date: TODAY, time: '11:00' }),
      one({ title: 'Lunch', date: TODAY, time: '12:30' }),
      one({ title: 'Dentist', date: TOMORROW, time: '14:30' }),
      one({ title: 'Pack bag', date: TOMORROW }),
      one({ title: 'Early run', date: TOMORROW, time: '06:05' })
    ]);
    const summary = await summaryAt(NOW);

    expect(summary.today).toEqual([
      ['Standup', '11:00 AM', false],
      ['Lunch', '12:30 PM', false],
      ['Call the bank', '3:00 PM', false],
      ['Water plants', null, false],
      ['Buy milk', null, false]
    ]);
    expect(summary.tomorrow).toEqual([
      ['Early run', '6:05 AM', false],
      ['Dentist', '2:30 PM', false],
      ['Pack bag', null, false]
    ]);
  });

  it('marks a reminder overdue once its time today has passed', async () => {
    saveReminders([
      one({ title: 'Lunch', date: TODAY, time: '12:30' }),
      one({ title: 'Standup', date: TODAY, time: '09:00' })
    ]);

    expect((await summaryAt(NOW)).today).toEqual([
      ['Standup', 'Overdue · 9:00 AM', true],
      ['Lunch', '12:30 PM', false]
    ]);
    expect((await summaryAt(new Date(2026, 11, 23, 8, 0))).today).toEqual([
      ['Standup', '9:00 AM', false],
      ['Lunch', '12:30 PM', false]
    ]);
  });

  it('shows reminders left over from earlier days first, marked overdue with their day', async () => {
    saveReminders([
      one({ title: 'Standup', date: TODAY, time: '11:00' }),
      one({ title: 'Renew passport', date: '2026-12-19' }),
      one({ title: 'Send invoice', date: '2026-12-22', time: '17:00' }),
      one({ title: 'File taxes', date: '2025-12-31' })
    ]);
    const summary = await summaryAt(NOW);

    expect(summary.today).toEqual([
      ['File taxes', 'Overdue · Dec 31, 2025', true],
      ['Renew passport', 'Overdue · Dec 19', true],
      ['Send invoice', 'Overdue · Dec 22', true],
      ['Standup', '11:00 AM', false]
    ]);
    expect(summary.payload.overdue.map((r) => r.id)).toEqual(['File taxes', 'Renew passport', 'Send invoice']);
    expect(summary.tomorrow).toEqual([['Nothing scheduled yet. Click to plan tomorrow', null, null]]);
  });

  it('marks a missed repeating reminder with the day it was last due, not the day it began', async () => {
    saveReminders([
      // Every Monday since November 2, never ticked. Monday December 21 was the last one.
      { ...one({ title: 'Weekly review' }), schedule: { date: '2026-11-02', time: '10:00', repeat: 'weekly' } },
      one({ title: 'Renew passport', date: '2026-12-19' }),
      one({ title: 'Send invoice', date: '2026-12-22', time: '17:00' })
    ]);
    const summary = await summaryAt(NOW);

    expect(summary.today).toEqual([
      ['Renew passport', 'Overdue · Dec 19', true],
      ['Weekly review', 'Overdue · Dec 21', true],
      ['Send invoice', 'Overdue · Dec 22', true]
    ]);
  });

  it('does not call a repeating reminder overdue before it has come due even once', async () => {
    saveReminders([
      // Saved today, a Wednesday, at nine, but set to repeat on Mondays. Its first day is next Monday.
      {
        ...one({ title: 'Monday only' }),
        schedule: { date: TODAY, time: '09:00', repeat: 'weekly', weeklyDays: [1] }
      },
      one({ title: 'Lunch', date: TODAY, time: '12:30' })
    ]);
    const summary = await summaryAt(NOW);

    expect(summary.today).toEqual([['Lunch', '12:30 PM', false]]);
    expect(summary.payload.overdue).toEqual([]);
    expect(summary.payload.unscheduledActiveCount).toBe(0);
    expect(summary.nudge).toBe('Next up: "Lunch" (12:30 PM)');

    // On its first day it shows like any other reminder. By then Lunch is left over from last week.
    const monday = await summaryAt(new Date(2026, 11, 28, 10, 15));
    expect(monday.today).toEqual([
      ['Lunch', 'Overdue · Dec 23', true],
      ['Monday only', 'Overdue · 9:00 AM', true]
    ]);
  });

  it('names the three newest left-over reminders and counts the older ones', async () => {
    const leftOver = ['2026-12-10', '2026-12-12', '2026-12-15', '2026-12-18', '2026-12-21'].map((date) =>
      one({ title: `From ${date}`, date })
    );
    saveReminders([...leftOver, one({ title: 'Standup', date: TODAY, time: '11:00' })]);

    expect((await summaryAt(NOW)).today).toEqual([
      ['2 older overdue reminders', null, null],
      ['From 2026-12-15', 'Overdue · Dec 15', true],
      ['From 2026-12-18', 'Overdue · Dec 18', true],
      ['From 2026-12-21', 'Overdue · Dec 21', true],
      ['Standup', '11:00 AM', false]
    ]);

    saveReminders(leftOver.slice(1));
    expect((await summaryAt(NOW)).today[0]).toEqual(['1 older overdue reminder', null, null]);

    saveReminders(leftOver.slice(2));
    expect((await summaryAt(NOW)).today.map((row) => row[0])).toEqual([
      'From 2026-12-15',
      'From 2026-12-18',
      'From 2026-12-21'
    ]);
  });

  it('opens the right reminder from every row, with no two rows sharing a key', async () => {
    saveReminders([
      one({ title: 'Renew passport', date: '2026-12-19' }),
      one({ title: 'Standup', date: TODAY, time: '11:00' }),
      one({ title: 'Someday' }),
      { ...one({ title: 'Vitamins' }), schedule: { date: null, time: '08:00', repeat: 'daily' } }
    ]);
    const { localFallback } = await buildBriefingInput(NOW);
    const all = [...localFallback.todayPoints, ...localFallback.tomorrowPoints];

    expect(new Set(all.map((point) => point.id)).size).toBe(all.length);
    expect(all.filter((point) => point.targetId).map((point) => [point.targetView, point.targetId])).toEqual([
      ['reminder', 'Renew passport'],
      ['reminder', 'Vitamins'],
      ['reminder', 'Standup'],
      ['reminder', 'Vitamins']
    ]);
  });

  it('always shows how many reminders have no date, however full today is', async () => {
    saveReminders([
      one({ title: 'Standup', date: TODAY, time: '11:00' }),
      one({ title: 'Someday' }),
      one({ title: 'One day' }),
      one({ title: 'Renew passport', date: '2026-12-19' }),
      one({ title: 'A time but no day', date: null, time: '15:00' })
    ]);
    const full = await summaryAt(NOW);
    expect(full.today).toEqual([
      ['Renew passport', 'Overdue · Dec 19', true],
      ['Standup', '11:00 AM', false],
      ['3 reminders with no date', null, null]
    ]);
    expect(full.payload.unscheduledActiveCount).toBe(3);

    saveReminders([one({ title: 'Standup', date: TODAY, time: '11:00' }), one({ title: 'Someday' })]);
    expect((await summaryAt(NOW)).today[1]).toEqual(['1 reminder with no date', null, null]);

    saveReminders([one({ title: 'Someday' }), one({ title: 'One day' })]);
    expect((await summaryAt(NOW)).today).toEqual([['2 reminders with no date', null, null]]);

    saveReminders([one({ title: 'Standup', date: TODAY, time: '11:00' })]);
    expect((await summaryAt(NOW)).today).toEqual([['Standup', '11:00 AM', false]]);
  });

  it('says "Next up" only for a reminder whose time is still ahead', async () => {
    saveReminders([
      one({ title: 'Standup', date: TODAY, time: '09:00' }),
      one({ title: 'Buy milk', date: TODAY }),
      one({ title: 'Lunch', date: TODAY, time: '12:30' }),
      one({ title: 'Call the bank', date: TODAY, time: '15:00' })
    ]);

    expect((await summaryAt(new Date(2026, 11, 23, 8, 59))).nudge).toBe('Next up: "Standup" (9:00 AM)');
    expect((await summaryAt(new Date(2026, 11, 23, 9, 0, 59))).nudge).toBe('Next up: "Standup" (9:00 AM)');
    expect((await summaryAt(new Date(2026, 11, 23, 9, 1))).nudge).toBe('Next up: "Lunch" (12:30 PM)');
    expect((await summaryAt(NOW)).nudge).toBe('Next up: "Lunch" (12:30 PM)');
    expect((await summaryAt(new Date(2026, 11, 23, 12, 31))).nudge).toBe('Next up: "Call the bank" (3:00 PM)');
    // The payload says where in today's list it sits: second, after Standup, which has passed.
    const { payload } = await summaryAt(NOW);
    expect(payload.nextUpIndex).toBe(1);
    expect(payload.dueToday[1].title).toBe('Lunch');
  });

  it('points at a reminder without a time when nothing with a time is ahead', async () => {
    saveReminders([
      one({ title: 'Standup', date: TODAY, time: '09:00' }),
      one({ title: 'Buy milk', date: TODAY }),
      one({ title: 'Water plants', tag: 'Today' })
    ]);
    const summary = await summaryAt(NOW);
    expect(summary.nudge).toBe('Any time today: "Buy milk"');
    expect(summary.payload.nextUpIndex).toBeNull();
  });

  it('says how many are overdue when everything left has passed', async () => {
    saveReminders([
      one({ title: 'Standup', date: TODAY, time: '09:00' }),
      one({ title: 'Renew passport', date: '2026-12-19' }),
      one({ title: 'Dentist', date: TOMORROW, time: '14:30' })
    ]);
    expect((await summaryAt(NOW)).nudge).toBe('Nothing else is due today. 2 overdue reminders to catch up on.');

    saveReminders([one({ title: 'Standup', date: TODAY, time: '09:00' })]);
    expect((await summaryAt(NOW)).nudge).toBe('Nothing else is due today. 1 overdue reminder to catch up on.');
  });

  it('keeps its standing hint on a day with nothing due', async () => {
    saveReminders([one({ title: 'Someday' }), one({ title: 'Dentist', date: TOMORROW, time: '14:30' })]);
    expect((await summaryAt(NOW)).nudge).toBe('Click any point above to jump right in.');

    saveReminders([]);
    const empty = await summaryAt(NOW);
    expect(empty.nudge).toBe('Click any point above to jump right in.');
    expect(empty.today).toEqual([['Clear slate. Add a quick task or start a sprint', null, null]]);
  });

  it('puts an urgent reminder first in the line under the card, late or not', async () => {
    saveReminders([
      one({ title: 'Lunch', date: TODAY, time: '12:30' }),
      one({ title: 'Fix outage', date: TODAY, time: '14:00', tag: 'Urgent' })
    ]);
    expect((await summaryAt(NOW)).nudge).toBe('Priority first: "Fix outage"');

    saveReminders([
      one({ title: 'Lunch', date: TODAY, time: '12:30' }),
      one({ title: 'Pay fine', date: '2026-12-20', tag: 'Urgent' })
    ]);
    const summary = await summaryAt(NOW);
    expect(summary.nudge).toBe('Priority first: "Pay fine"');
    expect(summary.today[0]).toEqual(['Pay fine', 'Overdue · Dec 20', true]);
  });

  it('counts the rest when a day has more than eight reminders', async () => {
    const hours = ['11', '12', '13', '14', '15', '16', '17', '18', '19', '20'];
    saveReminders([
      ...hours.map((hour) => one({ title: `Today at ${hour}`, date: TODAY, time: `${hour}:00` })),
      ...hours.map((hour) => one({ title: `Tomorrow at ${hour}`, date: TOMORROW, time: `${hour}:00` })),
      one({ title: 'Tomorrow, any time', date: TOMORROW })
    ]);
    const summary = await summaryAt(NOW);

    expect(summary.today).toHaveLength(9);
    expect(summary.today[7]).toEqual(['Today at 18', '6:00 PM', false]);
    expect(summary.today[8]).toEqual(['+2 more today', null, null]);
    expect(summary.tomorrow).toHaveLength(9);
    expect(summary.tomorrow[8]).toEqual(['+3 more tomorrow', null, null]);
    expect(summary.payload.dueToday).toHaveLength(10);
    expect(summary.payload.dueTomorrow).toHaveLength(11);
  });

  it('keeps the reminder that is next in the list when a long day is cut', async () => {
    const hours = ['11', '12', '13', '14', '15', '16', '17', '18', '19'];
    saveReminders(hours.map((hour) => one({ title: `At ${hour}`, date: TODAY, time: `${hour}:00` })));

    // Half past six: eight have passed and only the seven o'clock one is still ahead.
    const summary = await summaryAt(new Date(2026, 11, 23, 18, 30));
    expect(summary.nudge).toBe('Next up: "At 19" (7:00 PM)');
    expect(summary.today).toEqual([
      ['At 11', 'Overdue · 11:00 AM', true],
      ['At 12', 'Overdue · 12:00 PM', true],
      ['At 13', 'Overdue · 1:00 PM', true],
      ['At 14', 'Overdue · 2:00 PM', true],
      ['At 15', 'Overdue · 3:00 PM', true],
      ['At 16', 'Overdue · 4:00 PM', true],
      ['At 17', 'Overdue · 5:00 PM', true],
      ['At 19', '7:00 PM', false],
      ['+1 more today', null, null]
    ]);

    // Earlier in the day the next one is already among the first eight, so nothing moves.
    const morning = await summaryAt(NOW);
    expect(morning.nudge).toBe('Next up: "At 11" (11:00 AM)');
    expect(morning.today.map((row) => row[0])).toEqual([
      'At 11', 'At 12', 'At 13', 'At 14', 'At 15', 'At 16', 'At 17', 'At 18', '+1 more today'
    ]);
  });

  it('keeps a reminder without a time in the list when it is the one the line names', async () => {
    const hours = ['09', '10', '11', '12', '13', '14', '15', '16', '17'];
    saveReminders([
      one({ title: 'Buy milk', date: TODAY }),
      ...hours.map((hour) => one({ title: `At ${hour}`, date: TODAY, time: `${hour}:00` }))
    ]);

    const summary = await summaryAt(new Date(2026, 11, 23, 18, 30));
    expect(summary.nudge).toBe('Any time today: "Buy milk"');
    expect(summary.today.map((row) => row[0])).toEqual([
      'At 09', 'At 10', 'At 11', 'At 12', 'At 13', 'At 14', 'At 15', 'Buy milk', '+2 more today'
    ]);
  });

  it('keeps an urgent reminder in the list however far down or far back it is', async () => {
    // Today: the urgent one is the tenth by time.
    const hours = ['11', '12', '13', '14', '15', '16', '17', '18', '19', '20'];
    saveReminders(
      hours.map((hour) =>
        one({ title: `At ${hour}`, date: TODAY, time: `${hour}:00`, tag: hour === '20' ? 'Urgent' : 'General' })
      )
    );
    const farDown = await summaryAt(NOW);
    expect(farDown.nudge).toBe('Priority first: "At 20"');
    expect(farDown.today.map((row) => row[0])).toEqual([
      'At 11', 'At 12', 'At 13', 'At 14', 'At 15', 'At 16', 'At 17', 'At 20', '+2 more today'
    ]);

    // Earlier days: the urgent one is the oldest of five, so it is not one of the newest three.
    const days = ['2026-12-10', '2026-12-12', '2026-12-15', '2026-12-18', '2026-12-21'];
    const leftOver = (urgentDay: string) =>
      days.map((date) => one({ title: `From ${date}`, date, tag: date === urgentDay ? 'Urgent' : 'General' }));
    saveReminders(leftOver('2026-12-10'));
    const farBack = await summaryAt(NOW);
    expect(farBack.nudge).toBe('Priority first: "From 2026-12-10"');
    // The two left out are no longer the oldest, so the count says "more", not "older".
    expect(farBack.today).toEqual([
      ['2 more overdue reminders', null, null],
      ['From 2026-12-10', 'Overdue · Dec 10', true],
      ['From 2026-12-18', 'Overdue · Dec 18', true],
      ['From 2026-12-21', 'Overdue · Dec 21', true]
    ]);

    // When the urgent one is among the newest three anyway, nothing moves and the wording stays.
    saveReminders(leftOver('2026-12-18'));
    expect((await summaryAt(NOW)).today).toEqual([
      ['2 older overdue reminders', null, null],
      ['From 2026-12-15', 'Overdue · Dec 15', true],
      ['From 2026-12-18', 'Overdue · Dec 18', true],
      ['From 2026-12-21', 'Overdue · Dec 21', true]
    ]);
  });

  it('names what is next by its place in the list, so a repeated id cannot mislead it', async () => {
    // Damaged data: two saved reminders with one id. The morning one has passed.
    saveReminders([
      { ...one({ title: 'Morning copy', date: TODAY, time: '08:00' }), id: 'same' },
      { ...one({ title: 'Afternoon copy', date: TODAY, time: '15:00' }), id: 'same' }
    ]);
    const summary = await summaryAt(NOW);

    expect(summary.nudge).toBe('Next up: "Afternoon copy" (3:00 PM)');
    expect(summary.payload.nextUpIndex).toBe(1);
    expect(summary.points.map((point) => [point.id, point.label, point.targetId])).toEqual([
      ['today_same', 'Morning copy', 'same'],
      ['today_same_2', 'Afternoon copy', 'same']
    ]);
  });

  it('gives every row its own key, even when a saved id looks like one of the card\'s own rows', async () => {
    const hours = ['11', '12', '13', '14', '15', '16', '17', '18', '19'];
    saveReminders([
      // Its row would be "today_more", the same as the "+2 more today" row.
      { ...one({ title: 'Odd id', date: TODAY, time: '10:30' }), id: 'more' },
      ...hours.map((hour) => one({ title: `At ${hour}`, date: TODAY, time: `${hour}:00` })),
      // Tomorrow: three with one id, and a fourth whose id is what the second one gets called.
      { ...one({ title: 'First', date: TOMORROW, time: '09:00' }), id: 'a' },
      { ...one({ title: 'Second', date: TOMORROW, time: '10:00' }), id: 'a' },
      { ...one({ title: 'Third', date: TOMORROW, time: '11:00' }), id: 'a' },
      { ...one({ title: 'Fourth', date: TOMORROW, time: '12:00' }), id: 'a_2' }
    ]);
    const { localFallback } = await buildBriefingInput(NOW);

    const todayIds = localFallback.todayPoints.map((point) => point.id);
    expect(todayIds).toContain('today_more');
    expect(todayIds).toContain('today_more_2');
    expect(new Set(todayIds).size).toBe(todayIds.length);

    expect(localFallback.tomorrowPoints.map((point) => [point.id, point.label, point.targetId])).toEqual([
      ['tmr_a', 'First', 'a'],
      ['tmr_a_2', 'Second', 'a'],
      ['tmr_a_3', 'Third', 'a'],
      ['tmr_a_2_2', 'Fourth', 'a_2']
    ]);
  });

  it('shows a repeating reminder on each day it falls, and leaves finished ones out', async () => {
    saveReminders([
      { ...one({ title: 'Vitamins' }), schedule: { date: '2026-12-01', time: '08:00', repeat: 'daily' } },
      { ...one({ title: 'Thursday class' }), schedule: { date: null, time: '18:00', repeat: 'weekly', weeklyDays: [4] } },
      { ...one({ title: 'Done habit', completed: true }), schedule: { date: null, time: '07:00', repeat: 'daily' } },
      one({ title: 'Done today', date: TODAY, time: '09:00', completed: true }),
      one({ title: 'Done last week', date: '2026-12-16', completed: true })
    ]);
    const summary = await summaryAt(NOW);

    expect(summary.today).toEqual([['Vitamins', 'Overdue · 8:00 AM', true]]);
    expect(summary.tomorrow).toEqual([
      ['Vitamins', '8:00 AM', false],
      ['Thursday class', '6:00 PM', false]
    ]);
  });

  it('rolls over at midnight: today becomes overdue and tomorrow becomes today', async () => {
    saveReminders([
      one({ title: 'Last thing tonight', date: TODAY, time: '23:59' }),
      one({ title: 'First thing tomorrow', date: TOMORROW, time: '00:00' }),
      one({ title: 'Pack bag', date: TOMORROW })
    ]);

    const before = await summaryAt(new Date(2026, 11, 23, 23, 59, 59));
    expect(before.today).toEqual([['Last thing tonight', '11:59 PM', false]]);
    expect(before.tomorrow).toEqual([
      ['First thing tomorrow', '12:00 AM', false],
      ['Pack bag', null, false]
    ]);
    expect(before.nudge).toBe('Next up: "Last thing tonight" (11:59 PM)');
    expect(before.goodUntil.getTime()).toBe(new Date(2026, 11, 24).getTime());

    const after = await summaryAt(new Date(2026, 11, 24, 0, 0, 0));
    expect(after.today).toEqual([
      ['Last thing tonight', 'Overdue · Dec 23', true],
      ['First thing tomorrow', '12:00 AM', false],
      ['Pack bag', null, false]
    ]);
    expect(after.nudge).toBe('Next up: "First thing tomorrow" (12:00 AM)');
  });

  it('says when it stops being true: the minute after the next reminder, or midnight', async () => {
    saveReminders([
      one({ title: 'Standup', date: TODAY, time: '11:00' }),
      one({ title: 'Lunch', date: TODAY, time: '12:30' })
    ]);
    expect((await summaryAt(NOW)).goodUntil.getTime()).toBe(new Date(2026, 11, 23, 11, 1).getTime());
    expect((await summaryAt(new Date(2026, 11, 23, 11, 1))).goodUntil.getTime()).toBe(
      new Date(2026, 11, 23, 12, 31).getTime()
    );
    expect((await summaryAt(new Date(2026, 11, 23, 12, 31))).goodUntil.getTime()).toBe(
      new Date(2026, 11, 24).getTime()
    );
  });

  it('still builds the card when saved reminders are damaged', async () => {
    saveReminders([
      null,
      7,
      'Buy milk',
      { id: 'no-title', completed: false },
      { id: 'bad-schedule', title: 'Broken schedule', tag: 'General', completed: false, schedule: 'tomorrow' },
      { id: 'bad-date', title: 'Broken date', tag: 'Today', completed: false, schedule: { date: 20261223, repeat: 'none' } },
      { id: 'bad-time', title: 'Broken time', tag: 'General', completed: false, schedule: { date: TODAY, time: '25:99', repeat: 'none' } },
      one({ title: 'Standup', date: TODAY, time: '11:00' })
    ]);
    const summary = await summaryAt(NOW);

    expect(summary.today).toEqual([
      ['Standup', '11:00 AM', false],
      ['Broken date', null, false],
      ['Broken time', null, false],
      ['1 reminder with no date', null, null]
    ]);
    expect(summary.nudge).toBe('Next up: "Standup" (11:00 AM)');
  });

  it('still builds the card when the saved reminders are not a list at all', async () => {
    for (const saved of [{ id: 'not-a-list' }, 'reminders', 12, null]) {
      saveReminders(saved);
      const summary = await summaryAt(NOW);
      expect(summary.today, JSON.stringify(saved)).toEqual([
        ['Clear slate. Add a quick task or start a sprint', null, null]
      ]);
    }
  });
});

describe('what to do right now comes with the Home summary', () => {
  /** Wednesday December 23, 2026, a quarter past ten in the morning. */
  const NOW = new Date(2026, 11, 23, 10, 15);

  beforeEach(() => {
    window.localStorage.clear();
  });

  function saveReminders(reminders: unknown) {
    window.localStorage.setItem(STORAGE_KEYS.REMINDERS, JSON.stringify(reminders));
  }

  function one(id: string, title: string, date: string | null = null, time: string | null = null) {
    return {
      id,
      title,
      tag: 'General',
      completed: false,
      subReminders: [],
      schedule: date === null ? null : { date, time, repeat: 'none' }
    };
  }

  it('offers an overdue task, the best batch, the next task and then the other overdue task, with the tasks to start', async () => {
    saveReminders([
      one('report', 'Write the report', '2026-12-23', '15:00'),
      one('c1', 'Call the dentist'),
      one('c2', 'Call mom back'),
      one('c3', 'Call the plumber'),
      one('meeting', 'Team meeting', '2026-12-23', '08:00'),
      one('plants', 'Water the plants', '2026-12-22')
    ]);
    const { doNow } = await buildBriefingInput(NOW);

    expect(doNow.map((offer) => [offer.key, offer.title, offer.detail, offer.ids, offer.missed])).toEqual([
      ['late:plants', 'Water the plants', 'Overdue · yesterday', ['plants'], false],
      ['batch:ctx:calls', '3 Quick Calls', 'Call the dentist, Call mom back, Call the plumber', ['c1', 'c2', 'c3'], false],
      ['next:report', 'Write the report', 'Next up today at 3:00 PM', ['report'], false],
      ['late:meeting', 'Team meeting', 'Overdue · today at 8:00 AM', ['meeting'], true]
    ]);
  });

  it('agrees with the list beside it on what is overdue, at the very same moment', async () => {
    saveReminders([one('meeting', 'Team meeting', '2026-12-23', '10:15')]);

    const before = await buildBriefingInput(new Date(2026, 11, 23, 10, 15));
    expect(before.localFallback.todayPoints.map((point) => point.late ?? false)).toEqual([false]);
    expect(before.doNow.map((offer) => [offer.kind, offer.missed])).toEqual([['next', false]]);
    // The offer stops being true at the same moment the list does.
    expect(before.goodUntil).toEqual(new Date(2026, 11, 23, 10, 16));

    const after = await buildBriefingInput(before.goodUntil);
    expect(after.localFallback.todayPoints.map((point) => point.late ?? false)).toEqual([true]);
    expect(after.doNow.map((offer) => [offer.kind, offer.missed])).toEqual([['late', true]]);
  });

  it('counts what is behind the doors at the bottom of Home, also when some of it is damaged', async () => {
    saveReminders([one('a', 'Write the report'), { ...one('b', 'Pay rent'), completed: true }, null, { id: 'c' }]);
    window.localStorage.setItem(
      STORAGE_KEYS.NOTES,
      JSON.stringify([{ id: 'n', title: 'Garden', html: '<p>Beans</p>', updatedAt: 1 }])
    );
    expect((await buildBriefingInput(NOW)).totals).toEqual({ openReminders: 1, notes: 1 });
    saveReminders('nonsense');
    expect((await buildBriefingInput(NOW)).totals.openReminders).toBe(0);
  });

  it('offers nothing when nothing is saved, or when what is saved is not a list', async () => {
    expect((await buildBriefingInput(NOW)).doNow).toEqual([]);

    saveReminders({ not: 'a list' });
    expect((await buildBriefingInput(NOW)).doNow).toEqual([]);
  });

  it('still offers the rest when a saved reminder is damaged', async () => {
    saveReminders([null, { id: 'broken', title: 'Broken', completed: false, schedule: { date: 20261223 } }, one('plants', 'Water the plants', '2026-12-22')]);
    const { doNow } = await buildBriefingInput(NOW);
    expect(doNow.map((offer) => offer.key)).toEqual(['late:plants']);
  });
});
