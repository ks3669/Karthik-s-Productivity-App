import { describe, expect, it } from 'vitest';
import { endsOf, placeOf } from './Drawing';

describe('the ends of a drawing', () => {
  it.each([
    [[219_036, 41_161], { top: 250_000, low: 0 }],
    [[-180_000, 150_000], { top: 150_000, low: -200_000 }],
    [[-50_000, -1_000], { top: 0, low: -50_000 }],
    [[], { top: 10_000, low: 0 }]
  ])('are round and have zero between them for %j', (amounts, ends) => {
    expect(endsOf(amounts)).toEqual(ends);
  });

  it('always have room for every amount, and leave less than half of the drawing empty', () => {
    for (let amount = 1; amount < 10 ** 10; amount = Math.ceil(amount * 1.37)) {
      for (const amounts of [[amount], [-amount], [amount, -Math.round(amount / 3)], [Math.round(amount / 7), -amount]]) {
        const ends = endsOf(amounts);
        for (const one of [0, ...amounts]) {
          expect(placeOf(one, ends)).toBeGreaterThanOrEqual(0);
          expect(placeOf(one, ends)).toBeLessThanOrEqual(100);
        }
        expect((Math.max(0, ...amounts) - Math.min(0, ...amounts)) / (ends.top - ends.low)).toBeGreaterThan(0.5);
      }
    }
  });
});
