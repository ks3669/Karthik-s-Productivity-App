import { describe, expect, it } from 'vitest';
import { readTime } from './readTime';

describe('a typed time', () => {
  it.each([
    ['3', '15:00'],
    ['3pm', '15:00'],
    ['3 pm', '15:00'],
    ['3p', '15:00'],
    ['3 p.m.', '15:00'],
    ['3:30 pm', '15:30'],
    ['3.30', '15:30'],
    ['330', '15:30'],
    ['  3:30   PM ', '15:30'],
    ['15:30', '15:30'],
    ['1530', '15:30'],
    ['930', '09:30'],
    ['noon', '12:00'],
    ['Midnight', '00:00']
  ])('reads "%s" as %s', (typed, time) => {
    expect(readTime(typed)).toBe(time);
  });

  it('takes one digit up to 7 for the afternoon, unless something says it is not', () => {
    expect(readTime('7')).toBe('19:00');
    expect(readTime('8')).toBe('08:00');
    expect(readTime('7 am')).toBe('07:00');
    expect(readTime('07:15')).toBe('07:15');
    expect(readTime('0')).toBe('00:00');
  });

  it('knows which 12 is which', () => {
    expect(readTime('12')).toBe('12:00');
    expect(readTime('12 pm')).toBe('12:00');
    expect(readTime('12:05 am')).toBe('00:05');
  });

  it.each(['', '  ', 'soon', '3 o', '24', '25:00', '9:60', '13 pm', '0 am', '3:3', '-3', '3:30:15', 'constructor'])(
    'does not take "%s" for a time',
    (typed) => {
      expect(readTime(typed)).toBeNull();
    }
  );
});
