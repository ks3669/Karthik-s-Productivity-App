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

interface Message { uid?: string; from?: string; rows?: TabRow[]; server?: ServerRow[]; ask?: boolean; saved?: string }

const CHANNEL = 'playground-workspace-v1';
const SEND_AFTER_MS = 50;
/** After this long, the other tabs have surely heard what this one told them. */
const HEARD_AFTER_MS = 1000;
const sender = crypto.randomUUID();
const changed = new Map<string, Map<string, SyncIdItem | string> | undefined>();
/** How each list was before what this tab sent last, the oldest first. */
const justSent = new Map<string, { was: (SyncIdItem | string)[]; at: number }[]>();
let timer: number | null = null;
let channel: BroadcastChannel | null = null;

export function connectTabs({ onRows, onServer, onAsked, onSaved }: {
  onRows: (uid: string, from: string, rows: TabRow[]) => void;
  onServer: (uid: string, rows: ServerRow[]) => void;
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
    else if (Array.isArray(data.rows)) onRows(uid, String(data.from), data.rows);
  };
  onAccountLeft(() => {
    changed.clear();
    justSent.clear();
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
 * may not have heard of it. `known` is how that tab had the list. If one of the last versions of an
 * item is the same there, that is the one it has heard of.
 */
export function asTold(base: string, list: SyncIdItem[], known: SyncIdItem[] = []): SyncIdItem[] {
  // A bin that was empty before is a step as well.
  const notSent = changed.get(base);
  const steps = [...recentlySent(base).map(({ was }) => was), ...(notSent ? [[...notSent.values()]] : [])];
  if (!steps.length) return list;
  const there = new Map(known.map((item) => [item.id, item]));
  const heard = new Map<string, SyncIdItem>();
  const compare = (version: SyncIdItem[]) => {
    for (const item of version) if (!heard.has(item.id) && sameJson(item, there.get(item.id))) heard.set(item.id, item);
    return version;
  };
  const oldest = steps.reduceRight<SyncIdItem[]>((version, was) => compare(beforeChange(version, was)), compare(list));
  return oldest.map((item) => heard.get(item.id) ?? item);
}

// Not `Date.now()`, because somebody can set the clock. While the computer sleeps, no tab hears anything.
const recentlySent = (base: string) => (justSent.get(base) ?? []).filter(({ at }) => performance.now() - at < HEARD_AFTER_MS);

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
  for (const { key, was } of present) if (was) justSent.set(key, [...recentlySent(key), { was, at: performance.now() }]);
  if (uid && present.length) channel?.postMessage({ uid, from: sender, rows: present });
}
