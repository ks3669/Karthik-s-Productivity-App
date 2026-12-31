import { describe, expect, it } from 'vitest';
import { dayAlone } from './readReminder';
import { readSlips, withAnswer } from './slips';

/** Wednesday December 30, 2026, half past seven in the evening. */
const NOW = new Date(2026, 11, 30, 19, 30);

/** "Dentist | 15:00 | January has no 38 | 2027-01 | …": what was understood, and what is asked. */
function heard(words: string): string | null {
  const found = readSlips(words, NOW);
  if (!found) return null;
  const { title, date, time } = found.read;
  const asked = found.slips.map(({ why, month, guesses }) => [why, month, guesses.join(' ')].filter(Boolean).join(', '));
  return [title || '(no words)', date, time, ...asked].filter(Boolean).join(' | ');
}

describe('a day that does not exist', () => {
  it.each([
    ['Dentist Jan 38 at 3 PM', 'Dentist | 15:00 | January has no 38, 2027-01'],
    ['Dentist on Feb 30', 'Dentist | February has no 30, 2027-02'],
    ['Dentist February 29', 'Dentist | February has no 29, 2027-02'],
    ['Dentist 31 June', 'Dentist | June has no 31, 2027-06'],
    ['Taxes 2027-02-30', 'Taxes | February 2027 has no 30, 2027-02'],
    ['Dentist on 25/12 at 3pm', 'Dentist | 15:00 | There is no month 25, 2026-12, 2026-12-25'],
    ['Dentist on 1/38', 'Dentist | January has no 38, 2027-01'],
    ['Pay rent 13/45/2027', 'Pay rent | There is no month 13'],
    ['May 50 dentist', 'Dentist | May has no 50, 2027-05'],
    ['Jan 38', '(no words) | January has no 38, 2027-01']
  ])('is asked for, and the rest is kept: %s', (words, expected) => {
    expect(heard(words)).toBe(expected);
  });

  it.each([
    'Dentist Jan 28', 'Dentist February 29 2028', 'Score 50/50', 'Open 24/7', 'We may 50 percent', 'Dec 100 pushups', 'Buy 40 mar bars',
    '"Jan 38" song', 'Page 13/45', 'Take jan 30 pills', 'Mix 3/45'
  ])('is not seen where none is: %s', (words) => {
    expect(heard(words)).toBeNull();
  });

  it('is part of the words when another day is there', () => {
    expect(heard('Dentist Friday, not Jan 38')).toBeNull();
    expect(heard('Every Monday ticket Jan 38')).toBeNull();
  });
});

describe('a time that does not exist', () => {
  it.each([
    ['Dentist Friday 3:80', 'Dentist | 2027-01-01 | 3:80 is not a time, 15:00 15:08 15:30'],
    ['Dentist 3:80', 'Dentist | 3:80 is not a time, 15:00 15:08 15:30'],
    ['Gym at 9:75 pm', 'Gym | 9:75 pm is not a time, 21:00 21:30 21:57'],
    ['Call at 25:00', 'Call | 25:00 is not a time, 14:00 17:00'],
    ['Call at 25pm', 'Call | 25pm is not a time, 14:00 17:00'],
    ['Call 24:00', 'Call | 24:00 is not a time, 00:00'],
    ['Dentist Jan 38 3:80', 'Dentist | January has no 38, 2027-01 | 3:80 is not a time, 15:00 15:08 15:30'],
    ['Every Monday 3:80 gym', 'Gym | 2027-01-04 | 3:80 is not a time, 15:00 15:08 15:30']
  ])('is asked for, and the rest is kept: %s', (words, expected) => {
    expect(heard(words)).toBe(expected);
  });

  it.each([
    'Dentist Friday 3:30', 'Call 15:30 pm', 'Psalm 3:80', 'Read John 6:63', 'Run 5k in 25:30', 'Lost 3:80', '1:87 model train', 'https://a.b/3:80',
    'Dentist 3:80 at 4pm', 'Meet at 3:30:80', '3:80', 'Friday 3:80'
  ])('is not seen where none is: %s', (words) => {
    expect(heard(words)).toBeNull();
  });
});

describe('the answer', () => {
  it('goes to the rest', () => {
    const { read } = readSlips('Dentist Jan 38 at 3 PM', NOW)!;
    expect(withAnswer(read, { date: '2027-01-28' }, NOW)).toMatchObject({ title: 'Dentist', date: '2027-01-28', time: '15:00' });
  });

  it('is for the next turn of a time when no day was said', () => {
    const { read } = readSlips('Dentist 3:80', NOW)!;
    expect(withAnswer(read, { time: '15:08' }, NOW).date).toBe('2026-12-31');
    expect(withAnswer(read, { time: '21:00' }, NOW).date).toBe('2026-12-30');
    expect(withAnswer(read, { time: null }, NOW).date).toBeNull();
  });
});

it('stays quick with a very long line', () => {
  const from = performance.now();
  readSlips('Jan 38 and 3:80 '.repeat(2000), NOW);
  readSlips('word '.repeat(10_000), NOW);
  expect(performance.now() - from).toBeLessThan(1500);
});

describe('a day alone', () => {
  it.each([['Friday', '2027-01-01'], ['jan 10', '2027-01-10'], ['tomorrow', '2026-12-31'], ['1/5', '2027-01-05'], ['15 January', '2027-01-15']])(
    'is a day to look at: %s', (words, day) => expect(dayAlone(words, NOW)).toBe(day)
  );
  it.each(['Friday report', 'friday 3pm', 'every friday', 'sun', 'Dentist', 'Friday?', ''])('is more or less than a day: %s', (words) => {
    expect(dayAlone(words, NOW)).toBeNull();
  });
});
