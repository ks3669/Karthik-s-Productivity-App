import { expect, it } from 'vitest';
import { fitTitle, LONGEST_TITLE } from './title';

it('shows with "…" that there was more, and leaves what fits as it is', () => {
  const longest = 'a'.repeat(LONGEST_TITLE);
  expect(fitTitle(longest)).toBe(longest);
  expect(fitTitle(`${longest}b`)).toBe(`${'a'.repeat(LONGEST_TITLE - 1)}…`);
});

// An emoji counts as two letters. A cut in the middle of one leaves "�" at the end.
it('does not cut an emoji in half', () => {
  const upTo = 'a'.repeat(LONGEST_TITLE - 2);
  expect(fitTitle(`${upTo}🥛 and more`)).toBe(`${upTo}…`);
  // It fits whole when it begins one letter earlier.
  expect(fitTitle(`${upTo.slice(1)}🥛 and more`)).toBe(`${upTo.slice(1)}🥛…`);
});
