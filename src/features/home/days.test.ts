import { describe, expect, it } from 'vitest';
import type { ReminderItem, ReminderSchedule } from '../../domain/reminders/types';
import { dayAtAGlance, homeDays, inParts, type DayLine } from './days';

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
const tomorrow = (...given: Parameters<typeof homeDays>) => read(homeDays(...given).ahead[0].lines);
const said = (...given: Parameters<typeof dayAtAGlance>) => dayAtAGlance(...given).said;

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

  it('stands under small headings from morning to night, between what is left from before and any day', () => {
    const all = [
      task('Someday'), task('Buy milk', TODAY), task('Party', TODAY, '21:30'), task('Dinner', TODAY, '18:00'), task('Lunch', TODAY, '12:30'),
      task('Call the bank', TODAY, '15:00'), task('Stand-up', TODAY, '09:00'), task('Renew the passport', '2026-12-19')
    ];
    const parts = (...given: Parameters<typeof homeDays>) =>
      inParts(homeDays(...given).today).map(({ name, lines }) => [name, ...lines.map(({ words }) => words)]);
    expect(parts(all, NOW)).toEqual([
      ['From before', 'Renew the passport'], ['Morning', 'Stand-up'], ['Afternoon', 'Lunch', 'Call the bank'], ['Evening', 'Dinner'],
      ['Night', 'Party'], ['Any time today', 'Buy milk'], ['Any day', 'Someday']
    ]);
    // A part without anything has no heading, and what is only counted stands where it was left out.
    const before = ['14', '15', '16', '17', '18'].map((day) => task(`From ${day}`, `2026-12-${day}`));
    expect(parts([...before, ...hourly(13, 21)], NOW)).toEqual([
      ['From before', 'From 16', 'From 17', 'From 18', '2 more from before'], ['Afternoon', 'At 13', 'At 14', 'At 15', 'At 16'],
      ['Evening', 'At 17', 'At 18', 'At 19', 'At 20', '1 more today']
    ]);
    expect(parts([], NOW)).toEqual([]);
  });

  it('keeps the order somebody gave the day by hand on the Reminders page', () => {
    const all = [task('Stand-up', TODAY, '09:00'), task('Lunch', TODAY, '12:30'), task('Buy milk', TODAY), task('Dentist', TOMORROW, '14:30'), task('Pack', TOMORROW)];
    const order = { today: ['Buy milk', 'Stand-up', 'Lunch'], [`day:${TOMORROW}`]: ['Pack', 'Dentist'] };
    expect(today(all, NOW, order)).toEqual(['Buy milk', 'Stand-up, since 9:00 AM *', 'Lunch, 12:30 PM']);
    expect(tomorrow(all, NOW, order)).toEqual(['Pack', 'Dentist, 2:30 PM']);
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
  });

  it('names eight for today and always the one that comes next', () => {
    expect(today(hourly(11, 19), NOW).slice(-2)).toEqual(['At 18, 6:00 PM', '1 more today']);
    expect(today(hourly(11, 19), at(18, 30))).toEqual([
      'At 11, since 11:00 AM *', 'At 12, since 12:00 PM *', 'At 13, since 1:00 PM *', 'At 14, since 2:00 PM *',
      'At 15, since 3:00 PM *', 'At 16, since 4:00 PM *', 'At 17, since 5:00 PM *', 'At 19, 7:00 PM', '1 more today'
    ]);
    // With every hour behind us that is one without a time.
    const evening = [task('Buy milk', TODAY), ...hourly(9, 17)];
    expect(today(evening, at(18, 30)).slice(-3)).toEqual(['At 15, since 3:00 PM *', 'Buy milk', '2 more today']);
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

describe('the next days on Home', () => {
  it('goes by the clock, has the daily ones too, and counts what is too much', () => {
    const all = [task('Pack', TOMORROW), task('Dentist', TOMORROW, '14:30'), repeating('Vitamins', { date: TODAY, time: '08:00' })];
    expect(tomorrow(all, NOW)).toEqual(['Vitamins, 8:00 AM', 'Dentist, 2:30 PM', 'Pack']);
    expect(tomorrow(hourly(9, 18, TOMORROW), NOW).slice(-2)).toEqual(['At 16, 4:00 PM', '2 more tomorrow']);
    expect(read(homeDays(hourly(9, 17, '2026-12-26'), NOW).ahead[2].lines).at(-1)).toBe('1 more on this day');
  });

  it('are the six after today, also over the end of a month, each with what is due then and of which kind', () => {
    const all = [
      task('Rent', '2027-01-01', null, { category: 'finance' }), task('Party', '2026-12-31', '20:00'),
      task('Dinner', '2026-12-31', '18:00', { category: 'home' }), task('Later', '2027-01-04'),
      task('Done', '2026-12-31', null, { completed: true }), task('Someday'),
      repeating('Gym', { repeat: 'weekly', weeklyDays: [5], date: '2026-12-01', time: '07:00' })
    ];
    const { ahead } = homeDays(all, new Date(2026, 11, 28, 9));
    expect(ahead.map(({ day }) => day)).toEqual(['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02', '2027-01-03']);
    expect(ahead.map(({ kinds }) => kinds.length)).toEqual([0, 0, 2, 2, 0, 0]);
    expect(ahead[2].kinds[0]).toBe('home');
    expect(ahead[3].kinds[1]).toBe('finance');
    expect(read(ahead[2].lines)).toEqual(['Dinner, 6:00 PM', 'Party, 8:00 PM']);
    expect(read(ahead[3].lines)).toEqual(['Gym, 7:00 AM', 'Rent']);
  });

  it('say calmly that nothing is planned', () => {
    for (const { kinds, lines } of homeDays([], NOW).ahead) {
      expect([kinds, lines]).toEqual([[], [{ key: 'nothing', words: 'Nothing planned yet.' }]]);
    }
  });

  it('have every day once when the clocks change', () => {
    // In Europe that is on March 29 and October 25, in America on March 8 and November 1.
    for (const [month, day] of [[2, 27], [9, 23], [2, 6], [9, 30]]) {
      const { ahead } = homeDays([], new Date(2026, month, day, 0, 0));
      expect(ahead.map((one) => one.day)).toEqual(
        [1, 2, 3, 4, 5, 6].map((more) => new Date(Date.UTC(2026, month, day + more)).toISOString().slice(0, 10))
      );
    }
  });
});

describe('today in one sentence', () => {
  const lunch = task('Team lunch', TODAY, '12:30');
  const late = task('Stand-up', TODAY, '09:00');
  const old = task('Renew the passport', '2026-12-19');
  const doneAt = (day: number) => task('Old', TODAY, null, { completed: true, completedAt: new Date(2026, 11, day, 8).getTime() });

  it('says how much there is, and when the next one is', () => {
    expect(said([lunch], NOW)).toBe('One thing today, at 12:30 PM.');
    expect(said([late, lunch], NOW)).toBe('Two things today, the next at 12:30 PM.');
    expect(said([old, late, lunch], NOW)).toBe('Three things today, the next at 12:30 PM.');
    expect(said([late, task('Buy milk', TODAY)], NOW)).toBe('Two things today.');
    expect(said([task('Buy milk', TODAY)], NOW)).toBe('One thing today.');
  });

  it('never blames: what is late is only left, and a very full day is taken one at a time', () => {
    expect(said([old], NOW)).toBe('One thing left from before.');
    expect(said([old, task('Taxes', '2026-12-20')], NOW)).toBe('Two things left from before.');
    expect(said(hourly(11, 20), NOW)).toBe('Ten things today, the next at 11:00 AM.');
    expect(said(hourly(11, 21), NOW)).toBe('A full day. One thing at a time.');
  });

  it('has calm words for a day with nothing left in it', () => {
    expect(said([], NOW)).toBe('Nothing planned for today.');
    expect(said([doneAt(22)], NOW)).toBe('Nothing planned for today.');
    expect(said([doneAt(23)], NOW)).toBe('Everything for today is done.');
    expect(said([doneAt(23), task('Someday')], NOW)).toBe('Everything for today is done.');
  });

  it('turns with the clock: a minute after its time one is late, and at midnight a new day begins', () => {
    const all = [late, task('Call', TODAY, '10:30'), lunch];
    expect(said(all, at(10, 30))).toBe('Three things today, the next at 10:30 AM.');
    expect(said(all, at(10, 31))).toBe('Three things today, the next at 12:30 PM.');
    const both = [task('Buy milk', TODAY), task('Dentist', TOMORROW, '14:30')];
    const midnight = new Date(2026, 11, 24);
    expect([today(both, midnight), tomorrow(both, midnight), said(both, midnight)]).toEqual([
      ['Buy milk, since yesterday *', 'Dentist, 2:30 PM'], ['Nothing planned yet.'], 'Two things today, the next at 2:30 PM.'
    ]);
  });

  it('counts for Home what is still open, and never says how many are done', () => {
    const count = (...all: ReminderItem[]) => dayAtAGlance(all, NOW).count;
    expect(count(lunch)).toBe('1 task today');
    expect(count(late, lunch, task('Buy milk', TODAY))).toBe('3 tasks today');
    // What is left from before is waiting today as well.
    expect(count(old, lunch)).toBe('2 tasks today');
    expect(count(old, task('Taxes', '2026-12-20'))).toBe('2 tasks left from before');
    expect(count(doneAt(23), lunch)).toBe('1 task left');
    expect(count(doneAt(23))).toBe('All done today');
    expect(count(doneAt(22))).toBe('Nothing planned today');
    // Neither any day nor next week is today.
    expect(count(task('Someday'), task('Rent', '2027-01-01'))).toBe('Nothing planned today');
  });

  it('knows how much of today is done, for the boat, and whether nothing at all is open', () => {
    const glance = (...all: ReminderItem[]) => { const { done, isFree } = dayAtAGlance(all, NOW); return [done, isFree]; };
    expect(glance()).toEqual([0, true]);
    expect(glance(doneAt(23))).toEqual([1, true]);
    expect(glance(doneAt(23), old, lunch, task('Buy milk', TODAY))).toEqual([0.25, false]);
    // What has no day is not for today, but it is something to offer.
    expect(glance(task('Someday'))).toEqual([0, false]);
    // Something for next week does not fill today.
    expect(glance(task('Rent', '2027-01-01'))).toEqual([0, true]);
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
      expect([today(list, NOW), tomorrow(list, NOW)]).toEqual([[], ['Nothing planned yet.']]);
      expect(dayAtAGlance(list, NOW)).toEqual({ count: 'Nothing planned today', said: 'Nothing planned for today.', done: 0, isFree: true });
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

    // Tomorrow too, also when a saved id is just what the second of the others is called by then.
    const copies = ['a', 'a', 'a', 'a+'].map((id, i) => task(`Copy ${i + 1}`, TOMORROW, `0${i + 1}:00`, { id }));
    const ahead = homeDays(copies, NOW).ahead[0].lines;
    expect(ahead.map(({ words, reminder }) => [words, reminder!.id])).toEqual([
      ['Copy 1', 'a'], ['Copy 2', 'a'], ['Copy 3', 'a'], ['Copy 4', 'a+']
    ]);
    expect(new Set(ahead.map(({ key }) => key)).size).toBe(4);
  });

  it('changes nothing it is given', () => {
    const all = [task('b', TODAY), task('a', TODAY, '09:00'), task('c')];
    const before = structuredClone(all);
    homeDays(all, NOW, { today: ['b', 'a'] });
    expect(all).toEqual(before);
  });
});
