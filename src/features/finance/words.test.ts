import { expect, it } from 'vitest';
import { accountWords, count, dayWords, dollars, monthBefore, monthWords, roughly, signed, spanWords, sumWords, weekdayWords } from './words';

it('writes money with cents, a plus for what came in and nothing for what went out', () => {
  expect(dollars(123456)).toBe('$1,234.56');
  expect(dollars(-1234)).toBe('-$12.34');
  expect(signed(214836)).toBe('+$2,148.36');
  expect(signed(-483)).toBe('$4.83');
  expect(signed(0)).toBe('$0.00');
  expect(dollars(100000000)).toBe('$1,000,000.00');
});

it('says what some lines add up to, and never hides that there were both kinds', () => {
  expect(sumWords([-1000, -250])).toBe('$12.50');
  expect(sumWords([1000])).toBe('+$10.00');
  expect(sumWords([-1000, 400])).toBe('$10.00 out, $4.00 in');
  expect(sumWords([])).toBe('$0.00');
});

it('writes a scale in full below ten thousand dollars and short above', () => {
  expect(roughly(200_000, 400_000)).toBe('$2,000');
  expect(roughly(2_000_000, 2_000_000)).toBe('$20K');
  expect(roughly(0, 2_000_000)).toBe('$0');
});

it('writes days and months as the calendar has them, in every time zone', () => {
  expect(dayWords('2026-12-31')).toBe('Dec 31');
  expect(weekdayWords('2026-12-31')).toBe('Thu, Dec 31');
  expect(monthWords('2026-01')).toBe('January 2026');
  expect(monthBefore('2026-01')).toBe('2025-12');
  expect(spanWords('2026-10-01', '2026-12-31')).toBe('from Oct 1 to Dec 31, 2026');
  expect(spanWords('2025-11-03', '2026-01-31')).toBe('from Nov 3, 2025 to Jan 31, 2026');
  expect(spanWords('2026-12-31', '2026-12-31')).toBe('on Dec 31, 2026');
});

it('counts in words, and names an account once', () => {
  expect(count(1, 'line')).toBe('1 line');
  expect(count(5000, 'line')).toBe('5,000 lines');
  expect(accountWords({ name: 'Chase checking', lastDigits: '4417' })).toBe('Chase checking ··4417');
  expect(accountWords({ name: 'Card 4417', lastDigits: '4417' })).toBe('Card 4417');
});
