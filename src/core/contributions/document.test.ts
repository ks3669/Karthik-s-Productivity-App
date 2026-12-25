import { expect, it } from 'vitest';
import { hasChanges, mergeDraft, planDocument } from './document';

const lines = ['A', 'B', 'C'].map((body, id) => ({ id, body, version: 1, mine: false }));

it('retains authors across insertions, deletions, blank lines and Unicode paste', () => {
  expect(planDocument(lines, 'A\n\n📚\nC\n').patch).toEqual([1, '', '📚', 3, '']);
  expect(planDocument(lines, '').patch).toEqual(['']);
  expect(planDocument([], 'new').patch).toEqual(['new']);
});

it('bounds the diff and checks UTF-8 bytes, including when combining drafts', () => {
  expect(planDocument(lines, '📚'.repeat(2048)).error).toBeUndefined();
  for (const text of ['\n'.repeat(400), '📚'.repeat(2049), ('x'.repeat(8192) + '\n').repeat(13)]) {
    expect(planDocument(lines, text).error).toBeTruthy();
  }
});

it('combines disjoint changes in either order and flags competing edits', () => {
  const base = 'A\nB\nC';
  expect(mergeDraft(base, 'A\nB\nMine', 'New\nA\nB\nC')).toBe('New\nA\nB\nMine');
  expect(mergeDraft(base, 'New\nA\nB\nC', 'A\nB\nMine')).toBe('New\nA\nB\nMine');
  expect(mergeDraft(base, 'A\nC', 'A\nEdited\nC')).toBeNull();
  expect(mergeDraft(base, base + '\nX', base + '\nY')).toBeNull();
  expect(mergeDraft(base, base + '\nX', base + '\nX')).toBe(base + '\nX');
});

it('combines edits to separate words but never guesses at a disputed word', () => {
  expect(mergeDraft('Meet on Friday', 'Call on Friday', 'Meet on Monday')).toBe('Call on Monday');
  expect(mergeDraft('Meet on Friday', 'Meet on Sunday', 'Meet on Monday')).toBeNull();
  expect(mergeDraft('🍑 or pear', '🍒 or pear', '🍑 or apple')).toBe('🍒 or apple');
});

it('knows whether my changes are in a later text, whatever others added around them', () => {
  const before = 'Milk\nEggs';
  const mine = 'Milk\nEggs\nBread';
  for (const later of [mine, mine + '\nSalt', 'Salt\n' + mine, 'Milk 2\nEggs\nBread', 'Milk\nBread', 'Milk\nEggs\nSalt\nBread'])
    expect(hasChanges(before, mine, later), later).toBe(true);
  for (const later of [before, before + '\nSalt', 'Milk\nEggs\nBrown bread', ''])
    expect(hasChanges(before, mine, later), later).toBe(false);
  // Two lines at once, with something in between.
  expect(hasChanges(before, before + '\nBread\nJam', before + '\nBread\nSalt\nJam')).toBe(true);
  expect(hasChanges(before, before + '\nBread\nJam', before + '\nBread')).toBe(false);
  // A line that I deleted, and one that I changed.
  expect(hasChanges(before, 'Eggs', 'Eggs\nSalt')).toBe(true);
  expect(hasChanges(before, 'Eggs', 'Milk\nEggs\nSalt')).toBe(false);
  expect(hasChanges(before, 'Milk\nTen eggs', 'Oat milk\nTen eggs')).toBe(true);
  expect(hasChanges(before, 'Milk\nTen eggs', 'Oat milk\nEggs')).toBe(false);
});
