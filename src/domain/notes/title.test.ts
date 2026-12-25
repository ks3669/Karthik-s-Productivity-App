import { expect, it } from 'vitest';
import { noteTitleFrom, titleFrom } from './title';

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

// An emoji counts as two letters. A cut in the middle of one leaves "�" at the end.
it('does not cut an emoji in half', () => {
  const upTo = 'A'.repeat(79);
  expect(noteTitleFrom(`${upTo}🥛${'b'.repeat(100)}`)).toEqual({ title: `${upTo}…`, isLonger: true });
  // It fits whole when it begins one letter earlier.
  expect(noteTitleFrom(`${upTo.slice(1)}🥛${'b'.repeat(100)}`).title).toBe(`${upTo.slice(1)}🥛…`);
});
