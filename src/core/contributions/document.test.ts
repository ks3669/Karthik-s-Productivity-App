import { expect, it } from 'vitest';
import { hasChanges, mergeDraft, moveCursor, planDocument, wholeText } from './document';

const lines = ['A', 'B', 'C'].map((body, id) => ({ id, body, version: 1, mine: false }));

it('retains authors across insertions, deletions, blank lines and Unicode paste', () => {
  expect(planDocument(lines, 'A\n\n📚\nC\n').patch).toEqual([1, '', '📚', 3, '']);
  expect(planDocument(lines, '').patch).toEqual(['']);
  expect(planDocument([], 'new').patch).toEqual(['new']);
});

it('keeps the same original line on ties between repeated paragraphs', () => {
  const repeated = ['A', 'B', 'A', 'C'].map((body, id) => ({ id, body, version: 1, mine: false }));
  expect(planDocument(repeated, 'B\nA\nB\nC').patch).toEqual([2, 3, 'B', 4]);
  expect(planDocument(repeated, 'A\nA\nC').patch).toEqual([1, 3, 4]);
  expect(mergeDraft('A\nB\nA\nC', 'A\nB\nX\nC', 'A\nB\nY\nC')).toBeNull();
});

it('puts a sign in the place of half an emoji, and leaves whole ones alone', () => {
  expect(wholeText('Cake \ud83c')).toBe('Cake \ufffd');
  expect(wholeText('\udf82 and 🎂 and 👩‍👧')).toBe('\ufffd and 🎂 and 👩‍👧');
  expect(wholeText('A\0B')).toBe('A\ufffdB');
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

it.each([
  ['lines above and below change', 'One\nTwo|\nThree', 'One and more\nTwo|\nThree and more'],
  ['a line comes in above', 'One\nTwo|', 'One\nNew\nTwo|'],
  ['a line comes in right before its own', 'One\n|Two', 'One\nNew\n|Two'],
  ['a line comes in as the first one', '|One', 'New\n|One'],
  ['a line comes in behind the last one', 'One\nTwo|', 'One\nTwo|\nNew'],
  ['a line above and one below go', 'One\nTwo\nThree|\nFour', 'Two\nThree|'],
  ['its own line changes in two places', 'Meet on Friday| at six', 'Call on Friday| at seven'],
  ['somebody writes on behind it', 'Eggs|', 'Eggs| and milk'],
  ['somebody writes before it', '|Eggs', '|Ten Eggs'],
  ['its own line and others change at once', 'A\nMeet on Friday|\nB\nC', 'New\nA2\nCall on Friday|\nC'],
  ['an empty line keeps it', 'One\n\n|\nTwo', 'One, two\n\n|\nTwo, three'],
  ['its word changes before it', 'on Fri|day', 'on Mon|day'],
  ['its word changes behind it', 'on Fri|day', 'on Fri|es'],
  ['its line goes', 'One\nTwo|\nThree', 'One\n|Three'],
  ['everything goes', 'One\nTwo|', '|'],
  ['a pasted line has a line sign of its own', 'A\u2028B\nTwo|', 'New\nA\u2028B\nTwo|'],
  ['an emoji before it changes', '\u{1F351}| or pear', '\u{1F352}| or pear']
])('keeps the cursor beside the same words when %s', (_what, before, after) => {
  const [from, to] = [before, after].map((text) => text.replace('|', ''));
  const at = moveCursor(from, to, before.indexOf('|'));
  expect(to.slice(0, at) + '|' + to.slice(at)).toBe(after);
});

it('never puts the cursor into the middle of an emoji, and stays inside the text', () => {
  const texts = ['', 'a', '\u{1F351}', 'x\u{1F352}y', '\u{1F351}\u{1F352} \u{1F353}', 'One\n\u{1F353}\n', '\u{1F697}a\u{1F697}'];
  for (const from of texts) for (const to of texts) for (let at = 0; at <= from.length; at += 1) {
    const place = moveCursor(from, to, at);
    expect(place).toBeGreaterThanOrEqual(0);
    expect(place).toBeLessThanOrEqual(to.length);
    // A browser never puts it there, so nothing is asked of such a place.
    const isInside = (text: string, spot: number) => /[\uD800-\uDBFF]$/.test(text.slice(0, spot));
    if (!isInside(from, at)) expect(isInside(to, place), JSON.stringify([from, to, at])).toBe(false);
  }
});

it('finds the place in the longest line, and in the longest note without a long wait', () => {
  const line = Array.from({ length: 1365 }, (_, index) => String(index).padStart(5, '0')).join(' ');
  expect(moveCursor(line, 'New ' + line + ' new', 6000)).toBe(6004);
  const note = Array(12).fill(line).join('\n');
  const start = performance.now();
  expect(moveCursor(note, note.replaceAll('0000', 'zero'), 50000)).toBeGreaterThan(40000);
  expect(performance.now() - start).toBeLessThan(500);
});
