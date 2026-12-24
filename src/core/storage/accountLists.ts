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
const changedHere = new Map<ListKey, number[]>();
const changedElsewhere = new Map<ListKey, number[]>();
// Somebody can set the first clock back, and the second one can stand still while the computer sleeps.
const clocks = () => [Date.now(), performance.now()];
const isRecent = (then?: number[]) => then !== undefined && clocks().every((now, index) => now - then[index] < UPLOADED_AFTER_MS);
onAccountLeft(() => {
  changedHere.clear();
  changedElsewhere.clear();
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
  }
  return { lists, keys };
}

/** Takes over what another tab said about one list and its bin. Returns true if this tab's copy changed. */
export function mergeTabList(uid: string, key: ListKey, sent: Map<string, TabRow>): boolean {
  const mine = readLists(uid, key);
  const [before, after, told]: ListState[] = [{}, {}, {}];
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
  const isAnswer = ![...sent.values()].some(({ was }) => was);
  let changed = false;
  let knowsMore = false;
  for (const part of PARTS) {
    const name = nameOf(key, part);
    const list = lists[part];
    if (!list) continue;
    const isNew = !sameJson(list, mine[part]);
    if (isNew) putAccountValue(uid, name, list);
    // The other tab uploads its own list, if it changed something in it. Whatever this tab knows
    // better has to follow it. And an upload of this tab that is still on its way may arrive last,
    // without what is new here.
    const better = !sameItems(list, after[part] ?? mine[part] ?? []);
    const isUploaded = isAnswer || sent.get(name)?.was;
    const mustUpload = isUploaded ? better : !sameItems(list, known[part] ?? []);
    if (mustUpload || (isNew && getUnsent(uid)[name] !== undefined)) markUnsent(uid, name);
    changed ||= isNew;
    knowsMore ||= better;
  }
  // Only a change gets an answer. An answer gets none, so two tabs never go on forever.
  if (knowsMore && !isAnswer) tellLists(key);
  return changed;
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
    const [items, bin] = [toList(values.get(key)), toList(values.get(BIN_OF[key]))];
    if ((!items && !bin) || !isRecent(changedElsewhere.get(key))) continue;
    const lists = addNewer({ items, bin }, readLists(uid, key), 'other');
    for (const part of PARTS) if (lists[part]) values.set(nameOf(key, part), lists[part]);
  }
  return [...values].map(([key, value]) => ({ key, value }));
}

/** The order does not matter here. If it differs, the next download settles it. */
function sameItems(a: SyncIdItem[], b: SyncIdItem[]): boolean {
  const known = new Map(b.map((item) => [item.id, item]));
  return a.length === b.length && a.every((item) => sameJson(item, known.get(item.id)));
}
