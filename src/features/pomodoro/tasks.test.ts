import { describe, expect, it } from 'vitest';
import type { ReminderItem, ReminderSchedule } from '../../domain/reminders/types';
import { roundsInWords, tasksToChoose, timeInWords } from './tasks';

/** Wednesday December 23, 2026, twenty to ten in the morning. */
const NOW = new Date(2026, 11, 23, 9, 40);

const reminder = (title: string, schedule: ReminderSchedule | null = null, extra: Partial<ReminderItem> = {}): ReminderItem => ({
  id: title,
  title,
  tag: 'General',
  completed: false,
  subReminders: [],
  schedule,
  ...extra
});
const on = (date: string, time: string | null = null): ReminderSchedule => ({ date, time, repeat: 'none' });
const titles = (...asked: Parameters<typeof tasksToChoose>) => tasksToChoose(...asked).map((task) => task.title);

describe('the reminders to choose from', () => {
  it('offers what was left, what is for today and what has no day, with the day behind it', () => {
    const saved = [
      reminder('Sort the photos'),
      reminder('Call the dentist', on('2026-12-23', '15:00')),
      reminder('Send the invoice', on('2026-12-22')),
      reminder('Pay the rent', on('2027-01-01')),
      reminder('Bake bread', on('2026-12-23'), { completed: true })
    ];
    // Only what is late gets the honey colour.
    expect(tasksToChoose(saved, NOW).map(({ title, when, isLate }) => [title, when, isLate])).toEqual([
      ['Send the invoice', 'since yesterday', true],
      ['Call the dentist', 'today, 3:00 PM', false],
      ['Sort the photos', 'any day', false]
    ]);
  });

  it('shows five at most, and lets old ones not push today away', () => {
    const old = ['01', '05', '10', '20', '21'].map((day) => reminder(`Old ${day}`, on(`2026-12-${day}`)));
    const today = ['10:00', '11:00', '12:00', '13:00'].map((time) => reminder(`At ${time}`, on('2026-12-23', time)));
    expect(titles([...old, ...today], NOW)).toEqual(['Old 20', 'Old 21', 'At 10:00', 'At 11:00', 'At 12:00']);
    // A quiet day leaves more room for them.
    expect(titles([...old, today[0]], NOW)).toEqual(['Old 05', 'Old 10', 'Old 20', 'Old 21', 'At 10:00']);
  });

  it('never leaves out an urgent one for one that is not', () => {
    const today = ['10:00', '11:00', '12:00', '13:00', '14:00'].map((time) => reminder(`At ${time}`, on('2026-12-23', time)));
    const urgent = reminder('Renew the passport', on('2026-12-23', '18:00'), { tag: 'Urgent' });
    expect(titles([...today, urgent], NOW)).toEqual(['At 10:00', 'At 11:00', 'At 12:00', 'At 13:00', 'Renew the passport']);
    const old = [reminder('Old and urgent', on('2026-11-02'), { tag: 'Urgent' }), ...['15', '16'].map((day) => reminder(`Old ${day}`, on(`2026-12-${day}`)))];
    expect(titles([...old, ...today], NOW).slice(0, 2)).toEqual(['Old and urgent', 'Old 16']);
  });

  it('looks for typed words in everything that is open, also in what comes later', () => {
    const saved = [
      reminder('Pay the rent', on('2027-01-01')),
      reminder('Pay the electricity bill', on('2026-12-29')),
      reminder('Water the plants', on('2026-12-23')),
      reminder('Pay the gym', null, { completed: true })
    ];
    expect(titles(saved, NOW, { typed: 'PAY' })).toEqual(['Pay the electricity bill', 'Pay the rent']);
    expect(titles(saved, NOW, { typed: ' rent  pay ' })).toEqual(['Pay the rent']);
    expect(titles(saved, NOW, { typed: 'dentist' })).toEqual([]);
    expect(titles(saved, NOW, { typed: '   ' })).toEqual(['Water the plants']);
  });

  it('does not offer again what stands in the line', () => {
    const saved = [reminder('Water the plants', on('2026-12-23')), reminder('Sort the photos')];
    expect(titles(saved, NOW, { inLine: ' Water the plants ' })).toEqual(['Sort the photos']);
  });

  it('gets along with damaged data and with none', () => {
    for (const nothing of [null, undefined, 'x', {}, []]) expect(tasksToChoose(nothing, NOW)).toEqual([]);
    const twice = [reminder('Water the plants'), reminder('Water the plants')];
    const damaged = [null, 7, { id: 'x' }, reminder('   '), reminder('Odd day', on('not a day', '99:99')), ...twice];
    const found = tasksToChoose(damaged, NOW);
    expect(found.map((task) => task.title)).toEqual(['Odd day', 'Water the plants', 'Water the plants']);
    expect(new Set(found.map((task) => task.key)).size).toBe(3);
  });

  it('changes nothing of what it is given', () => {
    const saved = Object.freeze([Object.freeze(reminder('Old', on('2026-12-01'))), Object.freeze(reminder('New'))]);
    expect(titles(saved, NOW)).toEqual(['Old', 'New']);
  });
});

describe('the rounds in words', () => {
  it.each([
    [{ today: 0, minutes: 0, all: 0 }, 'No rounds yet today'],
    [{ today: 0, minutes: 0, all: 37 }, 'No rounds yet today · 37 so far'],
    [{ today: 1, minutes: 25, all: 1 }, '1 round today · 25 min'],
    [{ today: 2, minutes: 50, all: 39 }, '2 rounds today · 50 min · 39 so far']
  ])('%o', (rounds, words) => expect(roundsInWords(rounds)).toBe(words));
});

describe('the time in words', () => {
  const running = (seconds: number) => timeInWords(seconds, { total: 1500, isRunning: true });
  const standing = (seconds: number) => timeInWords(seconds, { total: 1500, isRunning: false });

  it('says something new only every five minutes while the clock runs, and never less than is left', () => {
    const said = Array.from({ length: 1500 }, (_, passed) => running(1500 - passed));
    expect([...new Set(said)]).toEqual([
      'less than 25 minutes left',
      'less than 20 minutes left',
      'less than 15 minutes left',
      'less than 10 minutes left',
      'less than 5 minutes left',
      'less than a minute left'
    ]);
    expect(said.indexOf('less than 20 minutes left')).toBe(300);
    expect(said.indexOf('less than a minute left')).toBe(1440);
  });

  it('says exactly what is on a clock that stands still', () => {
    expect(standing(1500)).toBe('25 minutes');
    expect(standing(754)).toBe('12 minutes 34 seconds left');
    expect(standing(61)).toBe('1 minute 1 second left');
    expect(standing(120)).toBe('2 minutes left');
    expect(standing(0)).toBe('no time left');
  });
});
