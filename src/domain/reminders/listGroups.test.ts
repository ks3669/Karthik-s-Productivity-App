import { describe, expect, it } from 'vitest';
import { planDay } from './dayPlan';
import {
  canTradePlaces,
  foldLater,
  groupByCategory,
  groupByDay,
  inOneList,
  looksImportant,
  onTwoPages,
  type ListedReminder
} from './listGroups';
import { addDays, startOfDay } from './occurrence';
import { toIsoDate } from './schedule';
import type { ReminderCategory, ReminderItem, ReminderSchedule } from './types';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);

function reminder(
  title: string,
  schedule: ReminderSchedule | null = null,
  extra: Partial<ReminderItem> = {}
): ReminderItem {
  return { id: title, title, tag: 'General', completed: false, subReminders: [], schedule, ...extra };
}

const once = (date: string | null, time: string | null = null): ReminderSchedule => ({ date, time, repeat: 'none' });
const repeating = (repeat: ReminderSchedule['repeat'], extra: Partial<ReminderSchedule> = {}): ReminderSchedule => ({
  date: null,
  time: null,
  repeat,
  ...extra
});

const titles = (items: readonly ListedReminder[]) => items.map((item) => item.reminder.title);

/** What dragging one reminder to the place of another does to the saved list (`useReminders`). */
function drag(saved: ReminderItem[], dragged: string, target: string): ReminderItem[] {
  const from = saved.findIndex((item) => item.id === dragged);
  const to = saved.findIndex((item) => item.id === target);
  const next = [...saved];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}

describe('groupByDay: today', () => {
  it('begins with what is late, the oldest first, then goes by the clock, and ends with what has no time', () => {
    const { today } = groupByDay(
      [
        reminder('Buy milk', once('2026-12-23')),
        reminder('Call the dentist', once('2026-12-23', '15:00')),
        reminder('Water the plants', once('2026-12-23', '08:00')),
        reminder('Send the invoice', once('2026-12-22', '17:00')),
        reminder('Return the books', once('2026-12-20')),
        reminder('Team call', once('2026-12-23', '11:30'))
      ],
      NOW
    );
    expect(titles(today)).toEqual([
      'Return the books',
      'Send the invoice',
      'Water the plants',
      'Team call',
      'Call the dentist',
      'Buy milk'
    ]);
    expect(today.map((item) => item.late)).toEqual([true, true, true, false, false, false]);
    expect(today.map((item) => item.day)).toEqual([
      '2026-12-20',
      '2026-12-22',
      '2026-12-23',
      '2026-12-23',
      '2026-12-23',
      '2026-12-23'
    ]);
  });

  it('counts one without a day as today\'s when it is tagged Today or Urgent', () => {
    const { today, anyDay } = groupByDay(
      [
        reminder('For today', null, { tag: 'Today' }),
        reminder('Urgent', null, { tag: 'Urgent' }),
        reminder('Some day')
      ],
      NOW
    );
    expect(titles(today)).toEqual(['For today', 'Urgent']);
    expect(titles(anyDay)).toEqual(['Some day']);
  });

  it('keeps the order given by dragging where the clock has nothing to say', () => {
    const saved = [
      reminder('Milk', once('2026-12-23')),
      reminder('Dentist', once('2026-12-23', '15:00')),
      reminder('Slides', once('2026-12-23')),
      reminder('Plants', once('2026-12-23'))
    ];
    expect(titles(groupByDay(saved, NOW).today)).toEqual(['Dentist', 'Milk', 'Slides', 'Plants']);
    expect(titles(groupByDay(drag(saved, 'Plants', 'Milk'), NOW).today)).toEqual([
      'Dentist',
      'Plants',
      'Milk',
      'Slides'
    ]);
    expect(titles(groupByDay(drag(saved, 'Milk', 'Plants'), NOW).today)).toEqual([
      'Dentist',
      'Slides',
      'Plants',
      'Milk'
    ]);
  });
});

describe('groupByDay: any day', () => {
  // As the app saves them: a new one is put in front, so the oldest is at the end.
  const saved = [reminder('Third'), reminder('Second'), reminder('First')];

  it('shows what has waited longest first, so nothing sinks to the bottom', () => {
    const { anyDay } = groupByDay(saved, NOW);
    expect(titles(anyDay)).toEqual(['First', 'Second', 'Third']);
    expect(anyDay.every((item) => item.day === null && !item.late && item.group === 'anyDay')).toBe(true);
    expect(titles(groupByDay([reminder('Fourth'), ...saved], NOW).anyDay)).toEqual([
      'First',
      'Second',
      'Third',
      'Fourth'
    ]);
  });

  it('puts what looks important on top', () => {
    const { anyDay } = groupByDay([reminder('Third'), reminder('Renew my passport'), reminder('First')], NOW);
    expect(titles(anyDay)).toEqual(['Renew my passport', 'First', 'Third']);
  });

  it('gives a dragged one the place it was dragged to, upwards and downwards', () => {
    expect(titles(groupByDay(drag(saved, 'Third', 'First'), NOW).anyDay)).toEqual(['Third', 'First', 'Second']);
    expect(titles(groupByDay(drag(saved, 'First', 'Third'), NOW).anyDay)).toEqual(['Second', 'Third', 'First']);
    expect(titles(groupByDay(drag(saved, 'First', 'Second'), NOW).anyDay)).toEqual(['Second', 'First', 'Third']);
  });

  it('keeps the time of one that has a time but no day', () => {
    const { anyDay } = groupByDay([reminder('Stretch', once(null, '08:00'))], NOW);
    expect(anyDay[0]).toMatchObject({ day: null, minutes: 480, late: false });
  });
});

describe('groupByDay: later', () => {
  it('goes day by day and by the clock, the ones without a time last', () => {
    const { later } = groupByDay(
      [
        reminder('New year', once('2027-01-01', '09:00')),
        reminder('Read', once('2026-12-24')),
        reminder('Dinner', once('2026-12-24', '19:00')),
        reminder('Train tickets', once('2026-12-24', '10:00')),
        reminder('Call grandpa', once('2026-12-25', '11:00'))
      ],
      NOW
    );
    expect(titles(later)).toEqual(['Train tickets', 'Dinner', 'Read', 'Call grandpa', 'New year']);
    expect(later.every((item) => !item.late && item.group === 'later')).toBe(true);
  });

  it('puts a repeating one under the next day it comes', () => {
    const { today, later } = groupByDay(
      [
        reminder('Swim', repeating('weekly', { date: '2026-12-26', time: '10:00', weeklyDays: [6] })),
        reminder('Rent', repeating('monthly', { date: '2027-01-01', time: '09:00' })),
        // It began yesterday, a Tuesday, but only comes on Mondays. It was never due, so it is not late.
        reminder('Class', repeating('weekly', { date: '2026-12-22', weeklyDays: [1] })),
        reminder('Vitamins', repeating('daily', { date: '2026-12-01', time: '12:00' }))
      ],
      NOW
    );
    expect(later.map((item) => [item.reminder.title, item.day])).toEqual([
      ['Swim', '2026-12-26'],
      ['Class', '2026-12-28'],
      ['Rent', '2027-01-01']
    ]);
    // A daily one is for today. It does not stand under tomorrow as well.
    expect(titles(today)).toEqual(['Vitamins']);
  });

  it('shows a repeating one that was missed as late since its last day, not since it began', () => {
    const { today, later } = groupByDay(
      [reminder('Trash out', repeating('weekly', { date: '2026-11-02', weeklyDays: [1] }))],
      NOW
    );
    expect(today[0]).toMatchObject({ day: '2026-12-21', late: true });
    expect(later).toEqual([]);
  });
});

describe('groupByDay: nothing gets lost', () => {
  const odd = [
    reminder('No schedule at all', undefined),
    reminder('A day that does not exist', once('2026-13-45')),
    reminder('Not a date', once('soon')),
    reminder('Not a time', once('2026-12-24', 'late')),
    reminder('A number as a date', { date: 5 as unknown as string, time: null, repeat: 'none' }),
    reminder('Text as a schedule', 'tomorrow' as unknown as ReminderSchedule),
    reminder('An unknown repeat', repeating('hourly' as ReminderSchedule['repeat'], { date: '2026-12-24' })),
    reminder('Weekly without a day', repeating('weekly')),
    reminder('February 29', repeating('yearly', { date: '2024-02-29' })),
    reminder('Every 200 years', repeating('custom', { date: '2026-01-01', customEvery: 200, customUnit: 'years' })),
    reminder('Weekdays', repeating('weekdays')),
    reminder('The 31st', repeating('monthly', { date: '2026-10-31' })),
    reminder('Every 3 weeks', repeating('custom', { date: '2026-12-23', customEvery: 3, customUnit: 'weeks' })),
    reminder('Starts next month', repeating('daily', { date: '2027-01-10', time: '07:00' })),
    reminder('Urgent with a time that is over', once(null, '08:00'), { tag: 'Urgent' }),
    reminder('Same id', null, { id: 'twice' }),
    reminder('Same id, second one', null, { id: 'twice' })
  ];

  it('shows every open reminder exactly once, on every day of a year', () => {
    for (let day = 0; day < 370; day += 1) {
      for (const [hour, minute] of [[0, 0], [9, 40], [23, 59]]) {
        const start = addDays(startOfDay(NOW), day);
        const now = new Date(start.getFullYear(), start.getMonth(), start.getDate(), hour, minute);
        const shown = titles(inOneList(groupByDay(odd, now)));
        expect(shown.sort(), now.toString()).toEqual(odd.map((item) => item.title).sort());
      }
    }
    // More than a thousand moments: about a second alone, and several on a machine that is busy.
  }, 60_000);

  it('puts what has no day that can be read under any day', () => {
    const { anyDay } = groupByDay(odd, NOW);
    expect(titles(anyDay)).toEqual(expect.arrayContaining([
      'A day that does not exist',
      'Not a date',
      'A number as a date',
      'Text as a schedule',
      'Weekly without a day',
      'An unknown repeat'
    ]));
  });

  it('says the same as Home about what is late, for today and for tomorrow', () => {
    const plan = planDay(odd, NOW);
    const { today, later } = groupByDay(odd, NOW);
    const tomorrow = toIsoDate(addDays(NOW, 1));
    expect(titles(today)).toEqual([...plan.earlier, ...plan.today].map((task) => task.reminder.title));
    // Home also names what comes again tomorrow. Here that stands under today once.
    const onlyTomorrow = plan.tomorrow.map((task) => task.reminder.title).filter((title) => !titles(today).includes(title));
    expect(titles(later.filter((item) => item.day === tomorrow))).toEqual(onlyTomorrow);
  });

  it('leaves out what is done, and what is not a reminder', () => {
    const { today, anyDay, later } = groupByDay(
      [null, 7, 'text', {}, { id: 'x' }, reminder('Done', null, { completed: true }), reminder('Open')],
      NOW
    );
    expect(titles([...today, ...anyDay, ...later])).toEqual(['Open']);
    expect(groupByDay(undefined, NOW)).toEqual({ today: [], anyDay: [], later: [] });
  });

  it('changes nothing that it is given', () => {
    const before = JSON.stringify(odd);
    const frozen = Object.freeze(odd.map((item) => Object.freeze({ ...item })));
    expect(titles(inOneList(groupByDay(frozen, NOW)))).toHaveLength(odd.length);
    expect(JSON.stringify(odd)).toBe(before);
  });
});

describe('looksImportant', () => {
  it('goes by whole words', () => {
    const important = (title: string) => looksImportant(reminder(title));
    expect(['Renew my passport', 'TAX return', 'Doctor’s letter', 'Two exams', 'Pay the parking fine'].map(important)).toEqual(
      [true, true, true, true, true]
    );
    expect(['Buy a taxi toy', 'Any day is fine', 'Examine the photos', 'Water the plants'].map(important)).toEqual(
      [false, false, false, false]
    );
  });
});

describe('groupByCategory', () => {
  const inCategory = (title: string, category: ReminderCategory | null | undefined, schedule?: ReminderSchedule) =>
    reminder(title, schedule, { category });

  it('keeps late, today, any day and later in that order inside each category', () => {
    const listed = inOneList(
      groupByDay(
        [
          inCategory('Later', 'home', once('2026-12-30')),
          inCategory('Any day', 'home'),
          inCategory('Today', 'home', once('2026-12-23')),
          inCategory('Late', 'home', once('2026-12-20')),
          inCategory('Report', 'work')
        ],
        NOW
      )
    );
    const groups = groupByCategory(listed);
    expect(groups.map((group) => group.category)).toEqual([
      'work',
      'finance',
      'home',
      'health',
      'errands',
      'travel',
      'study',
      null
    ]);
    expect(titles(groups[0].items)).toEqual(['Report']);
    expect(titles(groups[2].items)).toEqual(['Late', 'Today', 'Any day', 'Later']);
    expect(groups[1].items).toEqual([]);
  });

  it('counts a missing or unknown category as none', () => {
    const listed = inOneList(
      groupByDay([inCategory('None', null), inCategory('Missing', undefined), inCategory('Unknown', 'pets' as ReminderCategory)], NOW)
    );
    expect(titles(groupByCategory(listed)[7].items).sort()).toEqual(['Missing', 'None', 'Unknown']);
  });
});

describe('onTwoPages', () => {
  /** Groups with this many lines each. */
  const groups = (...lines: number[]) => lines.map((count, id) => ({ id, items: Array.from({ length: count }) }));
  const pages = (...lines: number[]) => onTwoPages(groups(...lines)).map((page) => page.map(({ id }) => id));

  it('makes two pages of about the same length, and keeps the order', () => {
    expect(pages(3, 3, 3, 3)).toEqual([[0, 1], [2, 3]]);
    expect(pages(9, 1, 1)).toEqual([[0], [1, 2]]);
    expect(pages(1, 1, 9)).toEqual([[0, 1], [2]]);
    expect(pages(1, 2, 1)).toEqual([[0, 1], [2]]);
  });

  it('puts a single group on the first page, and nothing on both when there is none', () => {
    expect(pages(5)).toEqual([[0], []]);
    expect(pages()).toEqual([[], []]);
  });
});

describe('canTradePlaces', () => {
  const { today, anyDay, later } = groupByDay(
    [
      reminder('Milk', once('2026-12-23')),
      reminder('Slides', once('2026-12-23')),
      reminder('Dentist', once('2026-12-23', '15:00')),
      reminder('Paint'),
      reminder('Passport'),
      reminder('Lamp'),
      reminder('Read', once('2026-12-24')),
      reminder('Plumber', once('2026-12-24')),
      reminder('Bill', once('2026-12-29'))
    ],
    NOW
  );
  const find = (title: string) =>
    [...today, ...anyDay, ...later].find((item) => item.reminder.title === title) as ListedReminder;
  const trade = (a: string, b: string) => [canTradePlaces(find(a), find(b)), canTradePlaces(find(b), find(a))];

  it('is true where only the own order decides', () => {
    expect(trade('Milk', 'Slides')).toEqual([true, true]);
    expect(trade('Paint', 'Lamp')).toEqual([true, true]);
    expect(trade('Read', 'Plumber')).toEqual([true, true]);
  });

  it('is false where the clock or the group decides', () => {
    expect(trade('Milk', 'Dentist')).toEqual([false, false]);
    expect(trade('Milk', 'Paint')).toEqual([false, false]);
    expect(trade('Passport', 'Lamp')).toEqual([false, false]);
    expect(trade('Read', 'Bill')).toEqual([false, false]);
  });
});

describe('foldLater', () => {
  /** One reminder on each of these days, counted from today. */
  const onDays = (...days: number[]) =>
    groupByDay(days.map((day) => reminder(`Day ${day}`, once(toIsoDate(addDays(NOW, day))))), NOW).later;
  const counts = (...args: Parameters<typeof foldLater>) => {
    const { shown, folded } = foldLater(...args);
    return [shown.length, folded.length];
  };

  it('shows the next seven days, but at least five', () => {
    expect(counts(onDays(1, 2, 3, 4, 5, 6, 7, 20, 30, 40, 50), NOW)).toEqual([7, 4]);
    expect(counts(onDays(1, 20, 30, 40, 50, 60, 70, 80), NOW)).toEqual([5, 3]);
    expect(titles(foldLater(onDays(1, 20, 30, 40, 50, 60, 70, 80), NOW).folded)).toEqual(['Day 60', 'Day 70', 'Day 80']);
  });

  it('shows eight at most, and fourteen where there is room', () => {
    const many = onDays(...Array.from({ length: 20 }, () => 2));
    expect(counts(many, NOW)).toEqual([8, 12]);
    expect(counts(many, NOW, { roomy: true })).toEqual([14, 6]);
  });

  it('does not fold away one or two', () => {
    expect(counts(onDays(1, 20, 30, 40, 50, 60, 70), NOW)).toEqual([7, 0]);
    expect(counts([], NOW)).toEqual([0, 0]);
  });

  it('never folds away an urgent one, or the one somebody is working on', () => {
    const later = onDays(1, 20, 30, 40, 50, 60, 70, 80, 90).map((item, index) =>
      index === 7 ? { ...item, reminder: { ...item.reminder, tag: 'Urgent' as const } } : item
    );
    const { shown, folded } = foldLater(later, NOW, { keep: new Set(['Day 90']) });
    expect(titles(shown)).toEqual(['Day 1', 'Day 20', 'Day 30', 'Day 40', 'Day 50', 'Day 80', 'Day 90']);
    expect(titles(folded)).toEqual(['Day 60', 'Day 70']);
  });
});
