import { hashEmbeddingText } from '../search/similarity';
import { itemTimestamp, sameJson, type SyncIdItem } from './syncMerge';

/** A list whose items have an id, with its Recycle Bin. A part that is left out did not change. */
export interface ListState {
  items?: SyncIdItem[];
  bin?: SyncIdItem[];
}

type Part = keyof ListState;
type Items = Map<string, SyncIdItem>;
type Fields = Record<string, unknown>;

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
 * - The text of one note: the later text stays in the note. If the other text has words that the
 *   later one does not have, it becomes a note of its own right behind it.
 * - One tab deletes an item and the other changes it: the later change says whether it is in the
 *   list or in the bin, and it has both changes. It is never in both.
 *
 * The times of the changes decide, not the order in which they arrive. So two tabs that tell
 * each other what they changed end up with the same lists. `afterIsLater` is for items that have
 * no time of their own.
 */
export function mergeChange(
  before: ListState, after: ListState, saved: ListState, afterIsLater = false
): ListState {
  const was = byId({ items: before.items ?? after.items, bin: before.bin ?? after.bin });
  const now = byId({ items: after.items ?? before.items, bin: after.bin ?? before.bin });
  // Nothing saved yet means that this tab shows the examples everybody starts with.
  const there = byId({ items: saved.items ?? before.items, bin: saved.bin ?? before.bin });
  const result = { items: new Map(there.items), bin: new Map(there.bin) };
  const order = { items: [...now.items.keys()], bin: [...now.bin.keys()] };
  const removed: SyncIdItem[] = [];

  for (const id of new Set([was, now].flatMap(({ items, bin }) => [...items.keys(), ...bin.keys()]))) {
    if (sameJson(was.items.get(id), now.items.get(id)) && sameJson(was.bin.get(id), now.bin.get(id))) continue;
    const [old, mine] = [was, now].map(({ items, bin }) => items.get(id) ?? bin.get(id));
    const theirs = newestOf(result, id);
    if (!mine) {
      // Removed here. It stays if another tab moved or changed it meanwhile.
      const left = result[was.items.has(id) ? 'items' : 'bin'].get(id);
      if (old && left && itemTimestamp(left) <= itemTimestamp(old)) removed.push(left);
      continue;
    }
    // Undoing something brings back an older version. That counts too, if nobody else changed the item.
    const mineIsLater = !theirs || sameJson(old, theirs) || afterIsLater || isLater(mine, theirs);
    const part = (mineIsLater ? now.items.has(id) : result.items.get(id) === theirs) ? 'items' : 'bin';
    // Added here and somewhere else too, like a sample note: the newest one counts.
    if (old || mineIsLater) {
      result.items.delete(id);
      result.bin.delete(id);
      result[part].set(id, old && theirs ? mergeItem(old, mine, theirs, mineIsLater) : mine);
    }
    const extra = settleTexts(old, mine, theirs, mineIsLater, result, part);
    if (!extra || order[part].includes(extra)) continue;
    if (!order[part].includes(id)) order[part].push(id);
    order[part].splice(order[part].indexOf(id) + 1, 0, extra);
  }
  for (const left of removed) {
    if (result.bin.get(left.id) === left) result.bin.delete(left.id);
    // Where it was removed, another note had the words of an extra one. That must be so here too.
    else if (!isExtra(left) || isSpare(left, result.items)) result.items.delete(left.id);
  }

  const arranged = (part: Part) => {
    const moved = changedOrder(was[part], now[part]);
    if (!moved && sameItems(result[part], there[part])) return saved[part];
    const theirOrder = [...there[part].keys()];
    const ids = moved ? weave(order[part], theirOrder) : weave(theirOrder, order[part]);
    return ids.flatMap((id) => result[part].get(id) ?? []);
  };
  return { items: arranged('items'), bin: arranged('bin') };
}

/**
 * Adds what another copy of the lists has, when nobody knows what was changed there: its tab was
 * closed before it could save, or this tab opened too late to hear of it. Nothing is removed. The
 * newest version of every item stays, in the list or the bin it was last in. A pin and the order
 * have no time of their own. `equal` says which copy counts for those.
 */
export function addNewer(saved: ListState, other: ListState, equal: 'saved' | 'other'): ListState {
  const there = byId(saved);
  const newest = (part: Part) => (other[part] ?? []).flatMap((item) => {
    const theirs = newestOf(there, item.id);
    const newer = theirs ? itemTimestamp(item) - itemTimestamp(theirs) : 1;
    if (newer > 0 || (newer === 0 && equal === 'other')) return item;
    return theirs && there[part].get(item.id) === theirs ? theirs : [];
  });
  const after = { items: newest('items'), bin: newest('bin') };
  const known = new Set([...after.items, ...after.bin].map(({ id }) => id));
  const before = (part: Part) => (equal === 'other'
    ? (saved[part] ?? []).filter(({ id }) => known.has(id))
    : after[part].flatMap(({ id }) => there[part].get(id) ?? []));
  return mergeChange({ items: before('items'), bin: before('bin') }, after, saved);
}

/** True when a page that shows `shown` has nothing to catch up with. Cheap, because typing asks it for every key. */
export function sameVersions(shown: ListState, saved: ListState): boolean {
  return (['items', 'bin'] as const).every((part) => {
    const [left, right] = [shown[part], saved[part] ?? []];
    return !left || (left.length === right.length &&
      left.every((item, i) => item.id === right[i].id && item.updatedAt === right[i].updatedAt));
  });
}

function byId({ items, bin }: ListState): Record<Part, Items> {
  const mapOf = (list: SyncIdItem[] = []) => {
    const map: Items = new Map();
    for (const item of list) {
      const twin = map.get(item.id);
      if (!twin || itemTimestamp(item) > itemTimestamp(twin)) map.set(item.id, item);
    }
    return map;
  };
  return { items: mapOf(items), bin: mapOf(bin) };
}

/** An item can be in the list and in the bin for a moment, while one of the two is already saved. */
function newestOf({ items, bin }: Record<Part, Items>, id: string): SyncIdItem | undefined {
  const [listed, binned] = [items.get(id), bin.get(id)];
  return listed && binned ? (itemTimestamp(listed) > itemTimestamp(binned) ? listed : binned) : listed ?? binned;
}

function sameItems(a: Items, b: Items): boolean {
  return a.size === b.size && [...a].every(([id, item]) => b.get(id) === item);
}

/** A pin has no time of its own. Then any rule will do, as long as every tab picks the same one. */
function isLater(a: SyncIdItem, b: SyncIdItem): boolean {
  const newer = itemTimestamp(a) - itemTimestamp(b);
  return newer > 0 || (newer === 0 && JSON.stringify(a) > JSON.stringify(b));
}

/** True when this tab moved items that it had before and still has. */
function changedOrder(was: Items, now: Items): boolean {
  const left = [...was.keys()].filter((id) => now.has(id));
  const right = [...now.keys()].filter((id) => was.has(id));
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
function mergeItem(was: SyncIdItem, mine: SyncIdItem, theirs: SyncIdItem, mineIsLater: boolean): SyncIdItem {
  const [earlier, later] = mineIsLater ? [theirs, mine] : [mine, theirs];
  // An item that was deleted for good has no content, and must not get any back.
  const merged = earlier.purged || later.purged ? later : mergeFields(was, earlier, later);
  if (sameJson(merged, theirs)) return theirs;
  // What is saved has to be newer than the versions it was made from, or it counts as old later.
  // Only a pin leaves the time alone, because it is not an edit.
  const newest = Math.max(itemTimestamp(mine), itemTimestamp(theirs));
  if (mine.updatedAt === was.updatedAt && theirs.updatedAt === was.updatedAt) return merged;
  if (sameJson(merged, mine) && newest > itemTimestamp(theirs)) return mine;
  return { ...merged, updatedAt: newest + 1 };
}

function mergeFields(was: SyncIdItem, earlier: SyncIdItem, later: SyncIdItem): SyncIdItem {
  const [old, top, merged] = [was, later, { ...earlier }] as unknown as Fields[];
  for (const field of new Set([...Object.keys(old), ...Object.keys(top), ...BIN_FIELDS])) {
    if (!BIN_FIELDS.includes(field) && sameJson(old[field], top[field])) continue;
    if (top[field] === undefined) delete merged[field];
    else if (isList(top[field]) && isList(merged[field])) {
      // A step has no time. It was changed when its reminder was.
      const steps = isList(old[field]) ? old[field] : [];
      merged[field] = mergeChange({ items: steps }, { items: top[field] }, { items: merged[field] }, true).items;
    } else merged[field] = top[field];
  }
  return merged as unknown as SyncIdItem;
}

/** The steps inside a reminder are a list of their own. */
function isList(value: unknown): value is SyncIdItem[] {
  return Array.isArray(value) && value.every((item) => typeof item?.id === 'string');
}

type Note = SyncIdItem & { title?: string; html?: string; shareIds?: string[] };
const textOf = (item: SyncIdItem | undefined) => (item as Note | undefined)?.html;
const OTHER_VERSION = ' (other version)';

/**
 * Two tabs changed the text of one note, and the later text is in it now. The other text becomes a
 * note of its own, or some words would be lost. Returns the id of that note.
 *
 * Tabs can go on writing for a while before they hear of each other. So everything that came from
 * one note belongs together, and an extra note goes again as soon as another one has all of its
 * words. That leaves one for each text somebody wrote, not one for every key they pressed. Only an
 * extra note that is still as it was made here can go, never one that somebody worked on.
 */
function settleTexts(
  was: SyncIdItem | undefined, mine: SyncIdItem, theirs: SyncIdItem | undefined, mineIsLater: boolean,
  result: Record<Part, Items>, part: Part
): string | undefined {
  const old = textOf(was);
  const conflict = theirs && new Set([old, textOf(mine), textOf(theirs)]).size === 3;
  const source = mine.id.replace(/-[0-9a-f]+$/, '');
  const first = result.items.has(source) || result.bin.has(source) ? source : mine.id;
  // A change like any other, a new note, or a sample note that both tabs added.
  if (was ? !conflict : first === mine.id) return undefined;

  const idOf = (text: string) => `${first}-${hashEmbeddingText(text)}`;
  const versions: Note[] = [...result.items.values(), ...result.bin.values()]
    .filter(({ id }) => id === first || id.startsWith(`${first}-`));
  const other: Note | undefined = conflict ? (mineIsLater ? theirs : mine) : undefined;
  const text = textOf(other);
  let extra: Note | undefined;
  if (other && text && !versions.some((note) => hasAllOf(textOf(note), text))) {
    let id = idOf(text);
    while (versions.some((note) => note.id === id)) id = idOf(id + text);
    // Links to people belong to the first note.
    const { shareIds: _s, deletedAt: _d, purged: _p, purgedAt: _a, title, ...rest } = other;
    extra = {
      ...rest, id, title: `${title?.replace(OTHER_VERSION, '').trim() || 'Untitled Note'}${OTHER_VERSION}`,
      ...(part === 'bin' && { deletedAt: result.bin.get(mine.id)?.deletedAt })
    };
    result[part].set(id, extra);
    versions.push(extra);
  }

  for (const note of versions) {
    // Whoever made this change went on from exactly this text.
    const isOld = textOf(note) === old && isExtra(note);
    if (result.items.get(note.id) === note && (isOld || isSpare(note, result.items))) result.items.delete(note.id);
  }
  return extra?.id;
}

/** Leaves out extra notes that another tab does not have, as long as another note here has their words. */
export function dropSpares(here: ListState, there: ListState): ListState {
  if (!here.items || !there.items) return here;
  const known = new Set(there.items.map(({ id }) => id));
  const listed = byId(here).items;
  for (const note of here.items) if (!known.has(note.id) && isSpare(note, listed)) listed.delete(note.id);
  return listed.size === here.items.length ? here : { ...here, items: here.items.filter(({ id }) => listed.has(id)) };
}

/** An extra note that is still as it was made here. As soon as somebody works on it, it is a note like any other. */
function isExtra(note: Note): boolean {
  return Boolean(note.html && note.title?.endsWith(OTHER_VERSION) && !note.shareIds &&
    note.id.endsWith(`-${hashEmbeddingText(note.html)}`));
}

/** True when another version of the note is in the list and has all words of this extra one. */
function isSpare(note: Note, listed: Items): boolean {
  const { html } = note;
  if (!html || !isExtra(note)) return false;
  const first = note.id.slice(0, note.id.lastIndexOf('-'));
  return [...listed.values()].some((one) =>
    one !== note && (one.id === first || one.id.startsWith(`${first}-`)) && hasAllOf(textOf(one), html));
}

/**
 * True when `long` has all words of `text`. It is the same text with one piece more, because that is
 * what writing on does. "Buy 15" is not "Buy 5" with one piece more: the word "5" is gone there. And
 * "Tom" is not in "Tim from", although a piece in the middle of the word is all they differ in.
 */
function hasAllOf(long: string | undefined, text: string): boolean {
  if (long === undefined || long.length < text.length) return false;
  let start = 0;
  while (start < text.length && long[start] === text[start]) start += 1;
  let end = 0;
  while (end < text.length && long[long.length - 1 - end] === text[text.length - 1 - end]) end += 1;
  // The piece can be at any of these places: what is before it and what is behind it are the same.
  for (let at = start; at >= text.length - end; at -= 1) {
    const piece = long.slice(at, at + long.length - text.length);
    const inWord = isLetter(text[at - 1]) && isLetter(text[at]);
    const beforeWord = !inWord && isLetter(text[at]);
    if (inWord ? !/[^\p{L}\p{N}]/u.test(piece) : !(beforeWord && isLetter(piece.at(-1)))) return true;
  }
  return false;
}

const isLetter = (letter = '') => /[\p{L}\p{N}]/u.test(letter);
