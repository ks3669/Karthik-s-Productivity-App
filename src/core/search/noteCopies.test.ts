// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { libraryRows, visibleRows } from '../../features/notes/utils/libraryRows';
import { createOriginalFinder } from '../../domain/notes/shareLinks';
import type { NoteItem } from '../../domain/notes/types';
import { sharedEntriesToSearchNotes, type CachedSharedNote } from '../contributions/sharedSearchCache';
import { createNotesSearchIndex, createWorkspaceSearch } from './searchEngine';
import { candidates } from './semanticIndex';

const text = 'Healthcare and science';
const original: NoteItem = {
  id: 'mine', title: 'AI concepts', html: `<p>${text}</p>`, updatedAt: 1, shareIds: ['a', 'b', 'c']
};
const copy = (id: string, bodyText = text, owner = true): CachedSharedNote => ({
  id, title: 'AI concepts', owner, name: 'peer' + id, access: 'write', state: 'accepted', unread: false,
  bodyText, updatedAt: 1
});
const workspace = (notes: NoteItem[], shares: CachedSharedNote[], trash: NoteItem[] = []) =>
  [...notes, ...sharedEntriesToSearchNotes(shares, createOriginalFinder(notes, trash)).notes];
const search = (query: string, notes: NoteItem[], shares: CachedSharedNote[], limit = 5) =>
  createWorkspaceSearch(workspace(notes, shares), [])(query, limit).notes;

describe('one search result per note', () => {
  it('shows the shared copy once, however many people have it', () => {
    expect(search('health', [original], [copy('a')])).toMatchObject([{ id: 'shared:a', copies: 1 }]);
    const [card, ...rest] = search('health', [original], [copy('a'), copy('b'), copy('c')]);
    expect(rest).toEqual([]);
    expect(card).toMatchObject({ id: 'shared:a', copies: 3 });
    expect(card.privateOriginal).toBeUndefined();
  });

  it('treats people on one shared copy as one text, found through any of them', () => {
    const doc = (entry: CachedSharedNote, id: string) => ({ ...entry, doc: id });
    const shares = [doc(copy('a', ''), 'd'), doc(copy('b', 'penguin'), 'd'), doc(copy('c', ''), 'd')];
    expect(sharedEntriesToSearchNotes(shares).notes).toHaveLength(1);
    expect(search('penguin', [original], shares)).toMatchObject([{ id: 'shared:b', copies: 3 }]);
    expect(search('peerc', [original], shares)).toMatchObject([{ copies: 3 }]);
    expect(search('penguin', [], shares)).toHaveLength(1);
  });

  it('knows the original by its reference after a rename, unless that note is gone', () => {
    const renamed = { ...original, title: 'New name', shareIds: undefined };
    const item = { id: 'z', title: 'AI concepts', owner: true, source: 'mine' };
    expect(createOriginalFinder([renamed])(item)).toBe('mine');
    expect(createOriginalFinder([renamed])({ ...item, owner: false })).toBeUndefined();
    expect(createOriginalFinder([{ ...original, shareIds: undefined, id: 'namesake' }])(item)).toBeUndefined();
  });

  it('leaves the freed places to other notes', () => {
    const others = [1, 2, 3, 4].map(n => ({ id: 'o' + n, title: 'Other ' + n, html: '<p>health</p>', updatedAt: 1 }));
    const ids = search('health', [original, ...others], [copy('a'), copy('b'), copy('c')]).map(n => n.id);
    expect(ids.sort()).toEqual(['o1', 'o2', 'o3', 'o4', 'shared:a']);
  });

  it('opens whichever version has the words', () => {
    const edited = copy('a', 'Healthcare with penguin');
    expect(search('penguin', [original], [edited])[0].id).toBe('shared:a');
    expect(search('science', [original], [edited])).toMatchObject([{ id: 'mine', privateOriginal: true }]);
    expect(search('penguin', [original], [copy('a'), copy('b', 'penguin')])[0].id).toBe('shared:b');
  });

  it('does not let a near spelling hide the real word in the original', () => {
    expect(search('science', [original], [copy('a', 'Sciense')])).toMatchObject([{ id: 'mine', privateOriginal: true }]);
  });

  it('never claims words are private while the shared text is unread on this device', () => {
    const [card] = search('health', [original], [copy('a', '')]);
    expect(card.id).toBe('shared:a');
    expect(card.privateOriginal).toBeUndefined();
    expect(card.excerpt).toContain('Healthcare');
  });

  it('keeps a received note apart from a private note with the same title', () => {
    const own = { ...original, shareIds: undefined };
    const hits = search('health', [own], [copy('a', text, false)]);
    expect(hits.map(n => n.id).sort()).toEqual(['mine', 'shared:a']);
    expect(hits.some(n => n.privateOriginal || n.copies)).toBe(false);
  });

  it('shows the shared copy alone when the original was deleted', () => {
    expect(createOriginalFinder([], [original])(copy('a'))).toBe('mine');
    const notes = workspace([], [copy('a')], [original]);
    expect(createWorkspaceSearch(notes, [])('health', 5).notes.map(n => n.id)).toEqual(['shared:a']);
  });
});

describe('smart search with shared copies', () => {
  const match = (itemId: string) => ({ kind: 'note' as const, itemId, title: '', score: 0.8, snippet: 'x' });

  it('adds one related result per note and none for a note already listed', () => {
    const run = createWorkspaceSearch(workspace([original], [copy('a'), copy('b')]), []);
    const none = { notes: [], reminders: [] };
    expect(run.enrich(none, [match('mine'), match('shared:b')], 5).notes).toMatchObject([{ id: 'shared:b', related: true }]);
    expect(run.enrich(none, [match('mine')], 5).notes).toMatchObject([{ id: 'mine', privateOriginal: true }]);
    expect(run.enrich(run('health', 5), [match('mine'), match('shared:b')], 5).notes).toHaveLength(1);
    // Only one of these words is in the note, and the two answers are about different versions of it.
    expect(run('health zebra', 5).notes).toMatchObject([{ id: 'shared:a', partial: true }]);
    expect(run.enrich(run('health zebra', 5), [match('mine')], 5).notes).toMatchObject([{ id: 'mine', related: true }]);
  });

  it('reads identical text once, and still reads what only the original says', () => {
    const read = (shares: CachedSharedNote[]) => [...candidates(workspace([original], shares), [])].map(p => p.itemId);
    expect(read([copy('a'), copy('b')])).toEqual(['shared:a']);
    expect(read([copy('a', 'Edited')])).toEqual(['shared:a', 'mine']);
    const twins = [original, { ...original, id: 'twin' }].map(n => ({ ...n, shareIds: undefined }));
    expect([...candidates(twins, [])]).toHaveLength(2);
  });
});

describe('Notes page search', () => {
  const rows = (query: string, notes: NoteItem[], shares: CachedSharedNote[]) => {
    const { notes: shared, shareById } = sharedEntriesToSearchNotes(shares);
    const found = new Map(createNotesSearchIndex(shared).search(query).map(h => [h.id, h]));
    const sharedHits = new Map(shared.map(n => [shareById.get(n.id)!.id, { read: !!n.html, hit: found.get(n.id) }]));
    const hits = Object.fromEntries(createNotesSearchIndex(notes).search(query).map(h => [h.id, h]));
    return visibleRows(libraryRows(notes, shares.map(s => ({ ...s, peer: s.name }))),
      notes.filter(n => hits[n.id]), query, false, hits, sharedHits);
  };

  it("finds a friend's edit and points at that copy", () => {
    expect(rows('penguin', [original], [copy('a'), copy('b', 'penguin')])).toMatchObject([
      { note: { id: 'mine' }, found: { share: { id: 'b' } } }
    ]);
  });

  it('finds the text of a received note', () => {
    expect(rows('penguin', [], [copy('a', 'penguin', false)])).toMatchObject([{ found: { hit: { excerpt: 'penguin' } } }]);
  });

  it('points at the private original when only it matches', () => {
    const [row] = rows('science', [original], [copy('a', 'Edited')]);
    expect(row.found).toBeDefined();
    expect(row.found?.share).toBeUndefined();
  });
});
