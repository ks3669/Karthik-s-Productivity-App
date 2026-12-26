import { hashEmbeddingText } from '../search/similarity';
import type { ListKey } from './keys';
import type { ListState } from './mergeChange';
import { onAccountLeft } from './scope';
import { itemTimestamp, MARKER_MAX_AGE_MS, sameJson, type SyncIdItem } from './syncMerge';
import type { MadeItems } from './workspaceTabs';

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
/** Lists that this browser has sent. Until an answer comes, another device may have gone on with them already. */
const sent = new Set<ListKey>();
let heardAt = 0;
/** The version of each row that the server did not take a save for, and how often. */
const refusals = new Map<string, { version?: string; count: number }>();
let comparesVersions = true;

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

/**
 * The server did not take a save over this version. So another device saved this row, and the next
 * download has to bring it. When that is the very same version again and again, nobody was quicker:
 * then this server cannot compare versions. A save without a version says nothing about that, and two
 * saves of this tab can take turns.
 */
export function forgetVersion(key: string, version: string | undefined): void {
  if (versions.get(key) === version) versions.delete(key);
  const last = refusals.get(key);
  if (last && !version) return;
  const count = last && last.version === version ? last.count + 1 : 1;
  refusals.set(key, { version, count });
  if (count < 3 || !comparesVersions) return;
  // Until this page is loaded again.
  comparesVersions = false;
  console.warn('[Playground Sync] The server does not compare versions. Each save looks at what is there first.');
}

/** False means that a save goes over whatever is there. Then this device has to download first, every time. */
export const canCompareVersions = () => comparesVersions;

/** Whether there is a row that the server did not take a save for, and that no download has brought since. */
export const hasForgotten = () => [...refusals.keys()].some((key) => !versions.has(key));

/** For the lists as this tab has them after hearing from the server: what is different in `mine` was made here. */
export function setServerLists(key: ListKey, server: ListState, mine: ListState): void {
  lists.set(key, server);
  made.delete(key);
  sent.delete(key);
  noteMade(key, mine);
}

/** Remembers what was made here. Another tab may send it before this one does. Returns the names of it. */
export function noteMade(key: ListKey, { items = [], bin = [] }: ListState): string[] {
  const server = lists.get(key);
  const there = new Map([...server?.items ?? [], ...server?.bin ?? []].map((item) => [item.id, item]));
  const names = [...items, ...bin].filter((item) => !sameJson(item, there.get(item.id))).map(nameOf);
  const all = made.get(key) ?? new Set();
  made.set(key, all);
  for (const name of names) all.add(name);
  return names;
}

/** What another tab of this browser said about its save. */
export function hearMade({ key, names, isRefused }: MadeItems): void {
  const list = key as ListKey;
  if (isRefused) return markRefused(list);
  made.set(list, new Set([...made.get(list) ?? [], ...names]));
  markSent(list);
}

export const markSent = (key: ListKey) => void sent.add(key);
/** The server did not take it. */
export const markRefused = (key: ListKey) => void sent.delete(key);
/** Whether the server may have more from here than what `serverLists` says. */
export const waitsForAnswer = (key: ListKey) => sent.has(key);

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
  sent.clear();
  refusals.clear();
}
onAccountLeft(() => forgetServerCopy());
