import { describe, expect, it } from 'vitest';
import { planDay, type PlannedTask } from './dayPlan';
import { addDays, fallsOnSomeDay, occursOnDate, startOfDay } from './occurrence';
import { isReminderOverdue } from './overdue';
import { toIsoDate } from './schedule';
import type { ReminderItem, ReminderSchedule } from './types';

/** A local date from "YYYY-MM-DD" and an optional "HH:MM". */
function at(date: string, time = '00:00'): Date {
  const [y, m, d] = date.split('-').map(Number);
  const [h, min] = time.split(':').map(Number);
  return new Date(y, m - 1, d, h, min);
}

/** Wednesday December 23, 2026, a quarter past ten in the morning. */
const NOW = at('2026-12-23', '10:15');

function reminder(
  title: string,
  schedule: ReminderSchedule | null = null,
  extra: Partial<ReminderItem> = {}
): ReminderItem {
  return { id: title, title, tag: 'General', completed: false, subReminders: [], schedule, ...extra };
}

const once = (date: string, time: string | null = null): ReminderSchedule => ({ date, time, repeat: 'none' });
const repeating = (repeat: ReminderSchedule['repeat'], extra: Partial<ReminderSchedule> = {}): ReminderSchedule => ({
  date: null,
  time: null,
  repeat,
  ...extra
});

const titles = (tasks: PlannedTask[]) => tasks.map((task) => task.reminder.title);

/** Runs `check` with the computer set to another time zone, then puts the old one back. */
function inTimeZone(zone: string, check: () => void) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  try {
    check();
  } finally {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  }
}

describe('planDay: today in time order', () => {
  it('lists reminders with a time by that time, then the ones without a time in their saved order', () => {
    const plan = planDay(
      [
        reminder('Water plants', null, { tag: 'Today' }),
        reminder('Call the bank', once('2026-12-23', '15:00')),
        reminder('Buy milk', once('2026-12-23')),
        reminder('Standup', once('2026-12-23', '09:00')),
        reminder('Lunch', once('2026-12-23', '12:00'))
      ],
      NOW
    );

    expect(titles(plan.today)).toEqual(['Standup', 'Lunch', 'Call the bank', 'Water plants', 'Buy milk']);
    expect(plan.today.map((task) => task.minutes)).toEqual([540, 720, 900, null, null]);
    expect(plan.today.every((task) => task.day === '2026-12-23')).toBe(true);
  });

  it('keeps the saved order for reminders due at the same time', () => {
    const plan = planDay(
      [
        reminder('Second at nine', once('2026-12-23', '09:00')),
        reminder('First at eight', once('2026-12-23', '08:00')),
        reminder('Third at nine', once('2026-12-23', '09:00'))
      ],
      NOW
    );
    expect(titles(plan.today)).toEqual(['First at eight', 'Second at nine', 'Third at nine']);
  });

  it('orders tomorrow the same way', () => {
    const plan = planDay(
      [
        reminder('Any time tomorrow', once('2026-12-24')),
        reminder('Tomorrow afternoon', once('2026-12-24', '14:30')),
        reminder('Tomorrow morning', once('2026-12-24', '07:00'))
      ],
      NOW
    );
    expect(titles(plan.tomorrow)).toEqual(['Tomorrow morning', 'Tomorrow afternoon', 'Any time tomorrow']);
    expect(plan.tomorrow.every((task) => task.day === '2026-12-24' && !task.late)).toBe(true);
    expect(plan.today).toEqual([]);
  });
});

describe('planDay: late reminders', () => {
  it('marks a reminder late once its time has passed, but not in the minute it is due', () => {
    const reminders = [
      reminder('Nine', once('2026-12-23', '09:00')),
      reminder('Quarter past ten', once('2026-12-23', '10:15')),
      reminder('Sixteen past ten', once('2026-12-23', '10:16'))
    ];
    const late = (now: Date) => planDay(reminders, now).today.map((task) => task.late);

    expect(late(at('2026-12-23', '08:59'))).toEqual([false, false, false]);
    expect(late(at('2026-12-23', '09:00'))).toEqual([false, false, false]);
    expect(late(at('2026-12-23', '09:01'))).toEqual([true, false, false]);
    expect(late(at('2026-12-23', '10:15'))).toEqual([true, false, false]);
    expect(late(at('2026-12-23', '10:16'))).toEqual([true, true, false]);
    expect(late(at('2026-12-23', '23:59'))).toEqual([true, true, true]);
  });

  it('never marks a reminder without a time late on its own day', () => {
    const plan = planDay(
      [reminder('Buy milk', once('2026-12-23')), reminder('Water plants', null, { tag: 'Today' })],
      at('2026-12-23', '23:59')
    );
    expect(plan.today.map((task) => task.late)).toEqual([false, false]);
    expect(plan.earlier).toEqual([]);
  });

  it('lists reminders left over from earlier days, oldest first, with the day they were due', () => {
    const plan = planDay(
      [
        reminder('Yesterday evening', once('2026-12-22', '18:00')),
        reminder('Last year', once('2025-12-31')),
        reminder('Last Saturday', once('2026-12-19')),
        reminder('Today', once('2026-12-23', '11:00'))
      ],
      NOW
    );

    expect(titles(plan.earlier)).toEqual(['Last year', 'Last Saturday', 'Yesterday evening']);
    expect(plan.earlier.map((task) => task.day)).toEqual(['2025-12-31', '2026-12-19', '2026-12-22']);
    expect(plan.earlier.every((task) => task.late)).toBe(true);
    expect(titles(plan.today)).toEqual(['Today']);
  });

  it('orders reminders left over from the same day by time, the ones without a time last', () => {
    const plan = planDay(
      [
        reminder('No time', once('2026-12-22')),
        reminder('Evening', once('2026-12-22', '20:00')),
        reminder('Morning', once('2026-12-22', '06:30'))
      ],
      NOW
    );
    expect(titles(plan.earlier)).toEqual(['Morning', 'Evening', 'No time']);
  });

  it('leaves reminders for later days out of today and out of the late list', () => {
    const plan = planDay(
      [reminder('Friday', once('2026-12-25', '09:00')), reminder('Next year', once('2027-01-02'))],
      NOW
    );
    expect(plan.earlier).toEqual([]);
    expect(plan.today).toEqual([]);
    expect(plan.tomorrow).toEqual([]);
    expect(plan.undatedCount).toBe(0);
  });
});

describe('planDay: around midnight', () => {
  const reminders = [
    reminder('Last thing tonight', once('2026-12-23', '23:59')),
    reminder('First thing tomorrow', once('2026-12-24', '00:00')),
    reminder('Some time tomorrow', once('2026-12-24'))
  ];

  it('keeps each reminder on its own day in the last minute of the day', () => {
    const plan = planDay(reminders, new Date(2026, 11, 23, 23, 59, 59, 999));
    expect(titles(plan.today)).toEqual(['Last thing tonight']);
    expect(plan.today[0].late).toBe(false);
    expect(plan.nextUp?.reminder.title).toBe('Last thing tonight');
    expect(titles(plan.tomorrow)).toEqual(['First thing tomorrow', 'Some time tomorrow']);
    expect(plan.earlier).toEqual([]);
    expect(plan.goodUntil.getTime()).toBe(at('2026-12-24').getTime());
  });

  it('moves everything along one day at the stroke of midnight', () => {
    const plan = planDay(reminders, at('2026-12-24', '00:00'));
    expect(titles(plan.earlier)).toEqual(['Last thing tonight']);
    expect(plan.earlier[0]).toMatchObject({ day: '2026-12-23', late: true });
    expect(titles(plan.today)).toEqual(['First thing tomorrow', 'Some time tomorrow']);
    expect(plan.today.map((task) => task.late)).toEqual([false, false]);
    expect(plan.nextUp?.reminder.title).toBe('First thing tomorrow');
    expect(plan.goodUntil.getTime()).toBe(at('2026-12-24', '00:01').getTime());
    expect(plan.tomorrow).toEqual([]);
  });

  it('rolls over a month end and a year end', () => {
    const plan = planDay(
      [reminder('New year', once('2027-01-01', '08:00')), reminder('Old year', once('2026-12-31', '08:00'))],
      at('2026-12-31', '23:30')
    );
    expect(titles(plan.today)).toEqual(['Old year']);
    expect(titles(plan.tomorrow)).toEqual(['New year']);
  });
});

describe('planDay: repeating reminders', () => {
  it('shows a daily reminder that began earlier as today\'s, at its time', () => {
    const daily = reminder('Vitamins', repeating('daily', { date: '2026-12-01', time: '08:00' }));

    const before = planDay([daily], at('2026-12-23', '07:00'));
    expect(titles(before.today)).toEqual(['Vitamins']);
    expect(before.today[0]).toMatchObject({ day: '2026-12-23', minutes: 480, late: false });
    expect(before.earlier).toEqual([]);
    expect(before.nextUp?.reminder.title).toBe('Vitamins');

    const after = planDay([daily], at('2026-12-23', '09:00'));
    expect(after.today[0].late).toBe(true);
    expect(after.earlier).toEqual([]);
    expect(after.nextUp).toBeNull();
  });

  it('lists a daily reminder under both today and tomorrow', () => {
    const plan = planDay([reminder('Vitamins', repeating('daily', { time: '08:00' }))], NOW);
    expect(titles(plan.today)).toEqual(['Vitamins']);
    expect(titles(plan.tomorrow)).toEqual(['Vitamins']);
    expect(plan.tomorrow[0].late).toBe(false);
  });

  it('does not show a repeat before its start date', () => {
    const plan = planDay([reminder('New habit', repeating('daily', { date: '2026-12-24' }))], NOW);
    expect(plan.today).toEqual([]);
    expect(plan.earlier).toEqual([]);
    expect(titles(plan.tomorrow)).toEqual(['New habit']);
  });

  it('shows weekday and weekly reminders only on their days', () => {
    // December 23, 2026 is a Wednesday. December 26 is a Saturday.
    const reminders = [
      reminder('Weekday check-in', repeating('weekdays', { time: '09:30' })),
      reminder('Thursday class', repeating('weekly', { weeklyDays: [4] })),
      reminder('Wednesday bins', repeating('weekly', { weeklyDays: [3] }))
    ];
    const wednesday = planDay(reminders, NOW);
    expect(titles(wednesday.today)).toEqual(['Weekday check-in', 'Wednesday bins']);
    expect(titles(wednesday.tomorrow)).toEqual(['Weekday check-in', 'Thursday class']);

    const saturday = planDay(reminders, at('2026-12-26', '10:15'));
    expect(saturday.today).toEqual([]);
    expect(saturday.tomorrow).toEqual([]);
    expect(saturday.undatedCount).toBe(0);
    // Without a start date nothing says when they began, so nothing can have been missed.
    expect(saturday.earlier).toEqual([]);
  });

  it('lists a missed repeat under earlier days with the day it was last due, not the day it began', () => {
    // Began on Monday November 2 and repeats every week. Never ticked. Today is Wednesday
    // December 23, so the day it was last due is Monday December 21.
    const plan = planDay(
      [reminder('Monday report', repeating('weekly', { date: '2026-11-02', time: '09:00' }))],
      NOW
    );
    expect(titles(plan.earlier)).toEqual(['Monday report']);
    expect(plan.earlier[0]).toMatchObject({ day: '2026-12-21', minutes: 540, late: true });
    expect(plan.today).toEqual([]);
  });

  it('gives the day last due for every kind of repeat', () => {
    // Saturday December 26, 2026. None of these falls on it.
    const plan = planDay(
      [
        reminder('Weekday check-in', repeating('weekdays', { date: '2026-12-01', time: '09:30' })),
        reminder('Tuesdays and Thursdays', repeating('weekly', { date: '2026-12-01', weeklyDays: [2, 4] })),
        reminder('Rent', repeating('monthly', { date: '2026-01-31' })),
        reminder('Birthday', repeating('yearly', { date: '2020-03-08' })),
        reminder('Every third day', repeating('custom', { date: '2026-12-18', customEvery: 3, customUnit: 'days' }))
      ],
      at('2026-12-26', '10:15')
    );
    expect(plan.today).toEqual([]);
    expect(Object.fromEntries(plan.earlier.map((task) => [task.reminder.title, task.day]))).toEqual({
      'Weekday check-in': '2026-12-25',
      'Tuesdays and Thursdays': '2026-12-24',
      // November has no 31st, so it fell on November 30.
      Rent: '2026-11-30',
      Birthday: '2026-03-08',
      'Every third day': '2026-12-24'
    });
    expect(plan.earlier.every((task) => task.late)).toBe(true);
  });

  it('orders missed repeats by the day they were last due, so a recent miss is not buried', () => {
    const plan = planDay(
      [
        // Mondays since January. Last due on Monday December 21.
        reminder('Old habit', repeating('weekly', { date: '2026-01-05' })),
        reminder('Last Friday', once('2026-12-18')),
        reminder('Yesterday', once('2026-12-22'))
      ],
      NOW
    );
    expect(plan.earlier.map((task) => [task.reminder.title, task.day])).toEqual([
      ['Last Friday', '2026-12-18'],
      ['Old habit', '2026-12-21'],
      ['Yesterday', '2026-12-22']
    ]);
  });

  it('does not call a repeat late before it has come due even once', () => {
    // Saved on Wednesday December 23 at nine, but set to repeat on Mondays and Fridays, so its
    // first day is Friday. Nothing is open before that, and every page says so.
    const odd = reminder('Odd one', repeating('weekly', { date: '2026-12-23', time: '09:00', weeklyDays: [1, 5] }));
    expect(isReminderOverdue(odd, at('2026-12-23', '10:15'))).toBe(false);
    expect(isReminderOverdue(odd, at('2026-12-24', '10:15'))).toBe(false);
    expect(isReminderOverdue(odd, at('2026-12-25', '10:15'))).toBe(true);

    for (const moment of [at('2026-12-23', '08:00'), at('2026-12-23', '10:15'), at('2026-12-24', '10:15')]) {
      const plan = planDay([odd], moment);
      expect(plan.earlier, moment.toString()).toEqual([]);
      expect(plan.today, moment.toString()).toEqual([]);
      expect(plan.undatedCount, moment.toString()).toBe(0);
      expect(plan.nextUp, moment.toString()).toBeNull();
    }
    expect(titles(planDay([odd], at('2026-12-24', '10:15')).tomorrow)).toEqual(['Odd one']);

    // Friday is its first day. From then on it is like any other reminder.
    const friday = planDay([odd], at('2026-12-25', '10:15'));
    expect(titles(friday.today)).toEqual(['Odd one']);
    expect(friday.today[0]).toMatchObject({ day: '2026-12-25', minutes: 540, late: true });
    expect(friday.earlier).toEqual([]);

    const saturday = planDay([odd], at('2026-12-26', '10:15'));
    expect(saturday.today).toEqual([]);
    expect(saturday.earlier[0]).toMatchObject({ day: '2026-12-25', late: true });
  });

  it('does not call a repeat late when its start day is past but its first day is still ahead', () => {
    // Saved on Wednesday December 16, repeating on Mondays. Friday December 18 is before its first Monday.
    const mondays = reminder('Mondays', repeating('weekly', { date: '2026-12-16', weeklyDays: [1] }));
    expect(isReminderOverdue(mondays, at('2026-12-18', '10:15'))).toBe(false);
    expect(isReminderOverdue(mondays, at('2026-12-22', '10:15'))).toBe(true);

    const friday = planDay([mondays], at('2026-12-18', '10:15'));
    expect(friday.earlier).toEqual([]);
    expect(friday.today).toEqual([]);
    expect(friday.undatedCount).toBe(0);

    expect(titles(planDay([mondays], at('2026-12-21', '10:15')).today)).toEqual(['Mondays']);
    expect(planDay([mondays], at('2026-12-22', '10:15')).earlier[0]).toMatchObject({ day: '2026-12-21', late: true });
  });
});

describe('planDay: finished reminders', () => {
  it('leaves finished reminders out of every list and out of the count', () => {
    const done = { completed: true, completedAt: NOW.getTime() };
    const plan = planDay(
      [
        reminder('Done today', once('2026-12-23', '09:00'), done),
        reminder('Done late', once('2026-12-20'), done),
        reminder('Done tomorrow', once('2026-12-24'), done),
        reminder('Done daily', repeating('daily'), done),
        reminder('Done with no date', null, done),
        reminder('Done and tagged', null, { ...done, tag: 'Urgent' })
      ],
      NOW
    );
    expect(plan.earlier).toEqual([]);
    expect(plan.today).toEqual([]);
    expect(plan.tomorrow).toEqual([]);
    expect(plan.undatedCount).toBe(0);
    expect(plan.nextUp).toBeNull();
  });

  it('drops a reminder from the plan as soon as it is ticked', () => {
    const open = [reminder('Standup', once('2026-12-23', '11:00')), reminder('Lunch', once('2026-12-23', '12:00'))];
    expect(planDay(open, NOW).nextUp?.reminder.title).toBe('Standup');

    const ticked = [{ ...open[0], completed: true }, open[1]];
    const plan = planDay(ticked, NOW);
    expect(titles(plan.today)).toEqual(['Lunch']);
    expect(plan.nextUp?.reminder.title).toBe('Lunch');
  });
});

describe('planDay: reminders with no date', () => {
  it('counts every open reminder that nothing places on a day', () => {
    const plan = planDay(
      [
        reminder('No schedule at all'),
        reminder('Schedule left empty', { date: null, time: null, repeat: 'none' }),
        reminder('A time but no day', { date: null, time: '15:00', repeat: 'none' }),
        reminder('Every week, no day chosen', repeating('weekly')),
        reminder('Every year, no day chosen', repeating('yearly')),
        reminder('Every 2 days, no start', repeating('custom', { customEvery: 2, customUnit: 'days' }))
      ],
      NOW
    );
    expect(plan.undatedCount).toBe(6);
    expect(plan.today).toEqual([]);
    expect(plan.tomorrow).toEqual([]);
  });

  it('counts them however full today is', () => {
    const plan = planDay(
      [
        reminder('Standup', once('2026-12-23', '09:00')),
        reminder('Someday', null),
        reminder('Lunch', once('2026-12-23', '12:00')),
        reminder('One day', null),
        reminder('Left over', once('2026-12-20'))
      ],
      NOW
    );
    expect(titles(plan.today)).toEqual(['Standup', 'Lunch']);
    expect(plan.undatedCount).toBe(2);
  });

  it('puts a reminder with no day under today when it is tagged Today or Urgent, and does not count it', () => {
    const plan = planDay(
      [
        reminder('Tagged today', null, { tag: 'Today' }),
        reminder('Tagged urgent', null, { tag: 'Urgent' }),
        reminder('Tagged today with a time', { date: null, time: '15:00', repeat: 'none' }, { tag: 'Today' }),
        reminder('Tagged general')
      ],
      NOW
    );
    expect(titles(plan.today)).toEqual(['Tagged today with a time', 'Tagged today', 'Tagged urgent']);
    expect(plan.today[0]).toMatchObject({ minutes: 900, late: false });
    expect(plan.undatedCount).toBe(1);
    expect(plan.tomorrow).toEqual([]);
  });

  it('does not count reminders that have a day, whether past, today or still to come', () => {
    const plan = planDay(
      [
        reminder('Past', once('2026-12-01')),
        reminder('Today', once('2026-12-23')),
        reminder('Future', once('2027-03-01')),
        reminder('First of the month', repeating('monthly')),
        reminder('Tagged today but dated later', once('2026-12-30'), { tag: 'Today' })
      ],
      NOW
    );
    expect(plan.undatedCount).toBe(0);
    expect(titles(plan.today)).toEqual(['Today']);
  });
});

describe('planDay: what is next', () => {
  it('names the first reminder today whose time has not passed', () => {
    const plan = planDay(
      [
        reminder('No time', once('2026-12-23')),
        reminder('Afternoon', once('2026-12-23', '15:00')),
        reminder('Missed', once('2026-12-23', '09:00')),
        reminder('Soon', once('2026-12-23', '10:30')),
        reminder('Yesterday', once('2026-12-22', '23:00')),
        reminder('Tomorrow early', once('2026-12-24', '06:00'))
      ],
      NOW
    );
    expect(plan.nextUp?.reminder.title).toBe('Soon');
    expect(plan.nextUp?.late).toBe(false);
  });

  it('names nothing when everything with a time has passed', () => {
    const plan = planDay(
      [
        reminder('Missed', once('2026-12-23', '09:00')),
        reminder('No time', once('2026-12-23')),
        reminder('Yesterday', once('2026-12-22'))
      ],
      NOW
    );
    expect(plan.nextUp).toBeNull();
  });

  it('names nothing on an empty day', () => {
    expect(planDay([], NOW).nextUp).toBeNull();
    expect(planDay([reminder('Someday')], NOW).nextUp).toBeNull();
  });

  it('still names a reminder in the very minute it is due', () => {
    const plan = planDay([reminder('Right now', once('2026-12-23', '10:15'))], new Date(2026, 11, 23, 10, 15, 59));
    expect(plan.nextUp?.reminder.title).toBe('Right now');
  });
});

describe('planDay: when the plan stops being true', () => {
  it('is the minute after the next reminder is due', () => {
    const plan = planDay(
      [reminder('Afternoon', once('2026-12-23', '15:00')), reminder('Soon', once('2026-12-23', '10:30'))],
      NOW
    );
    expect(plan.goodUntil.getTime()).toBe(at('2026-12-23', '10:31').getTime());
  });

  it('is midnight when nothing with a time is ahead', () => {
    const midnight = at('2026-12-24').getTime();
    expect(planDay([], NOW).goodUntil.getTime()).toBe(midnight);
    expect(planDay([reminder('Missed', once('2026-12-23', '09:00'))], NOW).goodUntil.getTime()).toBe(midnight);
    expect(planDay([reminder('No time', once('2026-12-23'))], NOW).goodUntil.getTime()).toBe(midnight);
  });

  it('is midnight for a reminder due in the last minute of the day', () => {
    const plan = planDay([reminder('Late night', once('2026-12-23', '23:59'))], NOW);
    expect(plan.nextUp?.reminder.title).toBe('Late night');
    expect(plan.goodUntil.getTime()).toBe(at('2026-12-24').getTime());
  });

  it('always lies after the moment asked about, so a refresh cannot loop', () => {
    const reminders = [
      reminder('A', once('2026-12-23', '00:00')),
      reminder('B', once('2026-12-23', '10:15')),
      reminder('C', once('2026-12-23', '23:59'))
    ];
    for (let minute = 0; minute < 24 * 60; minute += 1) {
      const now = new Date(2026, 11, 23, 0, minute, 59, 999);
      expect(planDay(reminders, now).goodUntil.getTime(), String(minute)).toBeGreaterThan(now.getTime());
    }
  });

  it('is the next local midnight on days made shorter or longer by a clock change', () => {
    inTimeZone('America/New_York', () => {
      // Clocks go forward on March 8, 2026 and back on November 1, 2026 in New York.
      expect(new Date(2026, 6, 1, 12).getTimezoneOffset()).toBe(240);
      const hour = 60 * 60 * 1000;

      const shortDay = planDay([], at('2026-03-08', '12:00')).goodUntil;
      expect([shortDay.getDate(), shortDay.getHours(), shortDay.getMinutes()]).toEqual([9, 0, 0]);
      expect(shortDay.getTime() - at('2026-03-08').getTime()).toBe(23 * hour);

      const longDay = planDay([], at('2026-11-01', '12:00')).goodUntil;
      expect([longDay.getDate(), longDay.getHours(), longDay.getMinutes()]).toEqual([2, 0, 0]);
      expect(longDay.getTime() - at('2026-11-01').getTime()).toBe(25 * hour);
    });
  });
});

describe('planDay: nothing is lost or shown twice', () => {
  const dates = [null, '2025-12-31', '2026-12-14', '2026-12-22', '2026-12-23', '2026-12-24', '2027-01-05'];
  const times = [null, '00:00', '09:00', '10:15', '23:59'];
  const repeats: Array<Partial<ReminderSchedule> & { repeat: ReminderSchedule['repeat'] }> = [
    { repeat: 'none' },
    { repeat: 'daily' },
    { repeat: 'weekdays' },
    { repeat: 'weekly' },
    { repeat: 'weekly', weeklyDays: [1, 5] },
    { repeat: 'weekly', weeklyDays: [3] },
    { repeat: 'monthly' },
    { repeat: 'yearly' },
    { repeat: 'custom', customEvery: 2, customUnit: 'days' },
    { repeat: 'custom', customEvery: 3, customUnit: 'weeks' }
  ];
  const everyReminder: ReminderItem[] = [];
  for (const tag of ['General', 'Today', 'Urgent'] as const) {
    everyReminder.push(reminder(`${tag} no schedule`, null, { tag }));
    for (const date of dates) {
      for (const time of times) {
        for (const repeat of repeats) {
          const id = `${tag} ${date} ${time} ${JSON.stringify(repeat)}`;
          everyReminder.push(reminder(id, { date, time, ...repeat }, { tag }));
        }
      }
    }
  }
  const moments = [
    at('2026-12-23', '00:00'),
    at('2026-12-23', '09:00'),
    at('2026-12-23', '10:15'),
    at('2026-12-23', '10:16'),
    at('2026-12-23', '23:59'),
    at('2026-12-24', '00:00'),
    at('2026-12-26', '12:00')
  ];

  it('places every open reminder exactly once: late, today, counted as no date, or still to come', () => {
    for (const now of moments) {
      const plan = planDay(everyReminder, now);
      const listed = [...plan.earlier, ...plan.today].map((task) => task.reminder.id);
      expect(new Set(listed).size, now.toString()).toBe(listed.length);

      const stillToCome = everyReminder.filter(
        (item) => !listed.includes(item.id) && fallsOnSomeDay(item.schedule)
      ).length;
      expect(listed.length + plan.undatedCount + stillToCome, now.toString()).toBe(everyReminder.length);
    }
  });

  /** Counting back one day at a time from yesterday to the start date: the last day a schedule fell on. */
  function lastDueByCounting(schedule: ReminderSchedule | null | undefined, today: Date): string | null {
    if (!schedule?.date) return null;
    for (let day = addDays(today, -1); toIsoDate(day) >= schedule.date; day = addDays(day, -1)) {
      if (occursOnDate(schedule, day)) return toIsoDate(day);
    }
    return null;
  }

  it('shows everything that is called overdue, and all of it has really come due', () => {
    for (const now of moments) {
      const plan = planDay(everyReminder, now);
      const today = startOfDay(now);
      const shown = new Set([...plan.earlier, ...plan.today].map((task) => task.reminder.id));
      const overdue = everyReminder.filter((item) => isReminderOverdue(item, now));
      expect(overdue.length, now.toString()).toBeGreaterThan(0);
      for (const item of overdue) {
        const hasComeDue = occursOnDate(item.schedule, today) || lastDueByCounting(item.schedule, today) !== null;
        expect([shown.has(item.id), hasComeDue], `${item.id} at ${now.toString()}`).toEqual([true, true]);
      }
    }
  });

  it('marks what is left from earlier days late, with the last day it was due', () => {
    for (const now of moments) {
      const plan = planDay(everyReminder, now);
      const today = startOfDay(now);
      expect(plan.earlier.length, now.toString()).toBeGreaterThan(0);
      for (const task of plan.earlier) {
        const label = `${task.reminder.id} at ${now.toString()}`;
        expect(task.late, label).toBe(true);
        expect(isReminderOverdue(task.reminder, now), label).toBe(true);
        expect(occursOnDate(task.reminder.schedule, today), label).toBe(false);
        expect(task.day < toIsoDate(today), label).toBe(true);
        expect(task.day, label).toBe(lastDueByCounting(task.reminder.schedule, today));
      }
    }
  });

  it('keeps tomorrow to reminders that really fall tomorrow, with nothing late', () => {
    for (const now of moments) {
      const plan = planDay(everyReminder, now);
      const ids = plan.tomorrow.map((task) => task.reminder.id);
      expect(new Set(ids).size).toBe(ids.length);
      expect(plan.tomorrow.some((task) => task.late)).toBe(false);
    }
  });
});

describe('planDay with damaged data', () => {
  const emptyPlan = { earlier: [], today: [], tomorrow: [], undatedCount: 0, nextUp: null };

  it('gives an empty plan when the saved reminders are not a list', () => {
    for (const saved of [null, undefined, {}, 'reminders', 5, true]) {
      expect(planDay(saved, NOW), JSON.stringify(saved)).toMatchObject(emptyPlan);
    }
  });

  it('skips entries that are not reminders and keeps the rest', () => {
    const plan = planDay(
      [
        null,
        undefined,
        7,
        'Buy milk',
        [],
        {},
        { id: 1, title: 'Number for an id', completed: false },
        { id: 'no-title', completed: false },
        { id: 'title-is-a-number', title: 42, completed: false },
        reminder('Standup', once('2026-12-23', '11:00')),
        reminder('Someday')
      ],
      NOW
    );
    expect(titles(plan.today)).toEqual(['Standup']);
    expect(plan.undatedCount).toBe(1);
    expect(plan.nextUp?.reminder.title).toBe('Standup');
  });

  it('counts a reminder whose schedule cannot be read as having no date', () => {
    const broken: unknown[] = [
      'tomorrow',
      42,
      [],
      { repeat: 'hourly' },
      { date: 20261223, time: '09:00', repeat: 'none' },
      { date: 20261223, time: '09:00', repeat: 'daily' },
      { date: 'garbage', time: null, repeat: 'none' },
      { date: 'garbage', time: null, repeat: 'yearly' },
      { date: null, time: null, repeat: 'weekly', weeklyDays: 'monday' }
    ];
    const reminders = broken.map((schedule, index) =>
      reminder(`Broken ${index}`, schedule as ReminderSchedule)
    );
    const plan = planDay([...reminders, reminder('Standup', once('2026-12-23', '11:00'))], NOW);

    expect(plan.undatedCount).toBe(broken.length);
    expect(titles(plan.today)).toEqual(['Standup']);
    expect(plan.earlier).toEqual([]);
  });

  it('puts a tagged reminder with a broken schedule under today instead of losing it', () => {
    const plan = planDay(
      [reminder('Broken but urgent', { date: 20261223, time: '09:00', repeat: 'none' } as never, { tag: 'Urgent' })],
      NOW
    );
    expect(titles(plan.today)).toEqual(['Broken but urgent']);
    expect(plan.undatedCount).toBe(0);
  });

  it('treats a time it cannot read as no time', () => {
    const badTimes: unknown[] = ['25:99', '9:5', 'noon', '', 900, {}, '09:00:00'];
    const reminders = badTimes.map((time, index) =>
      reminder(`Bad time ${index}`, { date: '2026-12-23', time, repeat: 'none' } as ReminderSchedule)
    );
    const plan = planDay(reminders, at('2026-12-23', '23:59'));

    expect(plan.today).toHaveLength(badTimes.length);
    expect(plan.today.every((task) => task.minutes === null && !task.late)).toBe(true);
    expect(plan.nextUp).toBeNull();
  });

  it('treats any truthy "completed" as finished', () => {
    const plan = planDay(
      [
        reminder('Text yes', once('2026-12-23'), { completed: 'yes' as never }),
        reminder('Number one', once('2026-12-23'), { completed: 1 as never }),
        reminder('Missing flag', once('2026-12-23'), { completed: undefined as never })
      ],
      NOW
    );
    expect(titles(plan.today)).toEqual(['Missing flag']);
  });

  it('skips a reminder that cannot be read at all, without losing the others', () => {
    const booby = reminder('Booby trap');
    Object.defineProperty(booby, 'schedule', {
      get() {
        throw new Error('unreadable');
      }
    });
    const plan = planDay(
      [booby, reminder('Standup', once('2026-12-23', '11:00')), reminder('Yesterday', once('2026-12-22'))],
      NOW
    );
    expect(titles(plan.today)).toEqual(['Standup']);
    expect(titles(plan.earlier)).toEqual(['Yesterday']);
  });

  it('does not change the reminders it is given', () => {
    const reminders = [
      reminder('Standup', once('2026-12-23', '11:00')),
      reminder('Someday'),
      reminder('Vitamins', repeating('daily', { date: '2026-12-01', time: '08:00' }))
    ];
    const copy = structuredClone(reminders);
    planDay(reminders, NOW);
    expect(reminders).toEqual(copy);
  });
});
