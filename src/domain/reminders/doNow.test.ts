import { describe, expect, it } from 'vitest';
import { suggestDoNow } from './doNow';
import { planDay } from './dayPlan';
import { moveOpenTurn } from './overdue';
import { sprintStepKind } from './sprint';
import type { ReminderItem, ReminderSchedule } from './types';

/** Wednesday December 23, 2026, 10:15 in the morning, on the device's own clock. */
const NOW = new Date(2026, 11, 23, 10, 15);

const on = (date: string | null, time: string | null = null, repeat: ReminderSchedule['repeat'] = 'none') =>
  ({ date, time, repeat }) as ReminderSchedule;

const task = (id: string, title: string, schedule: ReminderSchedule | null = null, more: Partial<ReminderItem> = {}) =>
  ({ id, title, tag: 'General', completed: false, subReminders: [], schedule, ...more }) as ReminderItem;

/** The offers as short lines, to compare a whole list at a glance. */
const lines = (reminders: unknown, now = NOW) =>
  suggestDoNow(reminders, now).map((s) => `${s.kind} | ${s.title} | ${s.detail}`);

describe('what Home offers to do right now', () => {
  it('offers an overdue task first, then the best batch, then the next task of today', () => {
    const reminders = [
      task('next', 'Write the report', on('2026-12-23', '15:00')),
      task('c1', 'Call the dentist'),
      task('c2', 'Call mom back'),
      task('c3', 'Call the plumber'),
      task('meeting', 'Team meeting', on('2026-12-23', '08:00')),
      task('plants', 'Water the plants', on('2026-12-22'))
    ];
    expect(lines(reminders)).toEqual([
      'late | Water the plants | Overdue · yesterday',
      'batch | 3 Quick Calls | Call the dentist, Call mom back, Call the plumber',
      'next | Write the report | Next up today at 3:00 PM',
      // The other overdue task comes after the three, so "Pick another" soon finds something else.
      'late | Team meeting | Overdue · today at 8:00 AM'
    ]);
  });

  it('goes to the batch and the next task before the other overdue tasks, however many there are', () => {
    const reminders = [
      task('a', 'Renew the passport', on('2026-12-18')),
      task('b', 'Send the invoice', on('2026-12-20')),
      task('c', 'Book the car service', on('2026-12-21')),
      task('d', 'Stand-up', on('2026-12-23', '09:00')),
      task('e', 'Tidy the desk', on('2026-12-23')),
      task('c1', 'Call the dentist'),
      task('c2', 'Call mom back')
    ];
    expect(suggestDoNow(reminders, NOW).map((s) => s.key)).toEqual([
      'late:a',
      'batch:ctx:calls',
      'next:e',
      'late:b',
      'late:c',
      'late:d'
    ]);
  });

  it('offers only overdue tasks, one after the other, when there is no batch and nothing else today', () => {
    const reminders = [task('b', 'Send the invoice', on('2026-12-20')), task('a', 'Renew the passport', on('2026-12-18'))];
    expect(suggestDoNow(reminders, NOW).map((s) => s.key)).toEqual(['late:a', 'late:b']);
  });

  it('leaves out a missed time that a quick sprint would start the timer for: a time but no day', () => {
    const reminders = [
      // Tagged Today, with a time and no day. Home counts it as today's, and by 10:15 as overdue.
      task('tagged', 'Morning pages', on(null, '08:00'), { tag: 'Today' }),
      task('plants', 'Water the plants', on('2026-12-22'))
    ];
    expect(planDay(reminders, NOW).today.map((planned) => [planned.reminder.id, planned.late])).toEqual([['tagged', true]]);
    // Neither as an overdue task with "Start 2 minutes", nor a second time as the next task.
    expect(lines(reminders)).toEqual(['late | Water the plants | Overdue · yesterday']);
    expect(suggestDoNow(reminders.slice(0, 1), NOW)).toEqual([]);
  });

  it('asks about one that comes every day once its time of today is over, also with its start day cleared', () => {
    const standUp = task('daily', 'Stand-up', on(null, '09:00', 'daily'));
    expect(lines([standUp])).toEqual(['late | Stand-up | Overdue · today at 9:00 AM']);
    expect(sprintStepKind(standUp, NOW)).toBe('decide');
    expect(suggestDoNow([standUp], NOW)[0].missed).toBe(true);
  });

  it('offers a missed turn that was moved to today once, and not together with its own rhythm', () => {
    const moved = moveOpenTurn(task('grandma', 'Call grandma', on('2024-12-22', null, 'yearly')), '2026-12-23', NOW, 'once');
    expect(moved).toHaveLength(2);
    expect(lines(moved)).toEqual(['next | Call grandma | Due today']);
  });

  it('offers a task with a time but no day as the next task while its time is still to come', () => {
    const reminders = [task('tagged', 'Morning pages', on(null, '15:00'), { tag: 'Today' })];
    expect(suggestDoNow(reminders, NOW)).toEqual([
      {
        key: 'next:tagged',
        kind: 'next',
        title: 'Morning pages',
        detail: 'Next up today at 3:00 PM',
        ids: ['tagged'],
        missed: false
      }
    ]);
  });

  it('matches every offer to the window that opens for it, whatever the schedule looks like', () => {
    const dates = [null, '2026-12-01', '2026-12-22', '2026-12-23', '2026-12-24', 'not a date'];
    const times = [null, '08:00', '10:15', '10:16', '15:00', 'soon'];
    const repeats: ReminderSchedule['repeat'][] = ['none', 'daily', 'weekdays', 'weekly', 'monthly', 'yearly'];
    const tags = ['General', 'Today', 'Urgent'] as const;
    const seen = { timer: 0, question: 0, leftOut: 0 };

    for (const date of dates) {
      for (const time of times) {
        for (const repeat of repeats) {
          for (const tag of tags) {
            const one = task('one', 'Review the budget', on(date, time, repeat), { tag });
            const what = JSON.stringify({ date, time, repeat, tag });
            const plan = planDay([one], NOW);
            const planned = [...plan.earlier, ...plan.today].find((entry) => entry.reminder.id === 'one');
            const timePassed = Boolean(planned?.late && planned.minutes !== null);
            const offers = suggestDoNow([one], NOW);

            // One task is offered once at most, never as overdue and as next at the same time.
            expect([what, offers.length <= 1]).toEqual([what, true]);
            if (offers.length === 0) {
              if (planned) seen.leftOut += 1;
              continue;
            }
            const [offer] = offers;
            // "Done or move it" exactly when the sprint asks its question.
            expect([what, offer.missed]).toEqual([what, sprintStepKind(one, NOW) === 'decide']);
            // "Start 2 minutes" never for a time that has passed, and an overdue line never for one still to come.
            if (!offer.missed) expect([what, timePassed]).toEqual([what, false]);
            if (offer.kind === 'next') expect([what, planned?.late]).toEqual([what, false]);
            if (offer.kind === 'late') expect([what, planned?.late]).toEqual([what, true]);
            seen[offer.missed ? 'question' : 'timer'] += 1;
          }
        }
      }
    }
    // The sweep really met all three: started, asked about, and left out.
    expect(seen.timer).toBeGreaterThan(50);
    expect(seen.question).toBeGreaterThan(20);
    expect(seen.leftOut).toBeGreaterThan(5);
  });

  it('keeps a call whose time has passed in the batch, and also offers it on its own', () => {
    const reminders = [
      task('c1', 'Call the dentist', on('2026-12-23', '08:00')),
      task('c2', 'Call mom back'),
      task('c3', 'Call the plumber')
    ];
    expect(suggestDoNow(reminders, NOW)).toEqual([
      {
        key: 'late:c1',
        kind: 'late',
        title: 'Call the dentist',
        detail: 'Overdue · today at 8:00 AM',
        ids: ['c1'],
        missed: true
      },
      {
        // The batch is as on the Reminders page: all three, and the sprint asks about the
        // first one instead of starting its timer.
        key: 'batch:ctx:calls',
        kind: 'batch',
        title: '3 Quick Calls',
        detail: 'Call the dentist, Call mom back, Call the plumber',
        ids: ['c1', 'c2', 'c3'],
        missed: false
      }
    ]);
    expect(sprintStepKind(reminders[0], NOW)).toBe('decide');
  });

  it('counts a task as overdue from the minute after its time, to the minute', () => {
    const reminders = [task('meeting', 'Team meeting', on('2026-12-23', '10:15'))];
    // Still the same minute, half a minute in: it is due now, not overdue.
    expect(suggestDoNow(reminders, new Date(2026, 11, 23, 10, 15, 30)).map((s) => s.key)).toEqual(['next:meeting']);
    expect(suggestDoNow(reminders, new Date(2026, 11, 23, 10, 15, 59, 999)).map((s) => s.key)).toEqual(['next:meeting']);
    expect(suggestDoNow(reminders, new Date(2026, 11, 23, 10, 16, 0)).map((s) => s.key)).toEqual(['late:meeting']);
  });

  it('puts what was left from earlier days before what turned late today, oldest first', () => {
    const reminders = [
      task('today', 'Stand-up', on('2026-12-23', '09:00')),
      task('yesterday', 'Send the invoice', on('2026-12-22', '14:00')),
      task('older', 'Renew the passport', on('2026-12-20'))
    ];
    expect(lines(reminders)).toEqual([
      'late | Renew the passport | Overdue · Dec 20',
      'late | Send the invoice | Overdue · yesterday at 2:00 PM',
      'late | Stand-up | Overdue · today at 9:00 AM'
    ]);
  });

  it('names the year of a task left over from another year', () => {
    expect(lines([task('old', 'File the taxes', on('2025-04-15'))])).toEqual([
      'late | File the taxes | Overdue · Apr 15, 2025'
    ]);
  });

  it('marks a late task with a time of day as missed, and no other', () => {
    const reminders = [
      task('meeting', 'Team meeting', on('2026-12-23', '08:00')),
      task('call', 'Dentist appointment', on('2026-12-22', '14:00')),
      task('plants', 'Water the plants', on('2026-12-22')),
      task('later', 'Write the report', on('2026-12-23', '15:00'))
    ];
    const missed = Object.fromEntries(suggestDoNow(reminders, NOW).map((s) => [s.key, s.missed]));
    expect(missed).toEqual({
      'late:call': true,
      'late:plants': false,
      'late:meeting': true,
      'next:later': false
    });
  });

  it('turns the next task into a missed one the minute after its time', () => {
    const reminders = [task('meeting', 'Team meeting', on('2026-12-23', '10:15'))];
    expect(suggestDoNow(reminders, new Date(2026, 11, 23, 10, 15))).toEqual([
      { key: 'next:meeting', kind: 'next', title: 'Team meeting', detail: 'Next up today at 10:15 AM', ids: ['meeting'], missed: false }
    ]);
    expect(suggestDoNow(reminders, new Date(2026, 11, 23, 10, 16))).toEqual([
      { key: 'late:meeting', kind: 'late', title: 'Team meeting', detail: 'Overdue · today at 10:15 AM', ids: ['meeting'], missed: true }
    ]);
  });

  it('starts a batch with its tasks in the order they are saved, and says what is in it', () => {
    const reminders = [
      task('c1', 'Call the dentist'),
      task('other', 'Buy milk'),
      task('c2', 'Call mom back'),
      task('done', 'Call the bank', null, { completed: true }),
      task('c3', 'Call the plumber'),
      task('c4', 'Call the school'),
      task('c5', 'Call the landlord')
    ];
    expect(suggestDoNow(reminders, NOW)).toEqual([
      {
        key: 'batch:ctx:calls',
        kind: 'batch',
        title: '5 Quick Calls',
        detail: 'Call the dentist, Call mom back, Call the plumber and 2 more',
        ids: ['c1', 'c2', 'c3', 'c4', 'c5'],
        missed: false
      }
    ]);
  });

  it('offers no batch for a single task of a kind', () => {
    expect(lines([task('c1', 'Call the dentist'), task('m', 'Buy milk')])).toEqual([]);
  });

  it('offers the first task of today without a time when nothing with a time is ahead', () => {
    const reminders = [
      task('untimed', 'Tidy the desk', on('2026-12-23')),
      task('tagged', 'Pay the rent', null, { tag: 'Urgent' }),
      task('late', 'Team meeting', on('2026-12-23', '08:00'))
    ];
    expect(lines(reminders)).toEqual([
      'late | Team meeting | Overdue · today at 8:00 AM',
      'next | Tidy the desk | Due today'
    ]);
  });

  it('counts a task tagged Today with no date of its own as due today', () => {
    expect(lines([task('tagged', 'Pay the rent', null, { tag: 'Today' })])).toEqual([
      'next | Pay the rent | Due today'
    ]);
  });

  it('prefers the task with a time that is still ahead over one without a time', () => {
    const reminders = [
      task('untimed', 'Tidy the desk', on('2026-12-23')),
      task('later', 'Write the report', on('2026-12-23', '15:00')),
      task('sooner', 'Lunch with Sam', on('2026-12-23', '12:30'))
    ];
    expect(lines(reminders)).toEqual(['next | Lunch with Sam | Next up today at 12:30 PM']);
  });

  it('offers one that repeats for its turn of today, also when the one of yesterday was never ticked', () => {
    // Every day at 3:00 PM. Its time is still to come, so nothing is late and a sprint starts the timer.
    const daily = task('daily', 'Take the medicine', on('2026-12-22', '15:00', 'daily'));
    const reminders = [daily, task('later', 'Write the report', on('2026-12-23', '16:00'))];
    expect(planDay(reminders, NOW).nextUp?.reminder.id).toBe('daily');
    expect(sprintStepKind(daily, NOW)).toBe('timer');
    expect(lines(reminders)).toEqual(['next | Take the medicine | Next up today at 3:00 PM']);
    // A minute after it, "Done or move it?" is the right question.
    const after = new Date(2026, 11, 23, 15, 1);
    expect(sprintStepKind(daily, after)).toBe('decide');
    expect(suggestDoNow([daily], after)).toMatchObject([{ kind: 'late', missed: true }]);
  });

  it('offers nothing when nothing is worth offering', () => {
    expect(suggestDoNow([], NOW)).toEqual([]);
    expect(suggestDoNow(null, NOW)).toEqual([]);
    expect(suggestDoNow('not a list', NOW)).toEqual([]);
    // Tasks with no date that do not go together, a task for tomorrow, and a finished one.
    expect(
      suggestDoNow(
        [
          task('a', 'Buy milk'),
          task('b', 'Renew the passport'),
          task('c', 'Write the report', on('2026-12-24', '09:00')),
          task('d', 'Team meeting', on('2026-12-23', '08:00'), { completed: true })
        ],
        NOW
      )
    ).toEqual([]);
  });

  it('never offers a finished task, alone or in a batch', () => {
    const reminders = [
      task('c1', 'Call the dentist', null, { completed: true }),
      task('c2', 'Call mom back'),
      task('c3', 'Call the plumber', null, { completed: true }),
      task('late', 'Water the plants', on('2026-12-22'), { completed: true })
    ];
    expect(suggestDoNow(reminders, NOW)).toEqual([]);
  });

  it('still offers the rest when saved tasks are damaged', () => {
    const reminders = [
      null,
      'a string',
      { id: 7, title: 'No proper id' },
      { id: 'no-title', completed: false },
      task('blank', '   ', on('2026-12-22')),
      task('odd', 'Odd schedule', { date: 'not a date', time: 'never', repeat: 'none' } as ReminderSchedule),
      task('plants', 'Water the plants', on('2026-12-22')),
      task('c1', 'Call the dentist'),
      { id: 'c0', title: 'Call nobody', completed: 'no' },
      task('c2', 'Call mom back')
    ];
    expect(lines(reminders)).toEqual([
      'late | Water the plants | Overdue · yesterday',
      'batch | 2 Quick Calls | Call the dentist, Call mom back'
    ]);
    expect(suggestDoNow(reminders, NOW)[1].ids).toEqual(['c1', 'c2']);
  });

  it('offers a task once when two saved tasks share an id', () => {
    const reminders = [
      task('same', 'Water the plants', on('2026-12-22')),
      task('same', 'Water the plants again', on('2026-12-21'))
    ];
    const offers = suggestDoNow(reminders, NOW);
    expect(offers.map((s) => s.key)).toEqual(['late:same']);
    expect(new Set(offers.map((s) => s.key)).size).toBe(offers.length);
  });

  it('gives the same offers for the same tasks at the same moment, and changes nothing', () => {
    const reminders = [
      task('c1', 'Call the dentist'),
      task('c2', 'Call mom back'),
      task('plants', 'Water the plants', on('2026-12-22'))
    ];
    const before = JSON.stringify(reminders);
    expect(suggestDoNow(reminders, NOW)).toEqual(suggestDoNow(reminders, NOW));
    expect(JSON.stringify(reminders)).toBe(before);
  });

  it('works from a day plan that was already made', () => {
    const reminders = [task('plants', 'Water the plants', on('2026-12-22'))];
    expect(suggestDoNow(reminders, NOW, planDay(reminders, NOW))).toEqual(suggestDoNow(reminders, NOW));
  });

  it('starts a new day at midnight: yesterday\'s next task is late', () => {
    const reminders = [task('report', 'Write the report', on('2026-12-23', '15:00'))];
    expect(lines(reminders, new Date(2026, 11, 24, 0, 0))).toEqual([
      'late | Write the report | Overdue · yesterday at 3:00 PM'
    ]);
  });
});
