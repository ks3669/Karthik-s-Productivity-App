import { describe, expect, it } from 'vitest';
import { groupByDay, inOneList, type ListedReminder } from './listGroups';
import {
  afterMove,
  daysInOwnOrder,
  hasOwnOrder,
  inOwnOrder,
  ownOrderOn,
  placeAmong,
  wayBack,
  type OrderKey,
  type OwnOrder
} from './ownOrder';
import type { ReminderItem } from './types';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);

/** `'Dentist 15:00'` is a reminder for that day at three, `'Milk'` has a day only. Without a day it is for any day. */
function reminder(words: string, date: string | null = '2026-12-23', more: Partial<ReminderItem> = {}): ReminderItem {
  const [title, time = null] = words.split(' ');
  return {
    id: title,
    title,
    tag: 'General',
    completed: false,
    subReminders: [],
    schedule: date ? { date, time, repeat: 'none' } : null,
    ...more
  };
}
const titles = (items: readonly { reminder: { id: string } }[]) => items.map((item) => item.reminder.id).join(' ');

/** The same as `reorderActiveReminders`: one is taken out and put where the target stood. */
function reorder(order: readonly string[], id: string, target: string | null): string[] {
  if (target === null) return [...order];
  const to = order.indexOf(target);
  const next = order.filter((other) => other !== id);
  next.splice(to, 0, id);
  return next;
}

describe('inOwnOrder', () => {
  /** In the order of the clock. */
  const byClock = (...words: string[]) =>
    groupByDay(words.map((one) => reminder(one)), NOW).today;

  it('leaves a group alone that nobody put in order', () => {
    const day = byClock('Team 11:30', 'Dentist 15:00', 'Milk');
    expect(inOwnOrder(day, undefined)).toEqual(day);
  });

  it('lets the own order win over the clock', () => {
    expect(titles(inOwnOrder(byClock('Team 11:30', 'Dentist 15:00', 'Milk'), ['Milk', 'Dentist', 'Team']))).toBe('Milk Dentist Team');
  });

  it('puts a new one in front of the one that comes next by the clock, or at the end', () => {
    const own = ['Parcel', 'Team', 'Dentist'];
    expect(titles(inOwnOrder(byClock('Team 11:30', 'Lunch 12:30', 'Dentist 15:00', 'Parcel 18:00'), own))).toBe('Parcel Team Lunch Dentist');
    expect(titles(inOwnOrder(byClock('Team 11:30', 'Lunch 12:30', 'Walk 13:00', 'Dentist 15:00', 'Parcel 18:00', 'Milk'), own))).toBe(
      'Parcel Team Lunch Walk Dentist Milk'
    );
  });

  it('gives one that was away its place again', () => {
    const own = ['Dentist', 'Milk', 'Team'];
    expect(titles(inOwnOrder(byClock('Team 11:30', 'Dentist 15:00'), own))).toBe('Dentist Team');
    expect(titles(inOwnOrder(byClock('Team 11:30', 'Dentist 15:00', 'Milk'), own))).toBe('Dentist Milk Team');
  });

  it('shows every one once, whoever is new or gone, and also two with the same id', () => {
    const day = byClock('A 10:00', 'B 11:00', 'B 12:00', 'C 13:00', 'D');
    for (const own of ['', 'x', 'D', 'B', 'C A', 'B x A', 'D C B A', 'y D x B']) {
      const shown = inOwnOrder(day, own.split(' '));
      expect(shown).toHaveLength(day.length);
      expect(new Set(shown)).toEqual(new Set(day));
    }
  });

  it('only moves what has no time where the clock still counts', () => {
    const day = byClock('Team 11:30', 'Dentist 15:00', 'Milk', 'Slides');
    const own = ['Slides', 'Dentist', 'Milk', 'Team'];
    expect(titles(inOwnOrder(day, own))).toBe('Slides Dentist Milk Team');
    expect(titles(inOwnOrder(day, own, { clockCounts: true }))).toBe('Slides Team Milk Dentist');
  });
});

describe('the own order of the groups', () => {
  const saved = [
    reminder('Milk'),
    reminder('Dentist 15:00', '2026-12-23', { category: 'health' }),
    reminder('Slides'),
    reminder('Team 11:30'),
    reminder('Train 10:00', '2026-12-24'),
    reminder('Dinner 19:00', '2026-12-24', { category: 'health' }),
    reminder('Swim 10:00', '2026-12-26', { category: 'health' }),
    // As the app saves them, the newest one is in front.
    reminder('Lamp', null),
    reminder('Passport', null),
    reminder('Paint', null)
  ];
  /** Moves one the way the page does: in the saved list, and in the group. */
  const move = (list: ReminderItem[], own: OwnOrder, key: OrderKey, id: string, targetId: string) => {
    const ids = reorder(list.map((one) => one.id), id, targetId);
    return {
      list: ids.map((one) => list.find((item) => item.id === one)!),
      own: afterMove(own, list, { id, targetId, key }, NOW)
    };
  };
  const show = (list: ReminderItem[], own: OwnOrder) => {
    const { today, anyDay, later } = daysInOwnOrder(groupByDay(list, NOW), own);
    return [today, anyDay, later].map(titles);
  };

  it('is the order of the clock as long as nothing was moved', () => {
    expect(show(saved, {})).toEqual(['Team Dentist Milk Slides', 'Passport Paint Lamp', 'Train Dinner Swim']);
    expect(hasOwnOrder(groupByDay(saved, NOW), {})).toBe(false);
  });

  it('puts one where another one of its group stands, against the clock, upwards and downwards', () => {
    const up = move(saved, {}, 'today', 'Milk', 'Team');
    expect(show(up.list, up.own)[0]).toBe('Milk Team Dentist Slides');
    const down = move(up.list, up.own, 'today', 'Team', 'Slides');
    expect(show(down.list, down.own)).toEqual(['Milk Dentist Slides Team', 'Passport Paint Lamp', 'Train Dinner Swim']);
    expect(hasOwnOrder(groupByDay(down.list, NOW), down.own)).toBe(true);
  });

  it('keeps each day and each category apart', () => {
    const day = move(saved, {}, 'day:2026-12-24', 'Dinner', 'Train');
    expect(show(day.list, day.own)[2]).toBe('Dinner Train Swim');
    const category = move(day.list, day.own, 'category:health', 'Swim', 'Dentist');
    expect(category.own).toEqual({
      'day:2026-12-24': ['Dinner', 'Train'],
      'category:health': ['Swim', 'Dentist', 'Dinner']
    });
    expect(show(category.list, category.own)).toEqual(show(day.list, day.own));
  });

  it('needs no list where the saved order says it already, so other devices can still change it', () => {
    const milk = move(saved, {}, 'today', 'Slides', 'Milk');
    expect(show(milk.list, milk.own)[0]).toBe('Team Dentist Slides Milk');
    expect(milk.own).toEqual({});
    // "Any day" begins with the oldest one, which is the last one of the saved list.
    const lamp = move(saved, {}, 'anyDay', 'Lamp', 'Paint');
    expect(show(lamp.list, lamp.own)[1]).toBe('Passport Lamp Paint');
    expect(lamp.own).toEqual({});
  });

  it('forgets the list of a group once everything is back where the clock has it', () => {
    const there = move(saved, {}, 'today', 'Dentist', 'Team');
    expect(show(there.list, there.own)[0]).toBe('Dentist Team Milk Slides');
    const back = move(there.list, there.own, 'today', 'Dentist', 'Team');
    expect(show(back.list, back.own)[0]).toBe('Team Dentist Milk Slides');
    expect(back.own).toEqual({});
  });

  it('changes nothing when one of the two is not there any more', () => {
    const own = { today: ['Slides', 'Team'] };
    expect(show(saved, afterMove(own, saved, { id: 'gone', targetId: 'Milk', key: 'today' }, NOW))).toEqual(show(saved, own));
  });

  it('is only there while it can be seen', () => {
    const { list, own } = move(saved, {}, 'today', 'Milk', 'Team');
    const done = list.map((one) => (one.id === 'Milk' ? { ...one, completed: true } : one));
    expect(hasOwnOrder(groupByDay(list, NOW), own)).toBe(true);
    expect(hasOwnOrder(groupByDay(done, NOW), own)).toBe(false);
  });

  it('goes along when tomorrow becomes today, and days that are over are forgotten', () => {
    const own: OwnOrder = {
      today: ['Milk', 'Team'],
      anyDay: ['Lamp', 'Passport', 'Paint'],
      'day:2026-12-24': ['Dinner', 'Train'],
      'day:2026-12-26': ['Swim'],
      'category:health': ['Swim', 'Dentist', 'Dinner']
    };
    expect(ownOrderOn(own, '2026-12-23')).toEqual(own);
    expect(ownOrderOn(own, '2026-12-24')).toEqual({
      today: ['Dinner', 'Train'],
      anyDay: own.anyDay,
      'day:2026-12-26': ['Swim'],
      'category:health': own['category:health']
    });
    // Nothing was put in order for the 25th, so the order of today goes on.
    expect(ownOrderOn(own, '2026-12-25')).toEqual({
      today: ['Milk', 'Team'],
      anyDay: own.anyDay,
      'day:2026-12-26': ['Swim'],
      'category:health': own['category:health']
    });
  });

  it('hides nobody', () => {
    const own: OwnOrder = { today: ['Slides', 'x'], anyDay: ['Lamp'], 'day:2026-12-24': ['Dinner', 'Swim'] };
    const all = (items: ListedReminder[]) => items.map((item) => item.reminder.id).sort();
    const groups = groupByDay(saved, NOW);
    expect(all(inOneList(daysInOwnOrder(groups, own)))).toEqual(all(inOneList(groups)));
  });
});

describe('the way back to an old place', () => {
  it('brings every one back from wherever it was put', () => {
    const before = ['a', 'b', 'c', 'd', 'e'];
    for (const id of before) {
      for (const target of before) {
        const moved = reorder(before, id, target === id ? null : target);
        expect(reorder(moved, id, wayBack(id, before, moved)).join('')).toBe('abcde');
      }
    }
  });

  it('finds the place by the neighbours that are left, also between new ones', () => {
    // `c` was deleted and put back in front. Meanwhile `b` is gone and `x` is new.
    expect(reorder(['c', 'x', 'a', 'd', 'e'], 'c', wayBack('c', ['a', 'b', 'c', 'd', 'e'], ['c', 'x', 'a', 'd', 'e']))).toEqual(
      ['x', 'a', 'c', 'd', 'e']
    );
    // It was the first one, so it goes back in front of the one that came next.
    expect(reorder(['x', 'b', 'a'], 'a', wayBack('a', ['a', 'b'], ['x', 'b', 'a']))).toEqual(['x', 'a', 'b']);
  });

  it('leaves everything where it is when there is nothing to do', () => {
    expect(wayBack('a', ['a', 'b'], ['a', 'b'])).toBeNull();
    expect(wayBack('a', ['a', 'b'], ['b'])).toBeNull();
    expect(wayBack('a', ['a'], ['a'])).toBeNull();
    expect(placeAmong('a', ['a'], ['x', 'y'])).toBe(2);
  });
});
