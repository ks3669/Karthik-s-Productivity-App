import { describe, expect, it } from 'vitest';
import type { OwnOrder } from '../../../domain/reminders/ownOrder';
import type { ReminderItem, ReminderSchedule } from '../../../domain/reminders/types';
import { placeOnDay, whileCarried } from './calendarPlace';

/** Wednesday December 23, 2026, 9:40. */
const now = new Date(2026, 11, 23, 9, 40);
const TODAY = '2026-12-23';
const FRIDAY = '2026-12-25';

const reminder = (id: string, date: string | null = null, time: string | null = null, more: Partial<ReminderSchedule> = {}): ReminderItem => ({
  id,
  title: id,
  tag: 'General',
  completed: false,
  subReminders: [],
  schedule: date ? { date, time, repeat: 'none', ...more } : null
});

/** Puts the turn of a day between the first `at` of the others and the rest. */
function put(reminders: ReminderItem[], id: string, from: string | null, to: string | null, others: string[], at: number, ownOrder: OwnOrder = {}) {
  const turn = { reminder: reminders.find((one) => one.id === id)!, day: from };
  const place = placeOnDay(turn, to, { ids: others, at }, { reminders, ownOrder, now });
  return { ...place, items: place.items.map(({ reminder: { id: its } }) => its) };
}

describe('a place in the calendar', () => {
  const friday = [reminder('a', FRIDAY), reminder('b', FRIDAY), reminder('nine', FRIDAY, '09:00'), reminder('six', FRIDAY, '18:00')];

  it('is between the two the hand is at, for one without a time', () => {
    const all = [...friday, reminder('new', TODAY)];
    const others = ['nine', 'six', 'a', 'b'];
    expect(put(all, 'new', TODAY, FRIDAY, others, 2)).toMatchObject({ items: ['nine', 'six', 'new', 'a', 'b'], above: 'six', below: 'a' });
    // Above one with a time as well, because it can be done before that.
    expect(put(all, 'new', TODAY, FRIDAY, others, 0)).toMatchObject({ items: ['new', 'nine', 'six', 'a', 'b'], above: null, below: 'nine' });
    expect(put(all, 'new', TODAY, FRIDAY, others, 3)).toMatchObject({ items: ['nine', 'six', 'a', 'new', 'b'], above: 'a', below: 'b' });
    expect(put(all, 'new', TODAY, FRIDAY, others, 4)).toMatchObject({ items: ['nine', 'six', 'a', 'b', 'new'], above: 'b', below: null });
  });

  it('is where the clock wants it, for one with a time, wherever the hand is on that day', () => {
    const all = [...friday, reminder('noon', TODAY, '12:00')];
    const places = [0, 1, 2, 3, 4].map((at) => put(all, 'noon', TODAY, FRIDAY, ['nine', 'six', 'a', 'b'], at));
    for (const place of places) expect(place).toMatchObject({ items: ['nine', 'noon', 'six', 'a', 'b'], above: null, below: null });
    // So nothing is drawn again while the hand goes up and down there.
    expect(new Set(places.map(({ key }) => key)).size).toBe(1);
  });

  it('is the same as before where nothing would change, and another one everywhere else', () => {
    const others = ['nine', 'six', 'a'];
    const home = put(friday, 'b', FRIDAY, FRIDAY, others, 3);
    expect(home).toMatchObject({ items: ['nine', 'six', 'a', 'b'], becomes: { change: {} } });
    expect(put(friday, 'b', FRIDAY, FRIDAY, others, 2).items).toEqual(['nine', 'six', 'b', 'a']);
    expect(put(friday, 'b', FRIDAY, FRIDAY, others, 2).key).not.toBe(home.key);
    expect(put(friday, 'six', FRIDAY, FRIDAY, ['nine', 'a', 'b'], 0).key).toBe(put(friday, 'six', FRIDAY, FRIDAY, ['nine', 'a', 'b'], 3).key);
  });

  it('keeps the order somebody gave that day', () => {
    const all = [...friday, reminder('new')];
    const own: OwnOrder = { [`day:${FRIDAY}`]: ['nine', 'six', 'b', 'a'] };
    expect(put(all, 'new', null, FRIDAY, ['nine', 'six', 'b', 'a'], 3, own).items).toEqual(['nine', 'six', 'b', 'new', 'a']);
  });

  it('counts one that is there with a later turn not as a neighbour, because its own place is on another day', () => {
    // It comes first on Thursday, so on Friday it is only a guest and nobody can be put in order with it.
    const all = [reminder('daily', '2026-12-24', null, { repeat: 'daily' }), reminder('a', FRIDAY), reminder('new', TODAY)];
    expect(put(all, 'new', TODAY, FRIDAY, ['daily', 'a'], 1)).toMatchObject({ above: null, below: 'a' });
    expect(put(all, 'new', TODAY, FRIDAY, ['daily', 'a'], 2)).toMatchObject({ above: 'a', below: null });
  });

  it('has room on a day where nothing stands, and under "Any day"', () => {
    const all = [reminder('new', TODAY, '15:00'), reminder('x'), reminder('y')];
    expect(put(all, 'new', TODAY, '2026-12-26', [], 0)).toMatchObject({ day: '2026-12-26', items: ['new'] });
    expect(put(all, 'new', TODAY, null, ['x', 'y'], 1)).toMatchObject({ day: null, items: ['x', 'new', 'y'], above: 'x', below: 'y', becomes: { change: { schedule: null } } });
  });

  it('is none on a day that is over, and says why', () => {
    const place = put(friday, 'a', FRIDAY, '2026-12-22', [], 0);
    expect(place).toMatchObject({ becomes: null, items: [], refuses: 'That day is over, so it stays where it was' });
    // Two of those days are two places, or the light would stay on the first one.
    expect(put(friday, 'a', FRIDAY, '2026-12-21', [], 0).key).not.toBe(place.key);
  });
});

describe('what a day shows while something is carried', () => {
  const weekly = reminder('weekly', FRIDAY, null, { repeat: 'weekly', weeklyDays: [5] });
  const turn = (item: ReminderItem, day: string) => ({ reminder: item, day, group: 'later' as const, minutes: null, late: false });
  const idsOf = (shown: ReturnType<typeof whileCarried>) => ({ ...shown, items: shown.items.map(({ reminder: { id } }) => id) });

  it('is all that stands there, as long as the hand is empty', () => {
    const items = [turn(weekly, FRIDAY)];
    expect(whileCarried(FRIDAY, items, null)).toEqual({ items });
  });

  it('is all that will stand there, with a gap for the one in the hand', () => {
    const milk = reminder('milk', TODAY);
    const place = placeOnDay({ reminder: milk, day: TODAY }, FRIDAY, { ids: ['weekly'], at: 1 }, { reminders: [milk, weekly], ownOrder: {}, now });
    const inHand = { id: `milk@${TODAY}`, place };
    expect(idsOf(whileCarried(FRIDAY, [turn(weekly, FRIDAY)], inHand))).toMatchObject({ gap: 'milk', items: ['weekly', 'milk'] });
    expect(idsOf(whileCarried(TODAY, [turn(milk, TODAY)], inHand))).toEqual({ items: [] });
  });

  it('keeps the other turns of a rhythm, so that nobody thinks all of them are gone', () => {
    const inHand = { id: `weekly@${FRIDAY}`, place: null };
    expect(idsOf(whileCarried(FRIDAY, [turn(weekly, FRIDAY)], inHand)).items).toEqual([]);
    expect(idsOf(whileCarried('2027-01-01', [turn(weekly, '2027-01-01')], inHand)).items).toEqual(['weekly']);
  });

  it('is no gap where it cannot stay', () => {
    const milk = reminder('milk', TODAY);
    const place = placeOnDay({ reminder: milk, day: TODAY }, '2026-12-22', { ids: [], at: 0 }, { reminders: [milk], ownOrder: {}, now });
    expect(whileCarried('2026-12-22', [], { id: `milk@${TODAY}`, place })).toEqual({ items: [] });
  });
});
