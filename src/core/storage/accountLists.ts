import { changeAccountValue, getAccountValue, getUnsent, markUnsent, markUploaded, putAccountValue } from './accountStore';
import { BIN_OF, LIST_KEYS, type ListKey } from './keys';
import { addNewer, joinServer, mergeChange, newerBy, withoutHalves, writtenIn, type ListState } from './mergeChange';
import { heardLately, isMade, noteMade, serverLists, setServerLists, waitsForAnswer } from './serverCopy';
import { itemTimestamp, MARKER_MAX_COUNT, sameJson, toList, type SyncIdItem } from './syncMerge';
import { asTold, beforeChange, noteVersion, tellOtherTabs, type TabRow } from './workspaceTabs';

/**
 * Lists with a Recycle Bin of a signed-in account. Every tab has its own copy in memory, and the
 * tabs tell each other what they changed. Other devices are heard through the server. The rules
 * are those of `mergeChange`, as for guests. The bin always goes first, so that nobody sees an
 * item missing from both.
 */
const PARTS = ['bin', 'items'] as const;

const nameOf = (key: ListKey, part: keyof ListState) => (part === 'bin' ? BIN_OF[key] : key);
export const readLists = (uid: string, key: ListKey): ListState => ({
  items: toList(getAccountValue(uid, key)), bin: toList(getAccountValue(uid, BIN_OF[key]))
});

/** Puts a change into this tab's memory. Returns the lists as they are now, and the keys to upload. */
export function changeAccountList(uid: string, key: ListKey, before: ListState, after: ListState) {
  // The memory can be newer than the page, because another tab may have told it something.
  const saved = readLists(uid, key);
  const old = new Set([...saved.items ?? [], ...saved.bin ?? []]);
  const known = new Map([...old].map((item) => [item.id, item]));
  const merged = mergeChange(before, after, saved, { afterIsLater: true, isSure: true });
  const changed: SyncIdItem[] = [];
  const [bin, items] = PARTS.map((part) => (merged[part] === saved[part] ? saved[part] : merged[part]?.map((item) => {
    if (old.has(item)) return item;
    const dated = laterThan(item, known.get(item.id));
    changed.push(dated);
    return dated;
  })));
  const lists: ListState = { items, bin };
  const keys = PARTS.filter((part) => {
    const list = lists[part];
    if (!list || list === saved[part] || !changeAccountValue(uid, nameOf(key, part), list)) return false;
    tellOtherTabs(nameOf(key, part), { before: saved[part] ?? [], after: list });
    return true;
  }).map((part) => nameOf(key, part));
  if (keys.length) {
    noteMade(key, { items: changed });
    // The other tabs always hear both. An item that is not in the list any more may be in the bin.
    tellLists(key);
  }
  return { lists, keys };
}

/**
 * A change has to count as later than what it was made from, also when a clock is wrong, or when
 * somebody puts an older version back. Otherwise other devices take it for an old copy.
 */
function laterThan(item: SyncIdItem, old: SyncIdItem | undefined): SyncIdItem {
  if (!old || newerBy(item, old) >= 0) return item;
  return { ...item, [item.purged ? 'purgedAt' : 'updatedAt']: itemTimestamp(old) + 1 };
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
  // This tab may have missed something, for example what a tab with an older version of the app
  // downloaded. So first comes everything that one of the two tabs knew, and then what both changed.
  // The other tab does the same with the answer, so both end up with the same lists.
  const known = addNewer(told, before, 'other');
  const theirs = writtenIn(before, after);
  const crossed = new Set([...writtenIn(told, mine)].filter((id) => theirs.has(id)));
  const [here, there] = [mergeChange(told, mine, known, { crossed }), mergeChange(before, after, known, { crossed })];
  const lists = mergeChange(known, here, there, { crossed });
  return applyMergedList(uid, key, sent, { mine, after, known, lists });
}

function applyMergedList(
  uid: string, key: ListKey, sent: Map<string, TabRow>,
  { mine, after, known, lists }: { mine: ListState; after: ListState; known: ListState; lists: ListState }
): boolean {
  const isAnswer = ![...sent.values()].some(({ was }) => was);
  let changed = false;
  let better = false;
  for (const part of PARTS) {
    const name = nameOf(key, part);
    const list = lists[part];
    if (!list) continue;
    const isNew = !sameJson(list, mine[part]);
    if (isNew) {
      putAccountValue(uid, name, list);
      noteVersion(name, list);
    }
    // The other tab uploads its own list, if it changed something in it. Whatever this tab knows
    // better has to follow it. And an upload of this tab that is still on its way may arrive last,
    // without what is new here.
    const isBetter = !sameItems(list, after[part] ?? mine[part] ?? []);
    const isUploaded = isAnswer || sent.get(name)?.was;
    const mustUpload = isUploaded ? isBetter : !sameItems(list, known[part] ?? []);
    if (mustUpload || (isNew && getUnsent(uid)[name] !== undefined)) markUnsent(uid, name);
    changed ||= isNew;
    better ||= isBetter;
  }
  noteMade(key, after);
  noteMade(key, lists);
  // Only a change gets an answer. An answer gets none, so two tabs never go on forever.
  if (better && !isAnswer) tellLists(key);
  return changed;
}

/**
 * Takes over what the server has now. A part that is not in `news` is still the one this tab knows.
 * With `isDownload`, this tab sends whatever the server does not have yet. Otherwise another tab
 * told it, and every tab sends its own changes. Returns true if this tab's copy changed.
 */
export function joinServerLists(uid: string, key: ListKey, news: ListState, isDownload: boolean): boolean {
  const was = serverLists(key);
  const server: ListState = { items: news.items ?? was?.items, bin: news.bin ?? was?.bin };
  const mine = readLists(uid, key);
  const markers = server.bin?.filter(({ purged }) => purged).length ?? 0;
  const lists = was
    ? joinServer(was, mine, server, (item) => isMade(key, item), markers < MARKER_MAX_COUNT && heardLately(), !waitsForAnswer(key))
    // This tab was just opened. What is here was left behind by a page that was closed before it could send it.
    : addNewer(withoutHalves(server), mine, 'other', true);
  let changed = false;
  for (const part of PARTS) {
    const name = nameOf(key, part);
    // When the server has no bin yet, no bin means an empty one. What was in it here is in the list again.
    const list = lists[part] ?? (mine[part] && []);
    const isNew = list !== undefined && !sameJson(list, mine[part]);
    if (isNew) {
      putAccountValue(uid, name, list);
      noteVersion(name, list);
    }
    changed ||= isNew;
    const unsent = getUnsent(uid)[name];
    const isOnServer = sameJson(list, server[part]);
    if (isOnServer && unsent !== undefined) markUploaded(uid, { [name]: unsent });
    if (!isOnServer && (unsent === undefined ? isDownload : isNew)) markUnsent(uid, name);
  }
  setServerLists(key, server, readLists(uid, key));
  return changed;
}

/** For a tab that was just opened: work it cannot have from the server yet. */
export function tellUnsent(uid: string): void {
  const unsent = getUnsent(uid);
  LIST_KEYS.filter((key) => PARTS.some((part) => unsent[nameOf(key, part)] !== undefined)).forEach(tellLists);
}

/** Without saying that something was changed in them. */
export function tellLists(key: ListKey): void {
  PARTS.forEach((part) => tellOtherTabs(nameOf(key, part)));
}

/** The order does not matter here. If it differs, the next download settles it. */
export function sameItems(a: SyncIdItem[], b: SyncIdItem[]): boolean {
  const known = new Map(b.map((item) => [item.id, item]));
  return a.length === b.length && a.every((item) => sameJson(item, known.get(item.id)));
}
