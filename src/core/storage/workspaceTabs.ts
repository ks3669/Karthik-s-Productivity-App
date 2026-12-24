import { getAccountValue } from './accountStore';
import { getActiveUserScopeId, onAccountLeft } from './scope';
import type { SyncIdItem } from './syncMerge';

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

interface Message { uid?: string; from?: string; rows?: TabRow[]; ask?: boolean; saved?: string }

const CHANNEL = 'playground-workspace-v1';
const SEND_AFTER_MS = 50;
const sender = crypto.randomUUID();
const changed = new Map<string, Map<string, SyncIdItem | string> | undefined>();
let timer: number | null = null;
let channel: BroadcastChannel | null = null;

export function connectTabs({ onRows, onAsked, onSaved }: {
  onRows: (uid: string, from: string, rows: TabRow[]) => void;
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
    else if (Array.isArray(data.rows)) onRows(uid, String(data.from), data.rows);
  };
  onAccountLeft(() => changed.clear());
}

/** Says that a list in this browser's storage changed. The other tabs read it themselves. */
export function tellSaved(name: string): void {
  channel?.postMessage({ saved: name });
}

/** Asks the other tabs of this account for work that may not have reached the server yet. */
export function askOtherTabs(uid: string): void {
  channel?.postMessage({ uid, ask: true });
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

/** A list as the other tabs know it, without what was changed here since they last heard of it. */
export function asTold(base: string, list: SyncIdItem[]): SyncIdItem[] {
  return beforeChange(list, changed.get(base)?.values());
}

/** A list as it was before a change. */
export function beforeChange(list: SyncIdItem[], was?: Iterable<SyncIdItem | string>): SyncIdItem[] {
  if (!was) return list;
  const now = new Map(list.map((item) => [item.id, item]));
  return [...was].flatMap((old) => (typeof old === 'string' ? now.get(old) : old) ?? []);
}

/** Two rows about one list, as one. The first one knows how everything was before. */
export function joinRows(first: TabRow | undefined, second: TabRow): TabRow {
  if (!first?.was || !second.was) return { ...second, was: first?.was ?? second.was };
  const later = new Map(second.was.map((old) => [typeof old === 'string' ? old : old.id, old]));
  return { ...second, was: first.was.map((old) => (typeof old === 'string' ? later.get(old) ?? old : old)) };
}

/** Also called when the tab is hidden, so the next tab is up to date before anyone types in it. */
export function sendNow(): void {
  if (timer !== null) window.clearTimeout(timer);
  timer = null;
  const uid = getActiveUserScopeId();
  const rows = uid ? [...changed].map(([key, was]) => ({ key, value: getAccountValue(uid, key), was: was && [...was.values()] })) : [];
  changed.clear();
  const present = rows.filter(({ value }) => value !== undefined);
  if (uid && present.length) channel?.postMessage({ uid, from: sender, rows: present });
}
