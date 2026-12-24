import { expect, it } from 'vitest';
import data from './searchAccuracy.json';
import { createWorkspaceSearch } from './searchEngine';
import { findDejaVuMatches, SEARCH_LIMITS, type DejaVuItemKind } from './similarity';
import type { ReminderItem } from '../../domain/reminders/types';

// How often search finds the right item of one made-up person. It needs no download: the file
// also holds how alike the app's model found every search and item, two characters for each item.
// Real notes are messier, so read the numbers as "better or worse than before".

const items = data.items.map(([id, kind, title, text]) => ({ id, kind: kind as DejaVuItemKind, title, text }));
const notes = items.filter(({ kind }) => kind === 'note')
  .map(({ id, title, text }) => ({ id, title, html: `<p>${text}</p>`, updatedAt: 1 }));
const reminders = items.filter(({ kind }) => kind === 'reminder')
  .map(({ id, title }): ReminderItem => ({ id, title, tag: 'Today', completed: false, subReminders: [], schedule: null }));
const search = createWorkspaceSearch(notes, reminders);

function results(query: string, alike: string) {
  const rows = items.map(({ id, kind, title }, i) => {
    const score = parseInt(alike.slice(2 * i, 2 * i + 2), 36) / 1000;
    return { kind, itemId: id, title, vector: [score, Math.sqrt(1 - score * score)] };
  });
  const matches = findDejaVuMatches([1, 0], rows, { ...SEARCH_LIMITS, queryTitle: query });
  const hits = search(query, 5);
  const { notes, reminders } = matches.length ? search.enrich(hits, matches, 5, true) : hits;
  return [notes.map((hit) => hit.id), reminders.map((hit) => hit.id)];
}

// Exact on purpose: a change that moves these numbers has to show what search won or lost.
it.each([
  ['meaning', { searches: 89, listed: 79, first: 69 }],
  ['words', { searches: 8, listed: 8, first: 8 }],
  ['slips', { searches: 15, listed: 13, first: 13 }]
] as const)('finds the right item: %s', (kind, expected) => {
  const found = data.searches[kind].map(([query, right, alike]) => {
    const lists = results(query, alike);
    const fits = (id?: string) => !!id && right.split(' ').includes(id);
    return { listed: lists.flat().some(fits), first: lists.some(([id]) => fits(id)) };
  });
  expect({
    searches: found.length,
    listed: found.filter(({ listed }) => listed).length,
    first: found.filter(({ first }) => first).length
  }).toEqual(expected);
});

it('shows few items when nothing fits the search', () => {
  const shown = data.searches.nothing.map(([query, , alike]) => results(query, alike).flat().length);
  expect({ searches: shown.length, items: shown.reduce((sum, n) => sum + n, 0) }).toEqual({ searches: 22, items: 68 });
});
