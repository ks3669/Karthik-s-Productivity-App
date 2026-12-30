import { expect, it } from 'vitest';
// @ts-expect-error ESM server helper without .d.ts
import { normalizeCalledName } from '../../../local-notifier/authGuard.mjs';
import { CALLED_MAX, cleanCalledName, nameFor } from './calledName';

it.each([
  ['Karthik', 'Karthik'],
  ['  Anna   Lena ', 'Anna Lena'],
  ['கார்த்திக்', 'கார்த்திக்'],
  ["Zoë O'Neil 🌊", "Zoë O'Neil 🌊"],
  ['Two\nlines\tand\u0000more', 'Two lines and more'],
  ['   ', ''],
  ['x'.repeat(CALLED_MAX + 5), 'x'.repeat(CALLED_MAX)],
  // Never half of a sign, and no space at the end after the cut.
  ['🌊'.repeat(CALLED_MAX + 1), '🌊'.repeat(CALLED_MAX)],
  [`${'x'.repeat(CALLED_MAX - 1)} y`, 'x'.repeat(CALLED_MAX - 1)],
  [undefined, ''],
  [{ name: 'Ann' }, '']
])('cleans %j the same way here and on the server', (typed, name) => {
  expect(cleanCalledName(typed)).toBe(name);
  expect(normalizeCalledName(typed)).toBe(name);
});

it('goes by what was changed last, then by what was said at the start, then by the username', () => {
  const ann = { username: 'ann.lee', called: 'Ann' };
  expect(nameFor(ann)).toBe('Ann');
  expect(nameFor(ann, 'Annie')).toBe('Annie');
  // Taken out again in Settings.
  expect(nameFor(ann, '')).toBe('ann.lee');
  expect(nameFor({ username: 'ann.lee' })).toBe('ann.lee');
  // A guest has no name, whatever is still saved.
  expect(nameFor(null, 'Annie')).toBe('');
});
