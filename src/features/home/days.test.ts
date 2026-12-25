import { describe, expect, it } from 'vitest';
import type { ReminderItem, ReminderSchedule } from '../../domain/reminders/types';
import { homeDays, type DayLine } from './days';

const TODAY = '2026-12-23';
const TOMORROW = '2026-12-24';
/** Wednesday December 23, 2026. */
const at = (hour: number, minute = 0) => new Date(2026, 11, 23, hour, minute);
const NOW = at(10, 15);

const task = (title: string, date: string | null = null, time: string | null = null, more: Partial<ReminderItem> = {}) =>
  ({
    id: title, title, tag: 'General', completed: false, subReminders: [],
    schedule: date === null && time === null ? null : { date, time, repeat: 'none' }, ...more
  }) as ReminderItem;
const repeating = (title: string, schedule: Partial<ReminderSchedule>) =>
  task(title, null, null, { schedule: { date: null, time: null, repeat: 'daily', ...schedule } });
/** One each full hour: "At 11", "At 12" and so on. */
const hourly = (from: number, to: number, day = TODAY) =>
  Array.from({ length: to - from + 1 }, (_, i) => task(`At ${from + i}`, day, `${String(from + i).padStart(2, '0')}:00`));

/** Each line as it reads. A star stands behind what is late. */
const read = (lines: DayLine[]) =>
  lines.map(({ words, when, isLate }) => [words, when].filter(Boolean).join(', ') + (isLate ? ' *' : ''));
const today = (...given: Parameters<typeof homeDays>) => read(homeDays(...given).today);
const tomorrow = (...given: Parameters<typeof homeDays>) => read(homeDays(...given).tomorrow);
const said = (...given: Parameters<typeof homeDays>) => homeDays(...given).said;

describe('today on Home', () => {
  it('has the late ones on top, then goes by the clock, and says when in the fewest words', () => {
    const all = [
      task('Someday'),
      task('Buy milk', TODAY),
      task('Call the bank', TODAY, '15:00'),
      task('Stand-up', TODAY, '09:00'),
      task('Send the invoice', '2026-12-22', '17:00'),
      task('Renew the passport', '2026-12-19'),
      task('Lunch', TODAY, '12:30')
    ];
    expect(today(all, NOW)).toEqual([
      'Renew the passport, since Dec 19 *',
      'Send the invoice, since yesterday *',
      'Stand-up, since 9:00 AM *',
      'Lunch, 12:30 PM',
      'Call the bank, 3:00 PM',
      'Buy milk',
      'Someday, any day'
    ]);
  });

  it('counts one without a day as for today when somebody tagged it so, with its time when it has one', () => {
    const all = [
      task('Tax papers', null, null, { tag: 'Urgent' }),
      task('Morning pages', null, '08:00', { tag: 'Today' }),
      task('Read', null, '20:00')
    ];
    expect(today(all, NOW)).toEqual(['Morning pages, since 8:00 AM *', 'Tax papers', 'Read, any day, 8:00 PM']);
  });

  it('says of one that repeats when it was missed last, and nothing before it has come even once', () => {
    const all = [
      repeating('Weekly review', { repeat: 'weekly', weeklyDays: [1], date: '2026-10-05' }),
      repeating('Gym', { repeat: 'weekly', weeklyDays: [5], date: '2026-12-22' })
    ];
    expect(today(all, NOW)).toEqual(['Weekly review, since Dec 21 *']);
  });

  it('does not list what stands on the start card, and nothing else goes with it', () => {
    const passport = task('Renew the passport', '2026-12-19');
    const all = [passport, task('Lunch', TODAY, '12:30'), task('Someday')];
    expect(today(all, NOW, { onCard: passport })).toEqual(['Lunch, 12:30 PM', 'Someday, any day']);
    expect(today(all, NOW, { onCard: all[2] })).toEqual(['Renew the passport, since Dec 19 *', 'Lunch, 12:30 PM']);
    // Damaged data can hold an id twice. Then only the one on the card is left out.
    const twin = task('Lunch with Nora', TODAY, '13:00', { id: passport.id });
    expect(today([passport, twin], NOW, { onCard: passport })).toEqual(['Lunch with Nora, 1:00 PM']);
  });

  it('keeps the order somebody gave the day by hand on the Reminders page', () => {
    const all = [task('Stand-up', TODAY, '09:00'), task('Lunch', TODAY, '12:30'), task('Buy milk', TODAY), task('Dentist', TOMORROW, '14:30'), task('Pack', TOMORROW)];
    const order = { today: ['Buy milk', 'Stand-up', 'Lunch'], [`day:${TOMORROW}`]: ['Pack', 'Dentist'] };
    expect(today(all, NOW, { order })).toEqual(['Buy milk', 'Stand-up, since 9:00 AM *', 'Lunch, 12:30 PM']);
    expect(tomorrow(all, NOW, { order })).toEqual(['Pack', 'Dentist, 2:30 PM']);
  });

  it('leaves out what is done, and what comes later', () => {
    const all = [task('Old', TODAY, null, { completed: true }), task('Rent', '2027-01-01'), task('Lunch', TODAY, '12:30')];
    expect(today(all, NOW)).toEqual(['Lunch, 12:30 PM']);
  });
});

describe('a day that is too long', () => {
  it('names the three newest from before and counts the others right behind them', () => {
    const before = ['14', '15', '16', '17', '18'].map((day) => task(`From ${day}`, `2026-12-${day}`));
    const all = [...before, task('Lunch', TODAY, '12:30')];
    expect(today(all, NOW)).toEqual([
      'From 16, since Dec 16 *', 'From 17, since Dec 17 *', 'From 18, since Dec 18 *', '2 more from before', 'Lunch, 12:30 PM'
    ]);
    // One of those that are only counted is on the start card. It is not counted as well.
    expect(today(all, NOW, { onCard: before[0] })[3]).toBe('1 more from before');
    expect(today(before, NOW, { onCard: before[4] })).toEqual([
      'From 16, since Dec 16 *', 'From 17, since Dec 17 *', '2 more from before'
    ]);
  });

  it('names eight for today and always the one that comes next', () => {
    expect(today(hourly(11, 19), NOW).slice(-2)).toEqual(['At 18, 6:00 PM', '1 more today']);
    expect(today(hourly(11, 19), at(18, 30))).toEqual([
      'At 11, since 11:00 AM *', 'At 12, since 12:00 PM *', 'At 13, since 1:00 PM *', 'At 14, since 2:00 PM *',
      'At 15, since 3:00 PM *', 'At 16, since 4:00 PM *', 'At 17, since 5:00 PM *', 'At 19, 7:00 PM', '1 more today'
    ]);
    expect(said(hourly(11, 19), at(18, 30))).toBe('Next at 7:00 PM: At 19');
    // With every hour behind us that is one without a time. The sentence names it, so the list has it too.
    const evening = [task('Buy milk', TODAY), ...hourly(9, 17)];
    expect(today(evening, at(18, 30)).slice(-3)).toEqual(['At 15, since 3:00 PM *', 'Buy milk', '2 more today']);
    expect(said(evening, at(18, 30))).toBe('Any time today: Buy milk');
  });

  it('never only counts the first urgent one, however far down or far back it is', () => {
    const urgent = { tag: 'Urgent' as const };
    const all = [...hourly(11, 19), task('Tax papers', TODAY, null, urgent)];
    expect(today(all, NOW).slice(-3)).toEqual(['At 17, 5:00 PM', 'Tax papers', '2 more today']);
    const before = ['14', '15', '16', '17'].map((day) => task(`From ${day}`, `2026-12-${day}`, null, day === '14' ? urgent : {}));
    expect(today(before, NOW)).toEqual([
      'From 14, since Dec 14 *', 'From 16, since Dec 16 *', 'From 17, since Dec 17 *', '1 more from before'
    ]);
  });

  it('fills a short day with what has no day, and names at least one of it on a full one', () => {
    const anyDay = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'].map((name) => task(name));
    expect(today(anyDay, NOW)).toEqual([...['a', 'b', 'c', 'd', 'e', 'f'].map((name) => `${name}, any day`), '2 more for any day']);
    // "1 more" would need as much room as that one.
    expect(today(anyDay.slice(0, 7), NOW).at(-1)).toBe('g, any day');
    expect(today([...hourly(11, 18), ...anyDay], NOW).slice(-2)).toEqual(['a, any day', '7 more for any day']);
  });
});

describe('tomorrow on Home', () => {
  it('goes by the clock, has the daily ones too, and counts what is too much', () => {
    const all = [task('Pack', TOMORROW), task('Dentist', TOMORROW, '14:30'), repeating('Vitamins', { date: TODAY, time: '08:00' })];
    expect(tomorrow(all, NOW)).toEqual(['Vitamins, 8:00 AM', 'Dentist, 2:30 PM', 'Pack']);
    expect(tomorrow(hourly(9, 18, TOMORROW), NOW).slice(-2)).toEqual(['At 16, 4:00 PM', '2 more tomorrow']);
  });

  it('says calmly that nothing is planned', () => {
    expect(homeDays([], NOW).tomorrow).toEqual([{ key: 'nothing', words: 'Nothing planned yet.' }]);
  });
});

describe('the sentence about today', () => {
  const lunch = task('Team lunch', TODAY, '12:30');
  const late = task('Stand-up', TODAY, '09:00');
  const doneAt = (day: number) => task('Old', TODAY, null, { completed: true, completedAt: new Date(2026, 11, day, 8).getTime() });

  it('names the next one with its time, or one for any time today', () => {
    expect(said([late, lunch], NOW)).toBe('Next at 12:30 PM: Team lunch');
    expect(said([late, task('Water the plants', TODAY)], NOW)).toBe('Any time today: Water the plants');
  });

  it('does not repeat what stands on the start card or in the first line', () => {
    expect(said([lunch, task('Buy milk', TODAY)], NOW)).toBeNull();
    expect(said([late, lunch], NOW, { onCard: late })).toBeNull();
    expect(said([late, lunch], NOW, { onCard: lunch })).toBeNull();
  });

  it('has calm words for a day with nothing left in it', () => {
    expect(said([], NOW)).toBe('Nothing planned for today.');
    expect(said([doneAt(22)], NOW)).toBe('Nothing planned for today.');
    expect(said([doneAt(23)], NOW)).toBe('Everything for today is done.');
    expect(said([doneAt(23), task('Someday')], NOW)).toBe('Everything for today is done.');
    expect(said([lunch], NOW, { onCard: lunch })).toBe('Nothing else for today.');
    expect(said([late, task('Someday')], NOW)).toBe('Nothing else coming up.');
  });

  it('turns with the clock: a minute after its time one is late, and at midnight a new day begins', () => {
    const all = [late, task('Call', TODAY, '10:30'), lunch];
    expect(said(all, at(10, 30))).toBe('Next at 10:30 AM: Call');
    expect(said(all, at(10, 31))).toBe('Next at 12:30 PM: Team lunch');
    const nextDay = homeDays([task('Buy milk', TODAY), task('Dentist', TOMORROW, '14:30')], new Date(2026, 11, 24));
    expect([read(nextDay.today), read(nextDay.tomorrow), nextDay.said]).toEqual([
      ['Buy milk, since yesterday *', 'Dentist, 2:30 PM'], ['Nothing planned yet.'], 'Next at 2:30 PM: Dentist'
    ]);
  });
});

describe('damaged data', () => {
  it('hides no other reminder, and what cannot be read stands under any day', () => {
    const odd = [
      null, 7, 'x', {}, { id: 'no title' },
      { id: 'n', title: 'Number for a date', completed: false, schedule: { date: 20261223, repeat: 'none' } },
      { id: 'b', title: '  ', completed: false, schedule: null },
      task('Stand-up', TODAY, '11:00')
    ];
    expect(today(odd, NOW)).toEqual(['Stand-up, 11:00 AM', 'Number for a date, any day', 'Untitled, any day']);
    for (const list of [null, undefined, 'x', {}, 7]) {
      expect(homeDays(list, NOW)).toEqual({
        today: [], tomorrow: [{ key: 'nothing', words: 'Nothing planned yet.' }], said: 'Nothing planned for today.'
      });
    }
  });

  it('gives every line a key of its own, also two with the same id and one that is called like a line of ours', () => {
    const all = [
      task('Morning copy', TODAY, '08:00', { id: 'same' }),
      task('Afternoon copy', TODAY, '15:00', { id: 'same' }),
      ...hourly(16, 23),
      task('Odd', TODAY, '15:30', { id: 'more today' })
    ];
    const lines = homeDays(all, NOW).today;
    expect(read(lines).slice(0, 3)).toEqual(['Morning copy, since 8:00 AM *', 'Afternoon copy, 3:00 PM', 'Odd, 3:30 PM']);
    expect(new Set(lines.map(({ key }) => key)).size).toBe(lines.length);
    expect(homeDays(all, NOW).said).toBe('Next at 3:00 PM: Afternoon copy');

    // Tomorrow too, also when a saved id is just what the second of the others is called by then.
    const copies = ['a', 'a', 'a', 'a+'].map((id, i) => task(`Copy ${i + 1}`, TOMORROW, `0${i + 1}:00`, { id }));
    const ahead = homeDays(copies, NOW).tomorrow;
    expect(ahead.map(({ words, reminder }) => [words, reminder!.id])).toEqual([
      ['Copy 1', 'a'], ['Copy 2', 'a'], ['Copy 3', 'a'], ['Copy 4', 'a+']
    ]);
    expect(new Set(ahead.map(({ key }) => key)).size).toBe(4);
  });

  it('changes nothing it is given', () => {
    const all = [task('b', TODAY), task('a', TODAY, '09:00'), task('c')];
    const before = structuredClone(all);
    homeDays(all, NOW, { onCard: all[0], order: { today: ['b', 'a'] } });
    expect(all).toEqual(before);
  });
});
