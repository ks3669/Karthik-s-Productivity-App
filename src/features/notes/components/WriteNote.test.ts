import { expect, it } from 'vitest';
import { titleFrom } from './WriteNote';

it('begins a title with a capital letter, and leaves names and links as they are', () => {
  for (const [typed, title] of [
    ['call   the landlord ', 'Call the landlord'],
    ['über den Berg', 'Über den Berg'],
    ["don't forget", "Don't forget"],
    ['a', 'A'],
    ['Trip', 'Trip'],
    ['iPhone repair', 'iPhone repair'],
    ['example.com/list', 'example.com/list'],
    ['3 things', '3 things'],
    ['   ', '']
  ]) {
    expect(titleFrom(typed)).toBe(title);
  }
});
