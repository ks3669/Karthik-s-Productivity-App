import { describe, expect, it } from 'vitest';
import { addNewer, mergeChange, separate, type ListState } from './mergeChange';
import type { SyncIdItem } from './syncMerge';

type Any = SyncIdItem & Record<string, unknown>;
const reminder = (id: string, more: object = {}): Any =>
  ({ id, title: id, tag: 'General', completed: false, updatedAt: 1, subReminders: [], ...more });
const note = (id: string, html: string, more: object = {}): Any => ({ id, title: id, html, updatedAt: 1, ...more });
const ids = (list: SyncIdItem[] = []) => list.map(({ id }) => id);
const textIn = (list: SyncIdItem[] = []) => list.map((item) => (item as Any).html).join();
const edit = (list: Any[], id: string, change: object) =>
  list.map((item) => (item.id === id ? { ...item, ...change } : item));
const without = (list: Any[], id: string) => list.filter((item) => item.id !== id);
const bin = (item: Any, deletedAt = 50): Any => ({ ...item, deletedAt });

/** Both tabs start with the same lists, and neither has seen the other's change. */
function bothChange(start: ListState, first: ListState, second: ListState): ListState {
  return mergeChange(start, second, mergeChange(start, first, start));
}

/** The same, but the later change arrives first. Nothing may depend on that. */
function eitherWay(start: ListState, first: ListState, second: ListState): ListState {
  const result = bothChange(start, first, second);
  expect(bothChange(start, second, first)).toEqual(result);
  // Hearing of a change a second time makes no difference either.
  expect(mergeChange(start, first, result)).toEqual(result);
  expect(mergeChange(start, second, result)).toEqual(result);
  return result;
}

const start = [reminder('a'), reminder('b'), reminder('c')];

it('keeps what another tab added, while an older tab ticks something else', () => {
  const { items } = mergeChange(
    { items: start }, { items: edit(start, 'b', { completed: true, updatedAt: 9 }) }, { items: [reminder('new'), ...start] }
  );
  expect(ids(items)).toEqual(['new', 'a', 'b', 'c']);
  expect(items![2]).toMatchObject({ completed: true, updatedAt: 9 });
});

it('keeps two items added at the same moment, both in front', () => {
  const { items } = bothChange(
    { items: start }, { items: [reminder('one'), ...start] }, { items: [reminder('two'), ...start] }
  );
  expect(ids(items)).toEqual(['two', 'one', 'a', 'b', 'c']);
});

it('does not bring back what another tab removed', () => {
  const { items } = eitherWay({ items: start }, { items: without(start, 'c') }, { items: edit(start, 'a', { tag: 'Urgent' }) });
  expect(ids(items)).toEqual(['a', 'b']);
});

it('keeps different changes to one item, and its steps', () => {
  const one = [reminder('a', { subReminders: [{ id: 's1', title: 'Step', completed: false }] })];
  const { items } = eitherWay(
    { items: one },
    { items: edit(one, 'a', { title: 'New title', updatedAt: 5, subReminders: [
      { id: 's1', title: 'Step', completed: false }, { id: 's2', title: 'From the first tab', completed: false }] }) },
    { items: edit(one, 'a', { completed: true, completedAt: 6, updatedAt: 6, subReminders: [
      { id: 's1', title: 'Step', completed: true }, { id: 's3', title: 'From the second tab', completed: false }] }) }
  );
  expect(items).toHaveLength(1);
  expect(items![0]).toMatchObject({ title: 'New title', completed: true, completedAt: 6, updatedAt: 7 });
  expect((items![0] as Any).subReminders).toEqual([
    { id: 's1', title: 'Step', completed: true },
    { id: 's3', title: 'From the second tab', completed: false },
    { id: 's2', title: 'From the first tab', completed: false }
  ]);
});

it('takes the later change when both tabs changed the same thing', () => {
  const { items } = eitherWay(
    { items: start },
    { items: edit(start, 'a', { title: 'First', schedule: { date: '2027-01-01', time: null }, updatedAt: 5 }) },
    { items: edit(start, 'a', { title: 'Second', schedule: { date: null, time: '09:00' }, updatedAt: 6 }) }
  );
  // A date and a time belong together, so they are never mixed from two tabs.
  expect(items![0]).toMatchObject({ title: 'Second', schedule: { date: null, time: '09:00' } });
});

// In both orders of the alphabet, because a step has no time that could decide.
it.each([['Buy oat milk', 'Buy almond milk'], ['Buy almond milk', 'Buy oat milk']])(
  'takes the later name when both tabs renamed the same step (%s, then %s)', (first, second) => {
    const steps = (title: string, completed = false) => [
      { id: 's1', title, completed }, { id: 's2', title: 'Ticked first, removed later', completed }];
    const one = [reminder('a', { subReminders: steps('Buy milk') })];
    const { items } = eitherWay(
      { items: one },
      { items: edit(one, 'a', { subReminders: steps(first, true), updatedAt: 5 }) },
      { items: edit(one, 'a', { subReminders: steps(second).slice(0, 1), updatedAt: 6 }) }
    );
    expect((items![0] as Any).subReminders).toEqual([{ id: 's1', title: second, completed: true }]);
  });

it('ticks once when both tabs tick the same item', () => {
  const ticked = { items: edit(start, 'a', { completed: true }) };
  expect(bothChange({ items: start }, ticked, ticked).items![0]).toMatchObject({ completed: true });
});

it('forgets a value that this tab removed', () => {
  const placed = edit(start, 'a', { category: 'home' });
  const { items } = mergeChange({ items: placed }, { items: start }, { items: edit(placed, 'a', { title: 'Renamed' }) });
  expect(items![0]).toEqual({ ...start[0], title: 'Renamed' });
});

/** A list with one line. Somebody adds a line to it while somebody else takes the whole list away: those two texts do not fit together. */
const LIST = '<ul><li><p>Start</p></li></ul>';
const added = (words: string) => `<ul><li><p>Start</p></li><li><p>${words}</p></li></ul>`;

it('puts the words of both together when two tabs wrote in the same note without seeing each other', () => {
  const notes = [note('n', '<p>Start</p><p>End</p>', { title: 'Plan', shareIds: ['s'] }), note('m', '<p>Other</p>')];
  const write = (html: string, updatedAt: number) => ({ items: edit(notes, 'n', { html, updatedAt }) });
  const joined = (html: string) => [note('n', html, { title: 'Plan', shareIds: ['s'], updatedAt: 7 }), notes[1]];
  expect(eitherWay({ items: notes }, write('<p>Start one</p><p>End</p>', 5), write('<p>Start</p><p>End two</p>', 6)).items)
    .toEqual(joined('<p>Start one</p><p>End two</p>'));
  // At the very same place, a change goes in front of what is saved. So whoever is typing goes on right behind their own words.
  const [one, two] = [write('<p>Start one</p><p>End</p>', 5), write('<p>Start two</p><p>End</p>', 6)];
  expect(bothChange({ items: notes }, one, two).items).toEqual(joined('<p>Start two one</p><p>End</p>'));
  expect(bothChange({ items: notes }, two, one).items).toEqual(joined('<p>Start one two</p><p>End</p>'));
});

it('puts a tick in a list together with what somebody else writes there, and makes no extra note', () => {
  const box = (words: string, checked = false) => `<li data-checked="${checked}" data-type="taskItem"><label><input type="checkbox"${checked ? ' checked="checked"' : ''}>` +
    `<span></span></label><div><p>${words}</p></div></li>`;
  const list = (...lines: string[]) => `<ul data-type="taskList">${lines.join('')}</ul>`;
  const notes = [note('n', list(box('Tent'), box('Mats')))];
  const { items } = eitherWay(
    { items: notes },
    { items: edit(notes, 'n', { html: list(box('Tent, the big one'), box('Mats'), box('Lamp')), updatedAt: 5 }) },
    { items: edit(notes, 'n', { html: list(box('Tent', true), box('Mats')), updatedAt: 6 }) }
  );
  expect(items).toEqual([note('n', list(box('Tent, the big one', true), box('Mats'), box('Lamp')), { updatedAt: 7 })]);
});

it('has everything once when a change arrives again, for example from a tab that was closed', () => {
  const notes = [note('n', '<p>Start</p>')];
  const write = (html: string, updatedAt: number) => ({ items: edit(notes, 'n', { html, updatedAt }) });
  const changes = [write('<p>Start one</p>', 5), write('<p>Start</p><p>two</p>', 6), write('<p>Start three</p>', 7)];
  const all = changes.reduce((saved, change) => mergeChange({ items: notes }, change, saved), { items: notes } as ListState);
  expect((all.items![0] as Any).html).toBe('<p>Start three one</p><p>two</p>');
  for (const change of changes) expect((mergeChange({ items: notes }, change, all).items![0] as Any).html).toBe('<p>Start three one</p><p>two</p>');
});

it.each([
  // Only when two tabs get the same letters at the very same moment. One person with one keyboard cannot do that.
  ['at the very same moment: what is the same is there once', 0, ' Written on the right. left.'],
  ['one word later: both sentences are whole', 9, ' Written on the right. Written on the left.']
])('has every word when two tabs type sentences that begin alike, %s', (_name, lag, both) => {
  const typed = (words: string, updatedAt: number) => ({ items: [note('n', `<p>Frost.${words}</p>`, { updatedAt })] });
  const sentences = [' Written on the left.', ' Written on the right.'];
  let saved: ListState = typed('', 1);
  for (let key = 0; key < 40; key += 1) {
    for (const [tab, words] of sentences.entries()) {
      const at = key - tab * lag;
      if (at < 0 || at >= words.length) continue;
      const time = (one: number) => (one ? 10 * (one + tab * lag) + tab : 1);
      saved = mergeChange(typed(words.slice(0, at), time(at)), typed(words.slice(0, at + 1), time(at + 1)), saved, { isSure: true });
    }
  }
  expect((saved.items as Any[]).map(({ html }) => html)).toEqual([`<p>Frost.${both}</p>`]);
});

it('keeps both texts when they do not fit together', () => {
  const notes = [note('n', LIST, { title: 'Plan', shareIds: ['s'] }), note('m', '<p>Other</p>')];
  const change = [
    { items: edit(notes, 'n', { html: added('one'), updatedAt: 5 }) },
    { items: edit(notes, 'n', { html: '<p>two</p>', updatedAt: 6 }) }
  ];
  const { items } = eitherWay({ items: notes }, change[0], change[1]);
  expect(items).toEqual([
    note('n', '<p>two</p>', { title: 'Plan', shareIds: ['s'], updatedAt: 6 }),
    note(expect.stringMatching(/^n-\w+$/), added('one'), { title: 'Plan (other version)', updatedAt: 5 }),
    notes[1]
  ]);
});

it('makes no extra note when only one tab wrote, or both wrote the same', () => {
  const notes = [note('n', '<p>Start</p>')];
  const write = (html: string) => ({ items: edit(notes, 'n', { html }) });
  const pin = { items: edit(notes, 'n', { pinned: true }) };
  expect(bothChange({ items: notes }, write('<p>One</p>'), pin).items).toEqual([note('n', '<p>One</p>', { pinned: true })]);
  expect(bothChange({ items: notes }, pin, write('<p>One</p>')).items).toEqual([note('n', '<p>One</p>', { pinned: true })]);
  expect(bothChange({ items: notes }, write('<p>Same</p>'), write('<p>Same</p>')).items).toHaveLength(1);
  expect(bothChange({ items: notes }, write(''), write('<p>One</p>')).items).toHaveLength(1);
});

it('puts the newest version in the bin when one tab changed it and the other deleted it', () => {
  const state = { items: start, bin: [] };
  const deleted = { items: without(start, 'b'), bin: [bin(start[1])] };
  const result = eitherWay(state, { items: edit(start, 'b', { title: 'Changed first' }), bin: [] }, deleted);
  expect(ids(result.items)).toEqual(['a', 'c']);
  expect(result.bin).toEqual([bin({ ...start[1], title: 'Changed first' })]);
});

it('brings an item back from the bin when it is changed after another tab deleted it', () => {
  const state = { items: start, bin: [bin(reminder('old'))] };
  const deleted = { items: without(start, 'b'), bin: [bin({ ...start[1], tag: 'Urgent' }), ...state.bin] };
  const result = eitherWay(state, deleted, { items: edit(start, 'b', { completed: true, updatedAt: 60 }), bin: state.bin });
  expect(result.items).toEqual([start[0], { ...start[1], tag: 'Urgent', completed: true, updatedAt: 61 }, start[2]]);
  expect(ids(result.bin)).toEqual(['old']);
});

it('leaves an item alone that another tab changed after it was removed here', () => {
  const state = { items: start, bin: [bin(reminder('x')), bin(reminder('y'))] };
  const later = { ...state, bin: [bin(reminder('x'), 70), state.bin[1]] };
  expect(mergeChange(state, { items: start, bin: [] }, later).bin).toEqual([later.bin[0]]);
});

it('keeps an item once when both tabs delete it or put it back', () => {
  const state = { items: start, bin: [] };
  const deleted = (at: number) => ({ items: without(start, 'a'), bin: [bin(start[0], at)] });
  expect(eitherWay(state, deleted(50), deleted(60))).toEqual({ items: [start[1], start[2]], bin: [bin(start[0], 60)] });
  const back = (at: number) => ({ items: [{ ...start[0], updatedAt: at }, start[1], start[2]], bin: [] });
  expect(eitherWay(deleted(50), back(70), back(80))).toEqual(back(80));
});

it('deletes for good only in the bin, and leaves the list alone', () => {
  const old = [bin(reminder('x')), bin(reminder('y'))];
  const result = mergeChange({ bin: old }, { bin: [old[1]] }, { items: start, bin: [bin(reminder('z')), ...old] });
  expect(result.items).toBe(start);
  expect(ids(result.bin)).toEqual(['z', 'y']);
});

it('takes the whole item or nothing when another tab deleted it for good', () => {
  const gone = { items: without(start, 'a'), bin: [{ id: 'a', title: 'a', deletedAt: 5, purged: true, purgedAt: 5 }] };
  const change = (updatedAt: number) => ({ items: edit(start, 'a', { title: 'Kept', updatedAt }), bin: [] });
  const state = { items: start, bin: [] };
  expect(eitherWay(state, gone, change(9))).toEqual(change(9));
  expect(eitherWay(state, change(4), gone)).toEqual(gone);
});

it('never leaves an item in the list and in the bin', () => {
  // A page can show an item in both for a moment, when it reads the list just before another tab deletes.
  const both = { items: start, bin: [bin(start[0])] };
  const saved = { items: without(start, 'a'), bin: both.bin };
  const tick = (more: object) => mergeChange(both, { ...both, items: edit(start, 'a', { completed: true, ...more }) }, saved);
  expect(tick({ updatedAt: 60 })).toEqual({ items: [{ ...start[0], completed: true, updatedAt: 60 }, start[1], start[2]], bin: [] });
  // A pin has no time of its own, so it does not bring a deleted item back.
  expect(tick({})).toEqual({ items: saved.items, bin: [{ ...both.bin[0], completed: true }] });
});

it('leaves an item in the list when it is put back while another tab deletes it for good', () => {
  const state = { items: start, bin: [bin(reminder('x'))] };
  const back = { items: [reminder('x', { updatedAt: 70 }), ...start], bin: [] };
  const purge = { items: start, bin: [] };
  expect(eitherWay(state, back, purge)).toEqual(back);
});

it('keeps the saved one when both tabs add the same item, like a sample note', () => {
  const sample = note('sample', '<p>Sample</p>');
  const mine = { ...sample, html: '<p>My own words</p>', updatedAt: 9 };
  expect(mergeChange({ items: [] }, { items: [sample] }, { items: [mine] }).items).toEqual([mine]);
  expect(mergeChange({ items: [] }, { items: [sample] }, { items: [], bin: [bin(mine)] })).toEqual({ items: [], bin: [bin(mine)] });
  expect(mergeChange({ items: [] }, { items: [mine] }, { items: [sample] }).items).toEqual([mine]);
});

it('makes the result newer than the versions it was made from', () => {
  const tick = { items: edit(start, 'a', { completed: true, updatedAt: 5 }) };
  const { items } = eitherWay({ items: start }, tick, { items: edit(start, 'a', { title: 'Later', updatedAt: 8 }) });
  expect(items![0]).toMatchObject({ title: 'Later', completed: true, updatedAt: 9 });
  // A device whose clock is wrong saved this item in the future. A change made now still counts.
  const ahead = edit(start, 'a', { updatedAt: 99 });
  expect(mergeChange({ items: ahead }, tick, { items: ahead }).items![0]).toMatchObject({ completed: true, updatedAt: 100 });
});

it('makes the result newer, also when the other tab did the same and then deleted it', () => {
  const done = (updatedAt: number) => ({ ...start[0], completed: true, updatedAt });
  const deleted = { items: without(start, 'a'), bin: [bin(done(4), 6)] };
  const result = eitherWay({ items: start, bin: [] }, { items: [done(5), ...without(start, 'a')], bin: [] }, deleted);
  expect(result.bin).toEqual([{ ...done(7), deletedAt: 6 }]);
});

it('keeps what this tab knows when what is saved is older, because an earlier change could not be saved', () => {
  const saved = [note('n', '<p>Old words</p>')];
  const shown = edit(saved, 'n', { html: '<p>New words</p>', updatedAt: 5 });
  const renamed = edit(shown, 'n', { title: 'Name', updatedAt: 6 });
  expect(mergeChange({ items: shown }, { items: renamed }, { items: saved }).items).toEqual(renamed);
});

it('undoes a change, although that brings back an older version', () => {
  const old = bin(start[0]);
  const purge = { bin: [{ id: 'a', title: 'a', deletedAt: 50, purged: true, purgedAt: 90 }] };
  const undone = mergeChange(purge, { bin: [old] }, purge);
  // Newer than what it replaces, so that nothing takes it for the older one later.
  expect(undone.bin).toEqual([{ ...old, updatedAt: 91 }]);
  const renamed = { items: edit(start, 'a', { title: 'New', updatedAt: 9 }) };
  expect(mergeChange(renamed, { items: start }, renamed).items![0]).toEqual({ ...start[0], updatedAt: 10 });
});

it('leaves the time of a note alone when it is only pinned', () => {
  const notes = [note('n', '<p>Text</p>', { updatedAt: 7 })];
  const pinned = { items: edit(notes, 'n', { pinned: true }) };
  expect(mergeChange({ items: notes }, pinned, { items: notes }).items).toEqual(pinned.items);
});

it('keeps what two tabs write in turns without seeing each other, and nothing that its own tab has replaced', () => {
  const first = note('n', '<p>0</p>');
  let saved: ListState = { items: [first] };
  const shows = { one: first, two: first };
  for (let i = 1; i <= 4; i += 1) {
    const tab = i % 2 ? 'one' : 'two';
    const next = { ...shows[tab], html: `<p>${tab} ${i}</p>`, updatedAt: 10 + i };
    saved = mergeChange({ items: [shows[tab]] }, { items: [next] }, saved);
    shows[tab] = next;
  }
  expect(saved.items!.map((item) => (item as Any).html)).toEqual(['<p>two 4</p><p>one 3</p>']);
});

it.each([
  ['Buy 5', 'Buy 5 apples', 1], ['Buy 5', 'Buy 55', 1], ['Buy 5', 'Buy 15', 2], ['Buy 5', 'Buy big 5', 1],
  ['Call Tom', 'Call Tim from work', 2], ['Call Tom', 'Call Tim or Tom', 1], ['Call Tom', 'Call Tim from', 2],
  ['Helo', 'Hello', 1], ['milk', 'make milk', 1],
  ['Ä', 'ÖÄ', 2], ['A and C', 'A, B and C', 1], ['A, B and C', 'A and C', 2], ['A and C', 'A or C', 2]
])('needs for "%s" and the later "%s" %i note(s) when the two do not fit together', (first, later, count) => {
  // Without any tags, as a very old note.
  const notes = [note('n', 'Start')];
  const write = (html: string, updatedAt: number) => ({ items: edit(notes, 'n', { html, updatedAt }) });
  expect(eitherWay({ items: notes }, write(first, 5), write(later, 6)).items).toHaveLength(count);
});

it('never takes an extra note away by itself, also when the note above has all of its words later', () => {
  const notes = [note('n', LIST)];
  const write = (list: Any[], html: string, updatedAt: number) => ({ items: edit(list, 'n', { html, updatedAt }) });
  const [n, extra] = bothChange({ items: notes }, write(notes, added('one'), 5), write(notes, '<p>Later</p>', 6)).items as Any[];
  const here = { items: [{ ...n, html: added('one more'), updatedAt: 9 }, extra] };
  // Two tabs write again.
  const again = bothChange(here, write(here.items, added('one more A'), 20), write(here.items, '<p>B</p>', 21)).items as Any[];
  expect(again.map(({ html }) => html)).toEqual(['<p>B</p>', added('one more A'), added('one')]);
  // Somebody who sees it can throw it away.
  expect(mergeChange(here, { items: [here.items[0]] }, here).items).toEqual([here.items[0]]);
});

it('lists an extra note once when the other tab has made it too', () => {
  const notes = [note('n', LIST), note('m', '<p>Other</p>')];
  const [one, two] = [added('one'), '<p>two</p>'].map((html, i) => ({ items: edit(notes, 'n', { html, updatedAt: 5 + i }) }));
  const [n, extra, m] = bothChange({ items: notes }, one, two).items!;
  // The other tab tells the later text and the extra note together, and moved the notes as well.
  expect(mergeChange({ items: notes }, { items: [n, extra, m] }, one).items).toEqual([n, extra, m]);
  expect(mergeChange({ items: notes }, { items: [m, n, extra] }, one).items).toEqual([m, n, extra]);
});

it('keeps the other text in the bin when the note was deleted meanwhile', () => {
  const notes = [note('n', LIST)];
  const typed = { items: edit(notes, 'n', { html: added('One'), updatedAt: 5 }), bin: [] };
  const deleted = { items: [], bin: [bin({ ...notes[0], html: '<p>Two</p>', updatedAt: 6 })] };
  const result = eitherWay({ items: notes, bin: [] }, typed, deleted);
  expect(result.items).toEqual([]);
  expect(result.bin).toEqual([
    deleted.bin[0], note(expect.stringMatching(/^n-\w+$/), added('One'), { title: 'n (other version)', updatedAt: 5, deletedAt: 50 })
  ]);
});

it('keeps every text when three tabs wrote at the same moment', () => {
  const notes = [note('n', '<p>Start</p>')];
  const write = (html: string) => ({ items: edit(notes, 'n', { html, updatedAt: 5 }) });
  const { items } = mergeChange({ items: notes }, write('<p>Three</p>'), bothChange({ items: notes }, write('<p>One</p>'), write('<p>Two</p>')));
  expect(textIn(items).match(/\w{3,}/g)!.sort()).toEqual(['One', 'Three', 'Two']);
  const [one, two] = [added('One'), added('Two')].map(write);
  const all = mergeChange({ items: notes }, write('<p>Three</p>'), bothChange({ items: notes }, one, two));
  expect(textIn(all.items).match(/One|Two|Three/g)!.sort()).toEqual(['One', 'Three', 'Two']);
});

it('never writes over an extra note that somebody changed', () => {
  const notes = [note('n', 'Start')];
  const write = (html: string, updatedAt: number) => ({ items: edit(notes, 'n', { html, updatedAt }) });
  const { items } = eitherWay({ items: notes }, write('One', 5), write('Two', 6));
  const changed = edit(items as Any[], items![1].id, { html: 'Mine now', updatedAt: 8 });
  // The first text arrives once more, for example from a tab that was closed.
  const result = mergeChange({ items: notes }, write('One', 5), { items: changed }).items as Any[];
  expect(result.map(({ html }) => html)).toEqual(['Two', 'One', 'Mine now']);
  expect(new Set(ids(result)).size).toBe(3);
});

it('does not bring back an extra note that was thrown away', () => {
  const notes = [note('n', LIST)];
  const write = (html: string, updatedAt: number) => ({ items: edit(notes, 'n', { html, updatedAt }) });
  const { items } = bothChange({ items: notes }, write(added('One'), 5), write('<p>Two</p>', 6));
  const thrown = { items: [items![0]], bin: [bin(items![1] as Any)] };
  expect(mergeChange({ items: notes }, write(added('One'), 5), thrown)).toEqual(thrown);
});

describe('an item that is in the list and in the bin at once', () => {
  // An older version of the app made these with two tabs, and two devices or an import still can.
  const listed = note('n', '<p>New words</p>', { updatedAt: 50, shareIds: ['s'] });
  const binned = bin(note('n', '<p>Old words</p>', { shareIds: ['s'] }), 60);
  const saved = { items: [listed, note('m', '<p>Other</p>')], bin: [binned] };
  const page = { items: saved.items as Any[], bin: [{ ...note('n-60', '<p>Old words</p>'), title: 'n', deletedAt: 60 }] };
  const marker = (purgedAt: number): Any => ({ id: 'n', title: 'n', deletedAt: 30, purged: true, purgedAt });

  it('is two versions, and each gets an id of its own', () => {
    expect(separate(saved)).toEqual(page);
    expect(separate(page)).toBe(page);
    // In one place the newest version keeps the id.
    expect(ids(separate({ items: [note('n', 'a'), listed] }).items)).toEqual(['n-1', 'n']);
    expect(ids(separate({ bin: [bin(listed, 70), binned] }).bin)).toEqual(['n', 'n-60']);
    // Exactly the same twice is once too often. An id that is taken is not used again.
    expect(separate({ items: [listed, { ...listed }] }).items).toEqual([listed]);
    expect(ids(separate({ ...saved, items: [listed, note('n-60', 'Mine')] }).bin)).toEqual(['n-60-60']);
  });

  it('is only a marker once it was deleted for good, unless somebody put it back later', () => {
    expect(separate({ items: [listed], bin: [marker(70)] })).toEqual({ items: [], bin: [marker(70)] });
    expect(separate({ items: [listed], bin: [marker(40)] })).toEqual({ items: [listed], bin: [] });
    expect(separate({ bin: [marker(70), binned] })).toEqual({ bin: [marker(70)] });
  });

  const { deletedAt: _d, ...old } = page.bin[0];
  it.each<[string, ListState]>([
    ['pins it', { ...page, items: edit(page.items, 'n', { pinned: true }) }],
    ['renames it', { ...page, items: edit(page.items, 'n', { title: 'Name', updatedAt: 90 }) }],
    ['shares it', { ...page, items: edit(page.items, 'n', { shareIds: ['s', 't'] }) }],
    ['writes in it', { ...page, items: edit(page.items, 'n', { html: '<p>Newest</p>', updatedAt: 90 }) }],
    ['deletes it', { items: without(page.items, 'n'), bin: [bin(listed, 90), ...page.bin] }],
    ['puts the old version back', { items: [{ ...old, updatedAt: 90 }, ...page.items], bin: [] }],
    ['deletes the old version for good', { ...page, bin: [] }],
    ['changes something else', { ...page, items: edit(page.items, 'm', { title: 'Name', updatedAt: 90 }) }]
  ])('ends up exactly as the page shows it when somebody %s', (_name, next) => {
    const once = mergeChange(page, next, saved);
    expect(once).toEqual(next);
    // Without the database every change is applied twice.
    expect(mergeChange(page, next, once)).toEqual(next);
  });

  it('keeps the version in the list for a page that shows both with one id', () => {
    const pinned = { ...saved, items: edit(saved.items, 'n', { pinned: true }) };
    expect(mergeChange(saved, pinned, saved)).toEqual({ items: pinned.items, bin: page.bin });
  });

  it.each([1, 2])('never loses its words in the list, whatever two tabs do (every change applied %i time(s))', (times) => {
    for (let seed = 1; seed <= 2000; seed += 1) {
      let state = seed * 7919;
      const roll = (sides: number) => { state = (state * 1664525 + 1013904223) >>> 0; return Math.floor((state / 2 ** 32) * sides); };
      const first = { ...saved, items: edit(saved.items, 'n', { updatedAt: roll(2) ? 50 : 70 }) };
      let now: ListState = first;
      const views = [first, first];
      for (let step = 0, time = 100; step < 6; step += 1, time += 1 + roll(3)) {
        const [tab, what] = [roll(2), roll(6)];
        const view = views[tab];
        if (what === 4) views[tab] = now as typeof first;
        else if (what === 5) now = addNewer(now, view, 'other');
        else {
          const change = [{ pinned: roll(2) > 0 }, { title: `Name ${step}`, updatedAt: time }, { shareIds: [`s${step}`] }, { title: `Other ${step}`, updatedAt: time }][what];
          views[tab] = { ...view, items: edit(view.items, what === 3 ? 'm' : 'n', change) };
          for (let i = 0; i < times; i += 1) now = mergeChange(view, views[tab], now);
        }
      }
      expect((now.items as Any[]).filter(({ id }) => id === 'n').map(({ html }) => html), `run ${seed}`).toEqual(['<p>New words</p>']);
    }
  });
});

it('applies a new order, and leaves items from another tab next to their neighbours', () => {
  const moved = [start[2], start[0], start[1]];
  const saved = [reminder('new'), start[0], start[1], reminder('after b'), start[2]];
  expect(ids(mergeChange({ items: start }, { items: moved }, { items: saved }).items)).toEqual(['new', 'c', 'a', 'b', 'after b']);
  // Without a move of its own, a tab leaves the order alone.
  expect(ids(mergeChange({ items: start }, { items: edit(start, 'a', { tag: 'Today' }) }, { items: moved }).items)).toEqual(['c', 'a', 'b']);
});

it('saves the whole list when nothing was saved before, and nothing at all when nothing changed', () => {
  const next = edit(start, 'a', { completed: true });
  expect(mergeChange({ items: start }, { items: next }, {})).toEqual({ items: next, bin: undefined });
  expect(mergeChange({ items: start }, { items: [...start] }, {})).toEqual({ items: undefined, bin: undefined });
  // Everything was deleted elsewhere. That is not the same as "never saved".
  expect(mergeChange({ items: start }, { items: next }, { items: [] }).items).toEqual([next[0]]);
});

it('never changes the lists it is given', () => {
  const lists = { items: start, bin: [bin(reminder('old'))] };
  const text = JSON.stringify(lists);
  mergeChange(lists, { items: edit(start, 'a', { title: 'x' }), bin: [] }, lists);
  expect(JSON.stringify(lists)).toBe(text);
});

it('adds the work of a tab that was closed too early, without removing anything', () => {
  const saved = { items: [reminder('new'), ...start], bin: [bin(reminder('gone'))] };
  const items = [reminder('mine', { updatedAt: 30 }), reminder('gone'), { ...start[0], completed: true, updatedAt: 30 }, start[2]];
  const result = addNewer(saved, { items }, 'other');
  // 'b' is missing in the closed tab. It may have been deleted there, but nobody can tell.
  expect(ids(result.items)).toEqual(['mine', 'new', 'a', 'b', 'c']);
  expect(result.items![2]).toMatchObject({ completed: true });
  expect(result.bin).toBe(saved.bin);
  expect(addNewer(result, { items }, 'other')).toEqual(result);
});

it('keeps the newest version of an item, in the list or the bin it was last in', () => {
  const saved: { items: Any[]; bin: Any[] } = { items: [{ ...start[0], title: 'Newer', updatedAt: 40 }, start[1]], bin: [bin(start[2])] };
  const closed: Any[] = [{ ...start[0], title: 'Older', updatedAt: 30 }, { ...start[2], updatedAt: 60 }];
  const result = addNewer(saved, { items: closed, bin: [bin(start[1])] }, 'other');
  expect(result).toEqual({ items: [saved.items[0], closed[1]], bin: [bin(start[1])] });
  // A pin has no time of its own, so whoever asks has to say which copy counts.
  const [plain, pinned] = [note('n', '<p>Same</p>'), note('n', '<p>Same</p>', { pinned: true })];
  expect(addNewer({ items: [plain] }, { items: [pinned] }, 'other').items).toEqual([pinned]);
  expect(addNewer({ items: [plain] }, { items: [pinned] }, 'saved').items).toEqual([plain]);
  // Neither has the order.
  const moved = [start[2], start[0], start[1]];
  expect(ids(addNewer({ items: start }, { items: moved }, 'other').items)).toEqual(['c', 'a', 'b']);
  expect(ids(addNewer({ items: start }, { items: [reminder('new'), ...moved] }, 'saved').items)).toEqual(['new', 'a', 'b', 'c']);
  expect(addNewer({}, { items: start }, 'other')).toEqual({ items: start, bin: undefined });
  expect(addNewer({}, { bin: [bin(start[0])] }, 'saved')).toEqual({ items: undefined, bin: [bin(start[0])] });
});

it.each([['in the future', 5000], ['missing', undefined]])('picks the same place in every tab when the time of the words is %s', (_name, updatedAt) => {
  // Deleting leaves the time of the words alone, so the one in the bin is the later one.
  const words = note('n', '<p>Words</p>', { updatedAt });
  const [listed, binned] = [{ items: [words], bin: [] }, { items: [], bin: [bin(words)] }];
  for (const equal of ['saved', 'other'] as const) {
    expect(addNewer(listed, binned, equal)).toEqual(binned);
    expect(addNewer(binned, listed, equal)).toEqual(binned);
  }
  // A pin has no time either.
  const pinned = { items: edit([words], 'n', { pinned: true }), bin: [] };
  expect(eitherWay(listed, binned, pinned)).toEqual({ items: [], bin: edit(binned.bin, 'n', { pinned: true }) });
});

it('keeps the words when the marker of an item that was deleted for good has the same time', () => {
  const words = note('n', '<p>Words</p>', { updatedAt: 60 });
  const marker = { items: [], bin: [{ id: 'n', deletedAt: 50, purged: true, purgedAt: 60 }] };
  for (const kept of [{ items: [words], bin: [] }, { items: [], bin: [bin(words)] }]) {
    expect(addNewer(kept, marker, 'other')).toEqual(kept);
    expect(addNewer(marker, kept, 'saved')).toEqual(kept);
  }
});

it('takes newer words along into the bin when a tab that did not know them deleted the item', () => {
  const [old, newer] = [note('n', '<p>Old words</p>'), note('n', '<p>New words</p>', { pinned: true, updatedAt: 40 })];
  const deleted = { items: [], bin: [bin(old)] };
  // The time is newer than both, or an old copy could win over these words later.
  const both = { items: [], bin: [bin({ ...newer, updatedAt: 51 })] };
  expect(addNewer({ items: [newer], bin: [] }, deleted, 'other')).toEqual(both);
  expect(addNewer(deleted, { items: [newer], bin: [] }, 'saved')).toEqual(both);
  // Nothing comes back into an item that was deleted for good.
  const gone = { items: [], bin: [{ id: 'n', deletedAt: 50, purged: true, purgedAt: 60 }] };
  expect(addNewer({ items: [newer], bin: [] }, gone, 'other')).toEqual(gone);
  expect(addNewer(gone, { items: [newer], bin: [] }, 'other')).toEqual(gone);
});

/** Made-up numbers that are the same on every run. */
function dice(seed: number) {
  let state = seed;
  return (sides: number) => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * sides);
  };
}

it('loses nothing in long chains of changes from three tabs that never hear of each other', () => {
  for (let seed = 1; seed <= 500; seed += 1) {
    const roll = dice(seed * 7919);
    const first = [note('x', 'x0'), note('y', 'y0')];
    const views: Required<ListState>[] = Array.from({ length: 3 }, () => ({ items: first, bin: [] }));
    const newest = new Map<string, string>();
    let saved: ListState = { items: first, bin: [] };
    // Now and then two changes happen at the same moment.
    for (let step = 1, time = 2; step <= 12; step += 1, time += roll(3)) {
      const tab = roll(3);
      const items = [...views[tab].items] as Any[];
      const binned = [...views[tab].bin] as Any[];
      const at = roll(items.length || 1);
      const [item, action] = [items[at], roll(5)];
      const html = `${tab} wrote ${step}`;
      if (action === 0 || !item) {
        items.unshift(note(`${tab}-${step}`, html, { updatedAt: time }));
        newest.set(`${tab} ${tab}-${step}`, html);
      } else if (action === 1) {
        items[at] = { ...item, html, updatedAt: time };
        newest.set(`${tab} ${item.id}`, html);
      } else if (action === 2) items[at] = { ...item, pinned: !item.pinned };
      else if (action === 3) binned.unshift({ ...items.splice(at, 1)[0], deletedAt: time });
      else if (binned.length) items.unshift({ ...binned.splice(roll(binned.length), 1)[0], deletedAt: undefined, updatedAt: time });
      saved = mergeChange(views[tab], { items, bin: binned }, saved);
      views[tab] = { items, bin: binned };
    }
    const all = [...saved.items!, ...saved.bin!] as Any[];
    expect(new Set(ids(all)).size, `seed ${seed}: an item is there twice`).toBe(all.length);
    const missing = views.flatMap(({ items, bin: binned }) => ids([...items, ...binned])).filter((id) => !ids(all).includes(id));
    expect(missing, `seed ${seed}: items`).toEqual([]);
    const lost = [...newest].filter(([, text]) => !all.some(({ html }) => html === text));
    expect(lost, `seed ${seed}: texts`).toEqual([]);
  }
}, 60_000); // Quick, but a busy computer may need longer than the usual limit.
