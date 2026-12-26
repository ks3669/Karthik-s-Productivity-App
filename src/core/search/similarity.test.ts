import { expect, it } from 'vitest';
import { cosineSimilarity } from './similarity';

it('rejects a missing vector coordinate without contaminating scores with NaN', () => {
  const incomplete = { length: 2, 0: 1 };
  expect(cosineSimilarity(incomplete, [1, 1])).toBe(0);
  expect(cosineSimilarity([1, 1], incomplete)).toBe(0);
  expect(cosineSimilarity([3, 4], [3, 4])).toBe(1);
});
