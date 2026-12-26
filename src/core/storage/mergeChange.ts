import { each } from '../utils/each';
import { hashEmbeddingText } from '../search/similarity';
import { hasAllOf, hasWordsOf, joinText, joinUnknown, withoutTicks } from './joinText';
import { itemTimestamp, sameJson, type SyncIdItem } from './syncMerge';

/** A list whose items have an id, with its Recycle Bin. A part that is left out did not change. */
export interface ListState {
  items?: SyncIdItem[];
  bin?: SyncIdItem[];
}

const PARTS = ['items', 'bin'] as const;
type Part = (typeof PARTS)[number];
/** Every item is in one place, in the list or in the bin. */
type Place = { item: SyncIdItem; part: Part };
type Places = Map<string, Place>;
type Fields = Record<string, unknown>;

/** When two changes are not put together in the usual way. */
interface Rules {
  /** For something that has no time of its own, or that somebody is doing right now. */
  afterIsLater?: boolean;
  /**
   * Notes in which somebody wrote in two tabs at the same moment, so that their messages crossed.
   * Then no tab knows for sure what both texts were made from, and half-typed words would pile up in
   * a joined one.
   */
  crossed?: Set<string>;
  /** How this tab had everything in order, if that is not how it was before the change. */
  shownOrder?: Places;
  /** Something new can be known to others already, because only the answer of the server got lost. */
  joinsNew?: boolean;
  /** It is sure what both were made from. Else a change can arrive twice, for example from another tab, and counts once. */
  isSure?: boolean;
}

/** Only items in the Recycle Bin have these. */
const BIN_FIELDS = ['deletedAt', 'purged', 'purgedAt'];

/**
 * Puts a change made in one tab on top of what is saved now.
 *
 * Every open tab shows its own copy of a list, and another tab may have saved something since.
 * So a tab never saves its whole copy. It says what it had before the change and what it has
 * now, and only the difference goes into the saved list. When two tabs change something without
 * having seen each other:
 *
 * - Different items: both changes stay.
 * - Different things about one item (a tick here, a new title there): both stay.
 * - The same thing about one item: the later change counts.
 * - The text of one note: the note has the words of both (`joinText`). If the two do not fit
 *   together, the later text stays in the note, and the other one becomes a note of its own right
 *   behind it.
 * - One tab deletes an item and the other changes it: the later change says whether it is in the
 *   list or in the bin, and it has both changes. It is never in both.
 *
 * The times of the changes decide, not the order in which they arrive. So two tabs that tell
 * each other what they changed end up with the same lists. Only where both wrote at the very same
 * place of a text, the words of this change come first. So whoever is typing goes on right behind
 * their own words.
 */
export function mergeChange(before: ListState, after: ListState, saved: ListState, rules: Rules = {}): ListState {
  if (before.items === after.items && before.bin === after.bin) return saved;
  // Nothing saved yet means that this tab shows the examples everybody starts with.
  const start = { items: saved.items ?? before.items, bin: saved.bin ?? before.bin };
  const was = placesOf({ items: before.items ?? after.items, bin: before.bin ?? after.bin });
  const now = placesOf({ items: after.items ?? before.items, bin: after.bin ?? before.bin });
  return joinPlaces(was, now, saved, start, rules);
}

/** `was` is what this tab had before its change, `now` is what it has. */
function joinPlaces(was: Places, now: Places, saved: ListState, start: ListState, rules: Rules): ListState {
  const { shownOrder = was } = rules;
  const there = placesOf(start);
  const result = new Map(there);
  const order = { items: idsIn(now, 'items'), bin: idsIn(now, 'bin') };

  for (const id of new Set([...was.keys(), ...now.keys()])) {
    const old = was.get(id);
    const mine = now.get(id);
    const theirs = there.get(id);
    if (old?.part === mine?.part && sameJson(old?.item, mine?.item)) continue;
    if (!mine) {
      if (canRemove(old, theirs)) result.delete(id);
    } else if (!theirs) {
      result.set(id, mine);
    } else {
      mergeBoth(old, mine, theirs, there, rules, result, order);
    }
  }

  return arrange(saved, start, result, (part) => {
    const ids = idsIn(there, part);
    return changedOrder(idsIn(shownOrder, part), order[part]) ? weave(order[part], ids) : weave(ids, order[part]);
  });
}

/** Undoing something may bring back an older version if nobody else changed it. */
function unchanged(old: Place | undefined, theirs: Place | undefined): boolean {
  return !!old && old.part === theirs?.part && sameContent(old.item, theirs.item);
}

/** Removed here. It stays if another tab changed it meanwhile. */
function canRemove(old: Place | undefined, theirs: Place | undefined): boolean {
  return unchanged(old, theirs) || (old?.part === theirs?.part && !isNewer(theirs?.item, old?.item));
}

function mergeBoth(
  old: Place | undefined, mine: Place, theirs: Place, there: Places,
  { afterIsLater, crossed, joinsNew, isSure }: Rules, result: Places, order: Record<Part, string[]>
): void {
  const id = mine.item.id;
  const mineIsLater = unchanged(old, theirs) || afterIsLater || isLater(mine.item, theirs.item);
  const later = mineIsLater ? mine : theirs;
  // Added here and somewhere else too, like a sample note: the newest one counts.
  if (!old && !joinsNew) {
    result.set(id, later);
    return;
  }
  // What is saved can be older than what this tab had. Then this tab just knows more.
  const from = old && ((theirs.item.updatedAt ?? 0) < (old.item.updatedAt ?? 0) ? theirs.item : old.item);
  const text = from ? joinTexts(from, mine.item, theirs.item, () => !crossed?.has(id) && !isApart(id, from, there), isSure)
    : joinHalves(mine.item, theirs.item);
  const base = from ?? { id };
  result.set(id, { part: later.part, item: mergeItem(base, mine.item, theirs.item, mineIsLater, text) });
  const extra = text === null && keepOtherText(base, mine.item, theirs.item, mineIsLater, result, later.part);
  const ids = order[later.part];
  if (!extra || ids.includes(extra)) return;
  if (!ids.includes(id)) ids.push(id);
  ids.splice(ids.indexOf(id) + 1, 0, extra);
}

/**
 * Puts what the server has now together with what was changed here. `was` is what the server had
 * when this browser last heard from it, so everything that is different in `mine` was changed here.
 * `isMine` knows the versions of items that this browser made itself. `knowsAllDeleted` is false when
 * the marker of something that was deleted for good may be gone already. `isSure` is false when the
 * answer to a save got lost: then the server may have more from here than what `was` says.
 */
export function joinServer(
  was: ListState, mine: ListState, server: ListState, isMine: (item: SyncIdItem) => boolean, knowsAllDeleted: boolean, isSure: boolean
): ListState {
  const known = placesOf(inOnePlace(was));
  const now = withKnownWords(inOnePlace(server, was, mine), known);
  const [there, here] = each([now, mine], placesOf);
  const before = new Map(known);
  for (const [id, place] of there) {
    const old = known.get(id);
    // Nobody else changed this one: the server has it from here, and this browser went on from there.
    // Or it is older than what the server had before. Then a device with an older version of the app
    // has saved its whole old list over it, and what is newer here has to go there again.
    if (isMine(place.item) || (old && newerBy(place.item, old.item) < 0)) before.set(id, place);
  }
  for (const [id, { part }] of known) {
    // The app never takes something out of the list without putting it, or its marker, into the bin.
    // When it is in neither, an older version of the app has saved its whole old list over something
    // new. What was in the bin stays away, because somebody wanted it gone.
    if (knowsAllDeleted && part === 'items' && !there.has(id) && here.has(id)) before.delete(id);
  }
  return joinPlaces(before, here, now, now, { shownOrder: known, joinsNew: true, isSure });
}

/**
 * Something that moves between the list and the bin is on the server in both for a moment, so that
 * it is never in neither. The device that moves it is not done yet, and another one can write in the
 * half that is about to go. An older version of the app can leave two versions behind as well. The
 * later place counts, and it has the words of both. `was` is what the server had before.
 *
 * The device that moves it knows what both halves were made from. For all others, a word that is only
 * in one half was not taken out by the other: the list and the bin are saved one by one, so whoever
 * moved it may not have seen the newest half.
 */
function inOnePlace(server: ListState, was: ListState = {}, mine: ListState = {}): ListState {
  const [listed, listedBefore, binnedBefore] = each([server.items, was.items, was.bin], (list) => new Map(list?.map((item) => [item.id, item])));
  if (!server.bin?.some(({ id }) => listed.has(id))) return server;
  const left = new Set<SyncIdItem>();
  const joined = new Map<SyncIdItem, SyncIdItem>();
  for (const item of server.bin) {
    const other = listed.get(item.id);
    if (!other) continue;
    const [earlier, later] = newerBy(item, other) < 0 ? [item, other] : [other, item];
    const [before, moved] = [listedBefore, binnedBefore].flatMap((list) => list.get(item.id) ?? []).sort(newerBy);
    const isMovedHere = before && moved && [...mine.items ?? [], ...mine.bin ?? []].some((one) => one.id === item.id && sameJson(one, moved));
    const text = isMovedHere ? joinTexts(before, later, earlier, () => true) : joinHalves(later, earlier, before);
    // Two texts that do not fit together stay two notes. Something that was deleted for good has no text.
    if (text === null && !item.purged && !other.purged && hasOwnWords(earlier, later, before)) {
      joined.set(item, withOwnId(item));
      continue;
    }
    left.add(earlier);
    joined.set(later, isMovedHere ? mergeItem(before, later, earlier, true, text) : withNewerWords(later, earlier, text));
  }
  const [items, bin] = each([server.items, server.bin], (list) => list?.flatMap((item) => (left.has(item) ? [] : joined.get(item) ?? item)));
  return { items, bin };
}

/** Somebody deleted an item with an older version of the app, and did not know its newest words. */
function withKnownWords(server: ListState, known: Places): ListState {
  let changed = false;
  const bin = server.bin?.map((item) => {
    const old = known.get(item.id)?.item;
    const next = old && newerBy(item, old) >= 0 ? withNewerWords(item, old) : item;
    changed ||= next !== item;
    return next;
  });
  return changed ? { ...server, bin } : server;
}

/**
 * For a tab that was just opened, and that knows nothing else about these lists. Two versions of
 * one item, which an older version of the app has left behind, stay as they are, and `separate`
 * keeps both. Only the half of something that is on its way to the other place goes.
 */
export function withoutHalves(server: ListState): ListState {
  const binned = new Map(server.bin?.map((item) => [item.id, item]));
  const left = new Set<SyncIdItem>();
  for (const item of server.items ?? []) {
    const other = binned.get(item.id);
    if (!other || item.purged || other.purged) continue;
    const inBin = newerBy(other, item) > 0;
    const sameWords = sameJson({ ...item, updatedAt: 0, deletedAt: 0 }, { ...other, updatedAt: 0, deletedAt: 0 });
    const isOlder = inBin && (other.updatedAt ?? 0) > (item.updatedAt ?? 0) && !hasOwnWords(item, other);
    if (sameWords || isOlder) left.add(inBin ? item : other);
  }
  if (!left.size) return server;
  return { items: server.items?.filter((item) => !left.has(item)), bin: server.bin?.filter((item) => !left.has(item)) };
}

/**
 * Adds what another copy of the lists has, when nobody knows what was changed there: its tab was
 * closed before it could save, or this tab missed something. The newest version of every item
 * stays, in the list or the bin it was last in. A pin and the order have no time of their own.
 * `equal` says which copy counts for those.
 *
 * With `keepsBoth`, the older text of a note becomes a note of its own when it has words that the
 * newer one does not have. Maybe somebody took them out, and then it is one note too many. But maybe
 * whoever wrote the newer one never saw them.
 */
export function addNewer(saved: ListState, other: ListState, equal: 'saved' | 'other', keepsBoth = false): ListState {
  const [there, here] = [placesOf(saved), placesOf(other)];
  const result = new Map(there);
  const extras = new Map<string, string>();
  for (const [id, theirs] of here) {
    const ours = there.get(id);
    if (!ours) result.set(id, theirs);
    if (!ours || (ours.part === theirs.part && sameJson(ours.item, theirs.item))) continue;
    const newer = newerBy(theirs.item, ours.item);
    const [later, earlier] = newer > 0 || (newer === 0 && equal === 'other') ? [theirs, ours] : [ours, theirs];
    result.set(id, { part: later.part, item: withNewerWords(later.item, earlier.item) });
  }
  // Only now, because an extra note from the last time can be among them.
  for (const id of keepsBoth ? here.keys() : []) {
    const { item, part } = result.get(id)!;
    const other = [there, here].map((places) => places.get(id)?.item).find((one) => one && hasMissingWords(one, item));
    const extra = other && keepOtherText({ id }, item, other, true, result, part);
    if (extra) extras.set(id, extra);
  }
  return arrange(saved, saved, result, (part) => {
    const [ids, others] = [idsIn(there, part), idsIn(here, part)];
    const order = equal === 'other' && changedOrder(ids, others) ? weave(others, ids) : weave(ids, others);
    return order.flatMap((id) => [id, ...(extras.has(id) ? [extras.get(id)!] : [])]);
  });
}

/** Somebody deleted an item, and did not know that it was changed before. It takes that along into the bin. `text` is what both wrote. */
function withNewerWords(later: SyncIdItem, earlier: SyncIdItem, text: string | null = null): SyncIdItem {
  const isNews = text !== null && text !== textOf(later);
  if (later.purged || (!isNews && (later.updatedAt ?? 0) >= (earlier.updatedAt ?? 0))) return later;
  const newest = (later.updatedAt ?? 0) >= (earlier.updatedAt ?? 0) ? later : earlier;
  return { ...newest, ...(isNews && { html: text }), deletedAt: later.deletedAt, updatedAt: itemTimestamp(later) + 1 };
}

/**
 * Gives every item an id of its own. An older version of the app, two devices or an import can
 * leave one item in the list and in the bin at once. Those are two versions of it, often with
 * different words, and a change to one of them must never touch the other. The one in the list
 * keeps the id. An item that was deleted for good is only a marker, and no older version stays.
 */
export function separate<Lists extends ListState>(lists: Lists): Lists {
  const all = [...lists.items ?? [], ...lists.bin ?? []];
  const keepers = new Map<string, SyncIdItem>();
  for (const item of all) {
    const first = keepers.get(item.id);
    const isRival = first && (item.purged || first.purged || Boolean(item.deletedAt) === Boolean(first.deletedAt));
    if (!first || (isRival && isNewer(item, first))) keepers.set(item.id, item);
  }
  if (keepers.size === all.length) return lists;
  const own = (item: SyncIdItem) => {
    const keeper = keepers.get(item.id)!;
    if (item === keeper) return item;
    if (item.purged || keeper.purged || sameContent(item, keeper)) return [];
    return withOwnId(item);
  };
  // Again, in case one of the new ids is taken as well.
  return separate({ ...lists, ...(lists.items && { items: lists.items.flatMap(own) }), ...(lists.bin && { bin: lists.bin.flatMap(own) }) });
}

/** Every device gives it the same id. Links to people belong to the one that keeps the old id. */
function withOwnId(item: SyncIdItem): SyncIdItem {
  const { shareIds: _s, ...rest } = item as Note;
  return { ...rest, id: `${item.id}-${itemTimestamp(item)}` };
}

/** True when a page that shows `shown` has nothing to catch up with. Cheap, because typing asks it for every key. */
export function sameVersions(shown: ListState, saved: ListState): boolean {
  return PARTS.every((part) => {
    const [left, right] = [shown[part], saved[part] ?? []];
    return !left || (left.length === right.length &&
      left.every((item, i) => {
        const other = right[i];
        return other && item.id === other.id && item.updatedAt === other.updatedAt;
      }));
  });
}

function placesOf(lists: ListState): Places {
  const { items = [], bin = [] } = lists;
  const places: Places = new Map();
  for (const item of items) places.set(item.id, { item, part: 'items' });
  for (const item of bin) places.set(item.id, { item, part: 'bin' });
  return places.size === items.length + bin.length ? places : placesOf(separate(lists));
}

const idsIn = (places: Places, part: Part) => [...places].flatMap(([id, place]) => (place.part === part ? id : []));

/** The two lists after a change. One without anything new is the very same as in `saved`. */
function arrange(saved: ListState, start: ListState, places: Places, idsOf: (part: Part) => string[]): ListState {
  const [items, bin] = PARTS.map((part) => {
    const next = idsOf(part).flatMap((id) => (places.get(id)?.part === part ? places.get(id)!.item : []));
    const old = start[part] ?? [];
    return next.length === old.length && next.every((item, i) => item === old[i]) ? saved[part] : next;
  });
  return { items, bin };
}

/** The same but for the time. A saved item can have a newer time than the page that made it knows. */
function sameContent(a: SyncIdItem, b: SyncIdItem): boolean {
  return sameJson({ ...a, updatedAt: 0 }, { ...b, updatedAt: 0 });
}

/**
 * Above zero when `a` is the newer version. With equal times, the one in the bin is newer: deleting
 * an item leaves the time of its words alone, and a wrong clock can have put that in the future.
 * A marker of something deleted for good has no words, so it is the older one. Every tab has to say
 * the same here, or one saves the list without the item and another one the bin without it.
 */
export function newerBy(a: SyncIdItem | undefined, b: SyncIdItem | undefined): number {
  const time = (item?: SyncIdItem) => item ? itemTimestamp(item) : 0;
  const place = (item?: SyncIdItem) => !item || item.purged ? 0 : item.deletedAt ? 2 : 1;
  return time(a) - time(b) || place(a) - place(b);
}

const isNewer = (a: SyncIdItem | undefined, b: SyncIdItem | undefined) => newerBy(a, b) > 0;

/** A pin has no time of its own. Then any rule will do, as long as every tab picks the same one. */
function isLater(a: SyncIdItem, b: SyncIdItem): boolean {
  const newer = newerBy(a, b);
  return newer > 0 || (newer === 0 && JSON.stringify(a) > JSON.stringify(b));
}

/** True when this tab moved items that it had before and still has. */
function changedOrder(was: string[], now: string[]): boolean {
  const [before, after] = [new Set(was), new Set(now)];
  const left = was.filter((id) => after.has(id));
  const right = now.filter((id) => before.has(id));
  return left.some((id, i) => id !== right[i]);
}

/** Adds what only `others` has to `ids`, each one behind the one it follows there. */
function weave(ids: string[], others: string[]): string[] {
  const woven = [...ids];
  const known = new Set(ids);
  let previous: string | undefined;
  for (const id of others) {
    if (!known.has(id)) {
      woven.splice(previous === undefined ? 0 : woven.indexOf(previous) + 1, 0, id);
      known.add(id);
    }
    previous = id;
  }
  return woven;
}

/** Field by field: what the later change did, on top of the earlier one. */
function mergeItem(
  was: SyncIdItem, mine: SyncIdItem, theirs: SyncIdItem, mineIsLater: boolean, text: string | null
): SyncIdItem {
  const [earlier, later] = mineIsLater ? [theirs, mine] : [mine, theirs];
  // An item that was deleted for good has no content, and must not get any back.
  const merged = earlier.purged || later.purged ? later
    : { ...mergeFields(was, earlier, later), ...(text !== null && { html: text }) };
  // Only a pin leaves the time alone, because it is not an edit.
  const isEdit = [mine, theirs].some(({ updatedAt }) => updatedAt !== was.updatedAt);
  if (sameJson(merged, theirs) && (!isEdit || isNewest(theirs, mine))) return theirs;
  if (!isEdit || (sameJson(merged, mine) && isNewest(mine, theirs))) return merged;
  return { ...merged, updatedAt: Math.max(itemTimestamp(mine), itemTimestamp(theirs)) + 1 };
}

/** What is saved has to be newer than every version it was made from, or it counts as old later. */
function isNewest(item: SyncIdItem, other: SyncIdItem): boolean {
  if (sameJson(item, other)) return true;
  return isNewer(item, other) && (item.purged || (item.updatedAt ?? 0) >= (other.updatedAt ?? 0));
}

function mergeFields(was: SyncIdItem, earlier: SyncIdItem, later: SyncIdItem): SyncIdItem {
  const old: Fields = { ...was };
  const top: Fields = { ...later };
  const merged: Fields & SyncIdItem = { ...earlier };
  for (const field of new Set([...Object.keys(old), ...Object.keys(top), ...BIN_FIELDS])) {
    if (!BIN_FIELDS.includes(field) && sameJson(old[field], top[field])) continue;
    if (top[field] === undefined) delete merged[field];
    else if (isList(top[field]) && isList(merged[field])) {
      // A step has no time. It was changed when its reminder was.
      const steps = isList(old[field]) ? old[field] : [];
      merged[field] = mergeChange({ items: steps }, { items: top[field] }, { items: merged[field] }, { afterIsLater: true }).items;
    } else merged[field] = top[field];
  }
  return merged;
}

/** The steps inside a reminder are a list of their own. */
function isList(value: unknown): value is SyncIdItem[] {
  return Array.isArray(value) && value.every((item) => typeof item?.id === 'string');
}

type Note = SyncIdItem & { title?: string; html?: string; shareIds?: string[] };
export const textOf = (item: SyncIdItem) => (item as Note).html;
const OTHER_VERSION = ' (other version)';

/**
 * The text of a note, with what both wrote. Null when it is not a note, or when the two do not fit
 * together.
 */
function joinTexts(was: Note, mine: Note, theirs: Note, mayMakeNew: () => boolean, isSure?: boolean): string | null {
  const [old = '', here, there] = each([was, mine, theirs], textOf);
  if (here === undefined || there === undefined) return null;
  const text = joinText(old, here, there, isSure);
  return text === here || text === there || mayMakeNew() ? text : null;
}

/** The same when nobody knows for sure what the two were made from. */
function joinHalves(one: Note, other: Note, was?: Note): string | null {
  const [first, second] = each([one, other], textOf);
  return first === undefined || second === undefined ? null : joinUnknown(first, second, was && textOf(was));
}

const versionsOf = (id: string, places: Places): Note[] =>
  [...places.values()].map(({ item }) => item).filter((item) => item.id === id || String(item.id).startsWith(`${id}-`));

/** The notes that have other words after a change. */
export function writtenIn(before: ListState, after: ListState): Set<string> {
  const was = placesOf(before);
  return new Set([...placesOf(after)].flatMap(([id, { item }]) => {
    const [old, text] = each([was.get(id)?.item, item], (note) => note && textOf(note));
    return old !== undefined && text !== undefined && old !== text && withoutTicks(old) !== withoutTicks(text) ? id : [];
  }));
}

/** Whether the text that this tab started from is in an extra note already. Then the other one is a text of its own. */
const isApart = (id: string, was: Note, places: Places): boolean =>
  versionsOf(id, places).some((note) => note.id !== id && hasAllOf(textOf(note), textOf(was) ?? ''));

/**
 * Two texts of one note do not fit together, and the later one is in it now. The other text becomes a
 * note of its own, unless another version of the note has all of its words. Returns its id. An
 * extra note is only made here, never taken away. Better one too many than a word too few.
 */
function keepOtherText(
  was: SyncIdItem, mine: SyncIdItem, theirs: SyncIdItem, mineIsLater: boolean, result: Places, part: Part
): string | undefined {
  const other: Note = mineIsLater ? theirs : mine;
  const text = textOf(other);
  // Only one of the two changed it, or both wrote the same.
  if (new Set([was, mine, theirs].map(textOf)).size < 3) return undefined;
  const versions = versionsOf(mine.id, result);
  if (!text || versions.some((note) => hasAllOf(textOf(note), text))) return undefined;
  const idOf = (name: string) => `${mine.id}-${hashEmbeddingText(name)}`;
  let id = idOf(text);
  while (versions.some((note) => note.id === id)) id = idOf(id + text);
  // Links to people belong to the first note.
  const { shareIds: _s, deletedAt: _d, purged: _p, purgedAt: _a, title, ...rest } = other;
  const extra: Note = {
    ...rest, id, title: `${title?.replace(OTHER_VERSION, '').trim() || 'Untitled Note'}${OTHER_VERSION}`,
    ...(part === 'bin' && { deletedAt: result.get(mine.id)?.item.deletedAt })
  };
  result.set(id, { item: extra, part });
  return id;
}

/** Whether a version of a note has words that the one that stays does not have. Something that was deleted for good has no text. */
function hasMissingWords(item: SyncIdItem, kept: SyncIdItem): boolean {
  const [text, there] = each([item, kept], textOf);
  return !kept.purged && text !== undefined && there !== undefined && text !== there && !hasWordsOf(there, text);
}

/** Whether a version of a note has words that are neither in the other one nor in the one that both were made from. */
function hasOwnWords(item: SyncIdItem, other: SyncIdItem, was?: SyncIdItem): boolean {
  const text = textOf(item);
  return Boolean(text) && text !== (was && textOf(was)) && !hasAllOf(textOf(other), text!);
}
