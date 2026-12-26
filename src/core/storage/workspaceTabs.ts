import { each } from '../utils/each';
import { getAccountValue } from './accountStore';
import { getActiveUserScopeId, onAccountLeft } from './scope';
import { sameJson, type SyncIdItem } from './syncMerge';

/**
 * Keeps open tabs in step. Account data is no longer in shared browser storage, so a tab hands
 * its changes to the others of the same account directly. Nothing is written to disk. Guest
 * work is in shared storage, so there a tab only says which list it saved.
 */
export interface TabRow {
  key: string;
  value: unknown;
  /** For a list that the tab changed: how it was before. An item that is still the same is only an id. */
  was?: (SyncIdItem | string)[];
}

/** A row as the server has it, readable. */
export interface ServerRow { key: string; value: unknown; version?: string }

/**
 * Versions of items that a tab is about to send to the server, by the names that `serverCopy.ts`
 * gives them. With `isRefused`, the server did not take them.
 */
export interface MadeItems { key: string; names: string[]; isRefused?: boolean }

interface Message {
  uid?: string; from?: string; rows?: TabRow[]; server?: ServerRow[]; made?: MadeItems; ask?: boolean; saved?: string;
}

const CHANNEL = 'playground-workspace-v1';
const SEND_AFTER_MS = 50;
/** After this long, the other tabs have surely heard what this one told them. */
const HEARD_AFTER_MS = 1000;
const sender = crypto.randomUUID();
const changed = new Map<string, Map<string, SyncIdItem | string> | undefined>();
/** How each list was in the last second, the oldest first. `was` is there when this tab changed it: how it was before. */
const lately = new Map<string, { now: SyncIdItem[]; was?: (SyncIdItem | string)[]; at: number }[]>();
let timer: number | null = null;
let channel: BroadcastChannel | null = null;

export function connectTabs({ onRows, onServer, onMade, onAsked, onSaved }: {
  onRows: (uid: string, from: string, rows: TabRow[]) => void;
  onServer: (uid: string, rows: ServerRow[]) => void;
  onMade: (made: MadeItems) => void;
  onAsked: (uid: string) => void;
  onSaved: (name: string) => void;
}): void {
  if (channel || typeof BroadcastChannel === 'undefined') return;
  channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = ({ data }: MessageEvent<Message>) => {
    if (typeof data?.saved === 'string') return onSaved(data.saved);
    const uid = getActiveUserScopeId();
    if (!uid || data?.uid !== uid) return;
    if (data.ask) onAsked(uid);
    else if (Array.isArray(data.server)) onServer(uid, data.server);
    else if (data.made) onMade(data.made);
    else if (Array.isArray(data.rows)) onRows(uid, String(data.from), data.rows);
  };
  onAccountLeft(() => {
    changed.clear();
    lately.clear();
  });
}

/** Says that a list in this browser's storage changed. The other tabs read it themselves. */
export function tellSaved(name: string): void {
  channel?.postMessage({ saved: name });
}

/** Asks the other tabs of this account for work that may not have reached the server yet. */
export function askOtherTabs(uid: string): void {
  channel?.postMessage({ uid, ask: true });
}

/** Says what the server has now, after a download or an upload. Then the other tabs need not ask it. */
export function tellServerRows(uid: string, rows: ServerRow[]): void {
  if (rows.length) channel?.postMessage({ uid, server: rows });
}

/** Says what this tab sends to the server next. When it comes back from there, nobody takes it for the work of another device. */
export function tellMade(uid: string, made: MadeItems): void {
  if (made.names.length) channel?.postMessage({ uid, made });
}

/** Hands a value to the other tabs. For a list, `change` says what was changed in it. */
export function tellOtherTabs(base: string, change?: { before: SyncIdItem[]; after: SyncIdItem[] }): void {
  if (!channel) return;
  // Several changes can go out together. The list before the first one counts.
  const was = changed.get(base) ?? (change && new Map<string, SyncIdItem | string>(change.before.map(({ id }) => [id, id])));
  changed.set(base, was);
  // An item that did not change is the same object in both lists.
  const same = new Set(change?.after);
  for (const item of change?.before ?? []) if (!same.has(item) && was?.get(item.id) === item.id) was.set(item.id, item);
  timer ??= window.setTimeout(sendNow, SEND_AFTER_MS);
}

/**
 * A list without what was changed here a moment ago, because another tab that says something now
 * may not have heard of it. `known` is how that tab had the list. If an item there is the same as in
 * one of the last versions here, that tab has heard of everything up to this version.
 */
export function asTold(base: string, list: SyncIdItem[], known: SyncIdItem[] = []): SyncIdItem[] {
  const notSent = changed.get(base);
  const versions = [...versionsOf(base), ...(notSent ? [{ was: [...notSent.values()], now: list }] : [])];
  // A bin that was empty before is a change as well.
  if (!versions.some(({ was }) => was)) return list;
  const ids = new Set(versions.flatMap(({ was = [] }) => was.flatMap((old) => (typeof old === 'object' ? old.id : []))));
  const [current, there] = each([list, known], byId);
  const told = new Map<string, SyncIdItem>();
  // How the list was before the next change of this tab. From the newest version to the oldest one.
  let next = list;
  const compare = (version: SyncIdItem[]) => {
    const [items, nextItems] = each([version, next], byId);
    for (const id of ids) {
      const item = items.get(id);
      if (item && !told.has(id) && sameWords(item, there.get(id))) told.set(id, nextItems.get(id) ?? item);
    }
  };
  for (const { was, now } of versions.reverse()) {
    compare(now);
    if (was) compare(next = beforeChange(now, was));
  }
  return next.map((item) => (ids.has(item.id) ? told : current).get(item.id) ?? item);
}

/** Every version counts, not only what this tab changed itself: another tab goes on from any of them. */
export function noteVersion(base: string, now: SyncIdItem[], was?: (SyncIdItem | string)[]): void {
  lately.set(base, [...versionsOf(base), { now, was, at: performance.now() }]);
}

const byId = (list: SyncIdItem[]) => new Map(list.map((item) => [item.id, item]));

/** The same but for the time, which a tab may have made later. */
const sameWords = (a: SyncIdItem, b: SyncIdItem | undefined) => sameJson({ ...a, updatedAt: 0 }, b && { ...b, updatedAt: 0 });

// Not `Date.now()`, because somebody can set the clock. While the computer sleeps, no tab hears anything.
const versionsOf = (base: string) => (lately.get(base) ?? []).filter(({ at }) => performance.now() - at < HEARD_AFTER_MS);

/** A list as it was before a change. */
export function beforeChange(list: SyncIdItem[], was?: Iterable<SyncIdItem | string>): SyncIdItem[] {
  if (!was) return list;
  const now = new Map(list.map((item) => [item.id, item]));
  return [...was].flatMap((old) => (typeof old === 'object' ? old : now.get(old)) ?? []);
}

/** Two rows about one list, as one. The first one knows how everything was before. */
export function joinRows(first: TabRow | undefined, second: TabRow): TabRow {
  if (!first?.was || !second.was) return { ...second, was: first?.was ?? second.was };
  const later = new Map(second.was.map((old) => [typeof old === 'object' ? old.id : old, old]));
  return { ...second, was: first.was.map((old) => (typeof old === 'object' ? old : later.get(old) ?? old)) };
}

/** Also called when the tab is hidden, so the next tab is up to date before anyone types in it. */
export function sendNow(): void {
  if (timer !== null) clearTimeout(timer);
  timer = null;
  const uid = getActiveUserScopeId();
  const rows = uid ? [...changed].map(([key, was]) => ({ key, value: getAccountValue(uid, key), was: was && [...was.values()] })) : [];
  changed.clear();
  const present = rows.filter(({ value }) => value !== undefined);
  for (const { key, was, value } of present) if (was) noteVersion(key, value as SyncIdItem[], was);
  if (uid && present.length) channel?.postMessage({ uid, from: sender, rows: present });
}
