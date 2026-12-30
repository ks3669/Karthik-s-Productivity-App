// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../storage/keys';
import { setActiveUserScopeId } from '../storage/scope';
import { loadWorkspaceSearchData, readInitialWorkspaceSearchDataSync } from './workspaceSearchData';

const own = [{ id: 'trip', title: 'Trip', html: '<p>Pack</p>', createdAt: 1, updatedAt: 1 }];
const titles = async () => (await loadWorkspaceSearchData()).notes.map(({ title }) => title);

beforeEach(() => {
  window.localStorage.clear();
  setActiveUserScopeId(null);
});
afterEach(() => {
  vi.restoreAllMocks();
  setActiveUserScopeId(null);
});

it('finds the examples for somebody new, but never holds up the first look for them', async () => {
  expect(readInitialWorkspaceSearchDataSync().notes).toEqual([]);
  expect(await titles()).toHaveLength(10);
});

it('has only what is really there once Notes was opened, or for an account', async () => {
  window.localStorage.setItem(STORAGE_KEYS.NOTES_SEED_VERSION, 'done');
  expect(await titles()).toEqual([]);
  window.localStorage.clear();
  window.localStorage.setItem(STORAGE_KEYS.NOTES, JSON.stringify(own));
  expect(await titles()).toEqual(['Trip']);
  setActiveUserScopeId('somebody');
  expect(await titles()).toEqual([]);
});

it('goes on without them when the storage is blocked', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('blocked'); });
  expect(await titles()).toEqual([]);
});
