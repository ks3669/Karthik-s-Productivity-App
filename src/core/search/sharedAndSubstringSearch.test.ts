// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteItem } from '../../domain/notes/types';
import type { Share } from '../contributions/api';
import {
  SHARED_NOTE_ID_PREFIX,
  readSharedNoteCache,
  reconcileSharedNoteCache,
  sharedEntriesToSearchNotes,
  upsertSharedNoteBodyCache
} from '../contributions/sharedSearchCache';
import { setActiveUserScopeId } from '../storage/scope';
import { createNotesSearchIndex, createWorkspaceSearch } from './searchEngine';

const sampleShare: Share = {
  id: 'sh_1',
  title: 'Trip Packing Checklist',
  owner: false,
  name: 'teammate',
  access: 'write',
  state: 'accepted',
  unread: false
};

describe('createNotesSearchIndex substring & safety parity', () => {
  it('finds 1-char, mid-word, and punctuation queries across title and body', () => {
    const notes: NoteItem[] = [
      { id: '1', title: 'Passport Info', html: '<p>Renew before Q3-launch</p>', updatedAt: 1 },
      { id: '2', title: 'Groceries', html: '<p>Buy almond milk</p>', updatedAt: 2 }
    ];
    const index = createNotesSearchIndex(notes);
    expect(index.search('port').map((h) => h.id)).toEqual(['1']);
    expect(index.search('q3-launch').map((h) => h.id)).toEqual(['1']);
    expect(index.search('z').length).toBe(0);
    expect(index.search('a').map((h) => h.id)).toContain('1');
  });

  it('deduplicates duplicate note IDs without throwing', () => {
    const notes: NoteItem[] = [
      { id: 'dup', title: 'First', html: '<p>Hello world</p>', updatedAt: 1 },
      { id: 'dup', title: 'Second', html: '<p>Hello again</p>', updatedAt: 2 }
    ];
    const index = createNotesSearchIndex(notes);
    expect(index.search('Hello')).toHaveLength(1);
  });
});

describe('sharedSearchCache isolation & lifecycle', () => {
  beforeEach(() => {
    localStorage.clear();
    setActiveUserScopeId('user-a');
  });

  afterEach(() => {
    localStorage.removeItem('playground:vault:user-a');
    setActiveUserScopeId(null);
    vi.restoreAllMocks();
  });

  it('stores accepted shared note body locally, searches title/peer/body, and prunes on revoke', async () => {
    await upsertSharedNoteBodyCache('user-a', sampleShare, 'Pack universal power adapter and visa copies');
    const cached = await readSharedNoteCache();
    expect(cached).toHaveLength(1);
    expect(cached[0]?.bodyText).toContain('universal power adapter');

    const { notes, shareById } = sharedEntriesToSearchNotes(cached);
    const search = createWorkspaceSearch(notes, []);
    expect(search('adapter', 5).notes[0]?.id).toBe(`${SHARED_NOTE_ID_PREFIX}sh_1`);
    expect(search('@teammate', 5).notes[0]?.id).toBe(`${SHARED_NOTE_ID_PREFIX}sh_1`);
    expect(shareById.get(`${SHARED_NOTE_ID_PREFIX}sh_1`)?.title).toBe('Trip Packing Checklist');

    // Reconcile with revoked state -> immediately removed from local cache.
    await reconcileSharedNoteCache('user-a', [{ ...sampleShare, state: 'revoked' }]);
    expect(await readSharedNoteCache()).toEqual([]);
  });

  it('preserves cached bodyText across metadata refreshes and blocks reads when vault is locked', async () => {
    await upsertSharedNoteBodyCache('user-a', sampleShare, 'Secret adapter details');
    await reconcileSharedNoteCache('user-a', [{ ...sampleShare, title: 'Renamed Checklist' }]);
    const refreshed = await readSharedNoteCache();
    expect(refreshed[0]?.title).toBe('Renamed Checklist');
    expect(refreshed[0]?.bodyText).toBe('Secret adapter details');

    // Switching account or locking vault immediately hides cached shared notes.
    setActiveUserScopeId('user-b');
    expect(await readSharedNoteCache()).toEqual([]);
    setActiveUserScopeId('user-a');
    localStorage.setItem('playground:vault:user-a', '1');
    expect(await readSharedNoteCache()).toEqual([]);
  });
});
