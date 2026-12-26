import { changeAccountValue, getAccountValue, getUnsent, markUnsent, putAccountValue } from './accountStore';
import { BIN_OF, LIST_KEYS, type ListKey } from './keys';
import { addNewer, mergeChange, type ListState } from './mergeChange';
import { onAccountLeft } from './scope';
import { sameJson, toList, type SyncIdItem } from './syncMerge';
import { asTold, beforeChange, tellOtherTabs, type TabRow } from './workspaceTabs';

/**
 * Lists with a Recycle Bin of a signed-in account. Every tab has its own copy in memory, and the
 * tabs tell each other what they changed. The rules are those of `mergeChange`, as for guests.
 * The bin always goes first, so that nobody sees an item missing from both.
 */
const PARTS = ['bin', 'items'] as const;

/** After this long, the tab that made a change has uploaded it. */
const UPLOADED_AFTER_MS = 30_000;
type Clocks = [wall: number, elapsed: number];
const changedHere = new Map<ListKey, Clocks>();
const changedElsewhere = new Map<ListKey, Clocks>();
// Somebody can set the first clock back, and the second one can stand still while the computer sleeps.
const clocks = (): Clocks => [Date.now(), performance.now()];
const isRecent = (then?: Clocks) => then !== undefined &&
  Date.now() - then[0] < UPLOADED_AFTER_MS && performance.now() - then[1] < UPLOADED_AFTER_MS;

/**
 * Lists of which the server has an older version than this tab, because another device saved its old
 * list over what a tab here just changed. An item that moved is still in its old place there.
 */
const olderOnServer = new Set<string>();
onAccountLeft(() => {
  changedHere.clear();
  changedElsewhere.clear();
  olderOnServer.clear();
});

const nameOf = (key: ListKey, part: keyof ListState) => (part === 'bin' ? BIN_OF[key] : key);
const readLists = (uid: string, key: ListKey): ListState => ({
  items: toList(getAccountValue(uid, key)), bin: toList(getAccountValue(uid, BIN_OF[key]))
});

/** Puts a change into this tab's memory. Returns the lists as they are now, and the keys to upload. */
export function changeAccountList(uid: string, key: ListKey, before: ListState, after: ListState) {
  // The memory can be newer than the page, because another tab may have told it something.
  const saved = readLists(uid, key);
  const lists = mergeChange(before, after, saved);
  const keys = PARTS.filter((part) => {
    const list = lists[part];
    if (!list || list === saved[part] || !changeAccountValue(uid, nameOf(key, part), list)) return false;
    tellOtherTabs(nameOf(key, part), { before: saved[part] ?? [], after: list });
    return true;
  }).map((part) => nameOf(key, part));
  if (keys.length) {
    changedHere.set(key, clocks());
    // The other tabs always hear both. An item that is not in the list any more may be in the bin.
    tellLists(key);
    uploadTogether(uid, key);
  }
  return { lists, keys };
}

/** Takes over what another tab said about one list and its bin. Returns true if this tab's copy changed. */
export function mergeTabList(uid: string, key: ListKey, sent: Map<string, TabRow>): boolean {
  const mine = readLists(uid, key);
  const before: ListState = {};
  const after: ListState = {};
  const told: ListState = {};
  for (const part of PARTS) {
    const row = sent.get(nameOf(key, part));
    after[part] = toList(row?.value);
    before[part] = after[part] && beforeChange(after[part], row?.was);
    told[part] = mine[part] && asTold(nameOf(key, part), mine[part], before[part]);
  }
  if (!after.items && !after.bin) return false;
  changedElsewhere.set(key, clocks());
  // This tab may have missed something, for example what a phone did, because only the tab in front
  // downloads. So first comes everything that one of the two tabs knew, and then what both changed.
  // The other tab does the same with the answer, so both end up with the same lists.
  const known = addNewer(told, before, 'other');
  const lists = mergeChange(known, mergeChange(told, mine, known), mergeChange(before, after, known));
  return applyMergedList(uid, key, sent, { mine, after, known, lists });
}

function applyMergedList(
  uid: string, key: ListKey, sent: Map<string, TabRow>,
  { mine, after, known, lists }: { mine: ListState; after: ListState; known: ListState; lists: ListState }
): boolean {
  const isAnswer = ![...sent.values()].some(({ was }) => was);
  let changed = false;
  let isUploading = false;
  const better: string[] = [];
  for (const part of PARTS) {
    const name = nameOf(key, part);
    const list = lists[part];
    if (!list) continue;
    const isNew = !sameJson(list, mine[part]);
    if (isNew) putAccountValue(uid, name, list);
    // The other tab uploads its own list, if it changed something in it. Whatever this tab knows
    // better has to follow it. And an upload of this tab that is still on its way may arrive last,
    // without what is new here.
    const isBetter = !sameItems(list, after[part] ?? mine[part] ?? []);
    const isUploaded = isAnswer || sent.get(name)?.was;
    const mustUpload = isUploaded ? isBetter : !sameItems(list, known[part] ?? []);
    if (mustUpload || (isNew && getUnsent(uid)[name] !== undefined)) markUnsent(uid, name);
    changed ||= isNew;
    if (isBetter) better.push(name);
    isUploading ||= mustUpload;
  }
  // For the same reason as in `uploadTogether`: the other tab may not know where an item went.
  if (isUploading) better.forEach((name) => markUnsent(uid, name));
  uploadTogether(uid, key, !isAnswer);
  // Only a change gets an answer. An answer gets none, so two tabs never go on forever.
  if (better.length && !isAnswer) tellLists(key);
  return changed;
}

/**
 * When a list or its bin goes to the server, the other one goes along if the server has an older
 * version of it. Otherwise an item that moved from one to the other could end up in neither.
 */
export function uploadTogether(uid: string, key: ListKey, isUploading = false): void {
  const names = PARTS.map((part) => nameOf(key, part));
  if (!isUploading && names.every((name) => getUnsent(uid)[name] === undefined)) return;
  for (const name of names) if (olderOnServer.delete(name)) markUnsent(uid, name);
}

/** For a tab that was just opened: work it cannot have from the server yet. */
export function tellRecentChanges(uid: string): void {
  const unsent = getUnsent(uid);
  LIST_KEYS.filter((key) => isRecent(changedHere.get(key)) || PARTS.some((part) => unsent[nameOf(key, part)] !== undefined))
    .forEach(tellLists);
}

/** Without saying that something was changed in them. */
export function tellLists(key: ListKey): void {
  PARTS.forEach((part) => tellOtherTabs(nameOf(key, part)));
}

/**
 * A download can be older than what another tab just said, because that tab is still uploading.
 * Adds what this tab knows better to the downloaded lists.
 */
export function keepRecentChanges(uid: string, rows: TabRow[]): TabRow[] {
  const values = new Map(rows.map((row) => [row.key, row.value]));
  for (const key of LIST_KEYS) {
    const loaded: ListState = { items: toList(values.get(key)), bin: toList(values.get(BIN_OF[key])) };
    for (const part of PARTS) if (loaded[part]) olderOnServer.delete(nameOf(key, part));
    if ((!loaded.items && !loaded.bin) || !isRecent(changedElsewhere.get(key))) continue;
    const lists = addNewer(loaded, readLists(uid, key), 'other');
    for (const part of PARTS) {
      const [name, list, old] = [nameOf(key, part), lists[part], loaded[part]];
      if (list) values.set(name, list);
      if (list && old && !sameItems(list, old)) olderOnServer.add(name);
    }
  }
  return [...values].map(([key, value]) => ({ key, value }));
}

/** The order does not matter here. If it differs, the next download settles it. */
function sameItems(a: SyncIdItem[], b: SyncIdItem[]): boolean {
  const known = new Map(b.map((item) => [item.id, item]));
  return a.length === b.length && a.every((item) => sameJson(item, known.get(item.id)));
}
