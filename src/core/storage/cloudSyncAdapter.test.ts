import { expect, it } from 'vitest';
import { jsonForDatabase } from './cloudSyncAdapter';

const sent = (value: unknown) => JSON.parse(jsonForDatabase(value)) as unknown;
/** Text is counted in units, and an emoji has two of them. */
const [FIRST, SECOND] = '🎂'.split('');

it.each([
  ['the first half of an emoji', `cake ${FIRST}`, 'cake �'],
  ['the second half', `${SECOND} cake`, '� cake'],
  ['two halves the wrong way round', SECOND + FIRST, '��'],
  ['a zero character', 'a\0b', 'a�b']
])('writes %s as a whole character', (_, text, whole) => {
  expect(sent({ rows: [{ title: text }] })).toEqual({ rows: [{ title: whole }] });
  expect(sent({ [text]: 1 })).toEqual({ [whole]: 1 });
});

it('leaves everything else as it is', () => {
  const value = {
    emoji: '🎂🎈 👩‍👩‍👧 café 東京',
    // Typed by somebody, letter by letter.
    typed: '\\ud83c and \\\\ud83c, \\u0000, C:\\udder',
    signs: '"quotes" \\ / \n \r \t \b \f \u0001 \u001f \u2028',
    others: [1, true, null, {}]
  };
  expect(sent(value)).toEqual(value);
});
