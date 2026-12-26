import { hashEmbeddingText } from '../search/similarity';
import type { ListKey } from './keys';
import type { ListState } from './mergeChange';
import { onAccountLeft } from './scope';
import { itemTimestamp, MARKER_MAX_AGE_MS, sameJson, type SyncIdItem } from './syncMerge';

/**
 * What the server had when this browser last heard from it. With the version of each row, a save
 * never goes over something that nobody here has seen. With the lists, this tab can tell what was
 * changed here from what another device changed. All of it is in this tab's memory only, and the
 * tabs of one browser tell each other.
 */
const versions = new Map<string, string>();
const lists = new Map<ListKey, ListState>();
/** The versions of items that this browser made and that the server may have by now. */
const made = new Map<ListKey, Set<string>>();
let heardAt = 0;

export const versionOf = (key: string) => versions.get(key);
export const knownVersions = () => [...versions.values()];
export const serverLists = (key: ListKey) => lists.get(key);

/** Whether a version is newer than the known one. The server writes them so that they sort as text. */
export function isNewVersion(key: string, version: string | undefined): boolean {
  const known = versions.get(key);
  return !known || !version || version > known;
}

/** Without a version, the next download brings the row. */
export function takeVersion(key: string, version: string | undefined): void {
  if (version) versions.set(key, version);
  else versions.delete(key);
}

/** Another device saved this row, so the next download has to bring it. */
export function forgetVersion(key: string, version: string | undefined): void {
  if (versions.get(key) === version) versions.delete(key);
}

/** For the lists as this tab has them after hearing from the server: what is different in `mine` was made here. */
export function setServerLists(key: ListKey, server: ListState, mine: ListState): void {
  lists.set(key, server);
  made.delete(key);
  noteMade(key, mine);
}

/** Remembers what was made here. Another tab may send it before this one does. Returns the names of it. */
export function noteMade(key: ListKey, { items = [], bin = [] }: ListState): string[] {
  const server = lists.get(key);
  const there = new Map([...server?.items ?? [], ...server?.bin ?? []].map((item) => [item.id, item]));
  const names = [...items, ...bin].filter((item) => !sameJson(item, there.get(item.id))).map(nameOf);
  addMade(key, names);
  return names;
}

/** The same for what another tab of this browser is about to send. */
export function addMade(key: ListKey, names: string[]): void {
  const all = made.get(key) ?? new Set();
  made.set(key, all);
  for (const name of names) all.add(name);
}

export const isMade = (key: ListKey, item: SyncIdItem) => Boolean(made.get(key)?.has(nameOf(item)));

/** One name for one version of an item. The database sorts the fields in its own way. */
function nameOf(item: SyncIdItem): string {
  const text = JSON.stringify(item, (_, value: unknown) => value && typeof value === 'object' && !Array.isArray(value)
    ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1))) : value);
  return [item.id, itemTimestamp(item), hashEmbeddingText(text)].join();
}

export const markHeard = () => { heardAt = Date.now(); };
/** After a longer silence, the marker of something that was deleted for good may be gone. */
export const heardLately = () => Date.now() - heardAt < MARKER_MAX_AGE_MS;

/** The next download brings these rows whole. Without `keys`, all of them. */
export function forgetServerCopy(keys: Iterable<string> = [...versions.keys()]): void {
  for (const key of keys) versions.delete(key);
  lists.clear();
  made.clear();
}
onAccountLeft(() => forgetServerCopy());
