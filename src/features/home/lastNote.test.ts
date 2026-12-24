// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { noteToGoOnWith } from './lastNote';

const note = (id: string, updatedAt: number, html = '<p>Some words</p>', title = `Note ${id}`) => ({ id, title, html, updatedAt, createdAt: 1 });
const box = (words: string, isTicked = false) =>
  `<li data-type="taskItem" data-checked="${isTicked}"><label><input type="checkbox"></label><div><p>${words}</p></div></li>`;
const list = (...boxes: string[]) => `<ul data-type="taskList">${boxes.join('')}</ul>`;

describe('the note on Home', () => {
  it('is the one that was changed last, wherever it stands in the saved list', () => {
    expect(noteToGoOnWith([note('a', 5), note('b', 9), note('c', 7)])).toEqual({ id: 'b', name: 'Note b' });
  });

  it('is rather one with something left to tick, and says the first of it', () => {
    const trip = note('trip', 7, list(box('Warm jacket', true), box('Charger'), box('Board game')));
    expect(noteToGoOnWith([note('a', 9), trip])).toEqual({ id: 'trip', name: 'Note trip', next: 'Charger' });
    expect(noteToGoOnWith([note('a', 9), note('done', 7, list(box('Warm jacket', true)))])).toEqual({ id: 'a', name: 'Note a' });
  });

  it('looks only at the last three for that, so that an old list does not stay on Home for ever', () => {
    const old = note('old', 1, list(box('Paint the fence')));
    expect(noteToGoOnWith([old, note('a', 9), note('b', 8), note('c', 7)])).toEqual({ id: 'a', name: 'Note a' });
    expect(noteToGoOnWith([old, note('a', 9), note('b', 8)])?.id).toBe('old');
  });

  it('says of a box only its own words, not those of the boxes in it', () => {
    const nested = list(box('Packed', true), `<li data-type="taskItem" data-checked="false"><div><p>Pack\n  the  car</p>${list(box('Boots'))}</div></li>`);
    expect(noteToGoOnWith([note('a', 1, nested)])?.next).toBe('Pack the car');
  });

  it('reads the boxes of very old notes too', () => {
    const line = (words: string, ticked = '') =>
      `<div class="note-check-row"><input type="checkbox" ${ticked}><span class="note-check-text">${words}</span></div>`;
    expect(noteToGoOnWith([note('a', 1, line('Done', 'checked') + line(' ') + line('Call Sam'))])?.next).toBe('Call Sam');
  });

  it('passes over empty notes, and gives one without a title the name it has on its page', () => {
    const all = [note('empty', 9, '<p></p>', ' '), note('words', 8, '<p>Only words</p>', ''), note('title', 7, '', 'Only a title')];
    expect(noteToGoOnWith(all)).toEqual({ id: 'words', name: 'Untitled Note' });
    expect(noteToGoOnWith([all[0], all[2]])).toEqual({ id: 'title', name: 'Only a title' });
    expect(noteToGoOnWith([all[0]])).toBeNull();
  });

  it('lets a damaged entry hide no other one, and runs nothing that stands in a note', () => {
    const odd = [null, 7, 'x', {}, { id: 3 }, { id: 'n', title: 5, html: null, updatedAt: 'x' }, note('good', 9)];
    expect(noteToGoOnWith(odd)?.id).toBe('good');
    for (const all of [null, undefined, {}, 'x', []]) expect(noteToGoOnWith(all)).toBeNull();

    const seen = window as unknown as { seen?: boolean };
    noteToGoOnWith([note('bad', 1, '<img src=x onerror="window.seen = true"><script>window.seen = true</script>')]);
    expect(seen.seen).toBeUndefined();
  });

  it('leaves the saved list in its order', () => {
    const all = [note('a', 1), note('b', 2)];
    noteToGoOnWith(all);
    expect(all.map(({ id }) => id)).toEqual(['a', 'b']);
  });
});
