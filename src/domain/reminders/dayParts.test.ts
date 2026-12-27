import { describe, expect, it } from 'vitest';
import { nowAndAhead, partsOfToday, timeInPart, type DayPartId } from './dayParts';
import { groupByDay, type ListedReminder } from './listGroups';
import type { ReminderItem, ReminderSchedule } from './types';

/** Wednesday December 23, 2026, at this time. */
const at = (hour: number, minute = 0) => new Date(2026, 11, 23, hour, minute);

function reminder(title: string, schedule: ReminderSchedule | null = null, extra: Partial<ReminderItem> = {}): ReminderItem {
  return { id: title, title, tag: 'General', completed: false, subReminders: [], schedule, ...extra };
}
const today = (time: string | null = null): ReminderSchedule => ({ date: '2026-12-23', time, repeat: 'none' });
const titles = (items: readonly ListedReminder[]) => items.map((item) => item.reminder.title);

const reminders = [
  reminder('Midnight', today('00:00')),
  reminder('Plants', today('08:00')),
  reminder('Last of the morning', today('11:59')),
  reminder('Noon', today('12:00')),
  reminder('Dentist', today('15:00')),
  reminder('Five', today('17:00')),
  reminder('Nine', today('21:00')),
  reminder('Last minute', today('23:59')),
  reminder('Milk', today()),
  reminder('Urgent', null, { tag: 'Urgent' }),
  reminder('Yesterday at five', { date: '2026-12-22', time: '17:00', repeat: 'none' }),
  reminder('Tomorrow', { date: '2026-12-24', time: '10:00', repeat: 'none' }),
  reminder('Any day')
];
const parted = (now: Date) => partsOfToday(groupByDay(reminders, now).today, now);

describe('partsOfToday', () => {
  it('puts each reminder into the part of the day its time belongs to', () => {
    const { parts } = parted(at(9, 40));
    expect(parts.map((part) => [part.id, part.name, titles(part.items)])).toEqual([
      ['morning', 'This morning', ['Midnight', 'Plants', 'Last of the morning']],
      ['afternoon', 'This afternoon', ['Noon', 'Dentist']],
      ['evening', 'This evening', ['Five']],
      ['night', 'Tonight', ['Nine', 'Last minute']]
    ]);
  });

  it('keeps what has no time apart, together with what is left over from earlier days', () => {
    expect(titles(parted(at(9, 40)).anyTime)).toEqual(['Yesterday at five', 'Milk', 'Urgent']);
  });

  it('goes by the clock, also when "Today" has an order of its own, which only counts for what has no time', () => {
    const own = [...groupByDay(reminders, at(9, 40)).today].reverse();
    const { parts, anyTime } = partsOfToday(own, at(9, 40));
    expect(parts.map((part) => titles(part.items))).toEqual(parted(at(9, 40)).parts.map((part) => titles(part.items)));
    expect(titles(anyTime)).toEqual(['Urgent', 'Milk', 'Yesterday at five']);
  });

  it('knows which parts have not begun', () => {
    const ahead = (now: Date) => parted(now).parts.map((part) => part.ahead);
    expect(ahead(at(0))).toEqual([false, true, true, true]);
    expect(ahead(at(11, 59))).toEqual([false, true, true, true]);
    expect(ahead(at(12))).toEqual([false, false, true, true]);
    expect(ahead(at(17))).toEqual([false, false, false, true]);
    expect(ahead(at(21))).toEqual([false, false, false, false]);
    expect(ahead(at(23, 59))).toEqual([false, false, false, false]);
  });

  it('shows every reminder of today once', () => {
    for (let hour = 0; hour < 24; hour += 1) {
      const all = groupByDay(reminders, at(hour)).today;
      const { parts, anyTime } = partsOfToday(all, at(hour));
      expect([...parts.flatMap((part) => titles(part.items)), ...titles(anyTime)].sort()).toEqual(titles(all).sort());
    }
  });
});

describe('nowAndAhead', () => {
  const split = (now: Date) => {
    const { name, here, ahead } = nowAndAhead(groupByDay(reminders, now).today, now);
    return [name, titles(here), ...ahead.map((part) => [part.name, titles(part.items)])];
  };

  it('keeps together what can be done now, and lets the rest of the day wait for its hour', () => {
    const [name, here, ...ahead] = split(at(13));
    expect(name).toBe('This afternoon');
    expect(here).toEqual(expect.arrayContaining(['Yesterday at five', 'Plants', 'Noon', 'Dentist', 'Milk', 'Urgent']));
    expect(here).not.toContain('Five');
    expect(ahead).toEqual([['This evening', ['Five']], ['Tonight', ['Nine', 'Last minute']]]);
  });

  it('loses none and shows none twice, at any hour', () => {
    for (let hour = 0; hour < 24; hour += 1) {
      const all = groupByDay(reminders, at(hour)).today;
      const { here, ahead } = nowAndAhead(all, at(hour));
      const shown = [...here, ...ahead.flatMap(({ items }) => items)];
      expect(new Set(shown).size, `${hour}`).toBe(shown.length);
      expect(titles(shown).sort(), `${hour}`).toEqual(titles(all).sort());
    }
  });

  it('has nothing ahead at night', () => {
    expect(split(at(22))).toHaveLength(2);
  });
});

describe('timeInPart', () => {
  it('is the usual time of a part that is still ahead', () => {
    const times = (['morning', 'afternoon', 'evening', 'night'] as DayPartId[]).map((id) => timeInPart(id, at(6)));
    expect(times).toEqual(['09:00', '13:00', '18:00', '21:00']);
  });

  it('is the next half hour once the usual time has passed', () => {
    expect(timeInPart('morning', at(9))).toBe('09:30');
    expect(timeInPart('morning', at(9, 40))).toBe('10:00');
    expect(timeInPart('evening', at(18, 29))).toBe('18:30');
  });

  it('is nothing when no half hour of the part is left', () => {
    expect(timeInPart('morning', at(11, 30))).toBeNull();
    expect(timeInPart('morning', at(15))).toBeNull();
    expect(timeInPart('night', at(23, 29))).toBe('23:30');
    expect(timeInPart('night', at(23, 30))).toBeNull();
  });
});
