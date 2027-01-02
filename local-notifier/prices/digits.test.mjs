import { describe, expect, it } from 'vitest';
import { inDigits } from './digits.mjs';

describe('a price or a percentage in words', () => {
  it.each([
    ['Ten percent off for nurses', '10% off for nurses'],
    ['twenty-five percent', '25%'],
    ['Seniors ride for a dollar.', 'Seniors ride for $1.'],
    ['five bucks off', '$5 off'],
    ['75 cents a ride', '$0.75 a ride'],
    ['fifty cents', '$0.50'],
    ['a fiver off', '$5 off'],
    ['Lunch for 10.99', 'Lunch for $10.99']
  ])('becomes digits: %s', (said, wanted) => {
    expect(inDigits(said)).toBe(wanted);
  });
  it.each(['Two of our five shops are open.', '$5 off', 'the dollar store', 'Rated 4.85 by nurses', 'a race for 13.10 miles', 'Version 2.10 is out'])('leaves everything else as it is: %s', (said) => {
    expect(inDigits(said)).toBe(said);
  });
});
