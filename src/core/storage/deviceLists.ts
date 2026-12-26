import { getDb, STORE_NAME } from './database';
import { clearPendingIdbKey, markPendingIdbKey, readDevice, readPendingIdbMap, serializeWrite, setPendingIdbKey, type Mark } from './deviceStore';
import { BIN_OF, LIST_KEYS } from './keys';
import { addNewer, mergeChange, sameVersions, textOf, type ListState } from './mergeChange';
import { openTabs, tab } from './openTabs';
import { itemTimestamp, sameJson, toList, type SyncIdItem } from './syncMerge';

/**
 * Lists with a Recycle Bin in this browser's storage. All open tabs share them, so a tab never
 * writes its whole copy. It puts its change on top of what is saved, in one database
 * transaction. The browser runs those one after another for all tabs, so no change gets lost.
 *
 * localStorage holds a second copy of the list. It is written at once, so a page that is closed
 * right after a change still has it, and it is all there is when the database fails. A mark
 * (`markPendingIdbKey`) says that the database does not have this copy yet, and which tab is about
 * to save it. Another tab only does that when this one was closed before it could. A list can be too
 * large for localStorage. Then the last copy that fitted stays there, without a mark.
 */
interface ListNames { items: string; bin: string }

/** The bin goes first, because a deleted item must never be missing from both. */
const PARTS = ['bin', 'items'] as const;

interface Leftover { leftover: ListState; marks: Record<string, Mark> }
type Step = { before: ListState; after: ListState } | Leftover;

/** `changed`: other tabs have something new to show. `asShown`: this tab does not. */
export interface SavedChange { changed: boolean; asShown: boolean }

/** What this tab still has to save, by the name of the list. */
const waiting = new Map<string, Step[]>();
/** The mark on a copy in localStorage that this tab wrote and has not saved yet. Any other mark is another tab's. */
const ownMarks = new Map<string, Mark>();

/** The copy in localStorage has a change of this tab already, but the database surely does not. */
const applyTo = (isInDatabase: boolean) => (saved: ListState, step: Step): ListState =>
  'leftover' in step ? addNewer(saved, step.leftover, 'other') : mergeChange(step.before, step.after, saved, { isSure: isInDatabase });

/** Saves a change. Everything until the change is in localStorage happens at once. */
export function changeList(names: ListNames, before: ListState, after: ListState): Promise<SavedChange> {
  const steps = [...findLeftover(names), ...waiting.get(names.items) ?? []];
  const last = steps.at(-1);
  // While the database is busy, one change right after another becomes one bigger change.
  if (last && 'after' in last && last.after === before) steps.splice(-1, 1, { before: last.before, after });
  else steps.push({ before, after });
  waiting.set(names.items, steps);
  const copies = readCopies(names, before);
  const next = mergeChange(before, after, copies, { isSure: true });
  for (const part of PARTS) {
    // While the database fails the bin has a copy there as well, and the two always belong together.
    // The version before this one left that copy without a mark. Beside a new list, an old bin
    // would still have an item that was put back.
    const isKept = part === 'items' || readCopy(names.bin) !== undefined;
    const list = next[part];
    if (isKept && list && list !== copies[part] && writeCopy(names[part], list)) {
      ownMarks.set(names[part], markPendingIdbKey(names[part], tab));
    }
  }
  return serializeWrite(() => save(names));
}

/**
 * Reads one saved value. A list includes work that is not in the database yet. `shown` is what the
 * page shows now. It stays as long as the database fails and localStorage only has something older.
 */
export async function readSaved(name: string, shown: ListState = {}): Promise<unknown> {
  const names = namesOf(name);
  if (!names) return readDevice(name);
  const [wanted, other] = name === names.items ? ['items', 'bin'] as const : ['bin', 'items'] as const;
  const unsaved = () => [...findLeftover(names), ...waiting.get(names.items) ?? []];
  let lists: ListState;
  let isInDatabase = false;
  try {
    const db = await getDb();
    const read = async (part: keyof ListState) => toList(await db.get(STORE_NAME, names[part]));
    const found = await read(wanted);
    if (!unsaved().length) return found ?? readCopy(names[wanted]);
    const stored: ListState = { [wanted]: found, [other]: await read(other) };
    lists = addCopies(names, stored);
    isInDatabase = stored.items !== undefined;
  } catch {
    lists = readCopies(names, shown);
  }
  return unsaved().reduce(applyTo(isInDatabase), lists)[wanted];
}

/** Before a list is removed: work that could not be saved must not bring it back. */
export function forgetUnsaved(name: string): void {
  waiting.delete(namesOf(name)?.items ?? name);
}

async function save(names: ListNames): Promise<SavedChange> {
  // It was saved together with the change before it.
  if (!waiting.has(names.items)) return { changed: false, asShown: true };
  let steps: Step[] = [];
  try {
    const db = await getDb();
    const open = await openTabs();
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const stored = { items: toList(await tx.store.get(names.items)), bin: toList(await tx.store.get(names.bin)) };
    steps = take(names);
    const ours = steps.filter((step) => !isFromOpenTab(step, open));
    const awaited = steps.filter((step) => isFromOpenTab(step, open)).filter(({ leftover }) => !hasAll(stored, leftover)).at(-1);
    const next = ours.map(stillLeft(names, stored)).reduce(applyTo(stored.items !== undefined), addCopies(names, stored));
    const writes = PARTS
      .filter((part) => next[part] && next[part] !== stored[part])
      .map((part) => tx.store.put(next[part], names[part]));
    // Still inside the transaction, so that the tabs write this copy in the same order. A copy
    // with another tab's mark stays: it has a change that this tab does not know yet.
    const marks = readPendingIdbMap();
    const own = PARTS.map((part) => names[part]).filter((name) => marks[name] !== undefined && marks[name] === ownMarks.get(name));
    if (!awaited && next.items && (marks[names.items] === undefined || own.includes(names.items))) writeCopy(names.items, next.items);
    await Promise.all([...writes, tx.done]);
    for (const name of own) {
      // The copy also has what the other tab is about to save. If that one is closed first, it is still there.
      if (awaited?.marks[name] !== undefined && readPendingIdbMap()[name] === marks[name]) setPendingIdbKey(name, awaited.marks[name]);
      else clearPendingIdbKey(name, marks[name]);
      if (ownMarks.get(name) === marks[name]) ownMarks.delete(name);
    }
    for (const step of ours) {
      if ('marks' in step) for (const [name, seen] of Object.entries(step.marks)) clearPendingIdbKey(name, seen);
    }
    // Bins can be large, so localStorage only holds them while the database fails.
    if (readPendingIdbMap()[names.bin] === undefined) dropCopy(names.bin);
    return { changed: writes.length > 0, asShown: isShown(steps, next) };
  } catch {
    putBack(names, steps);
    return saveWithoutDatabase(names);
  }
}

/** Keeps everything in localStorage until the database works again. */
function saveWithoutDatabase(names: ListNames): SavedChange {
  const steps = take(names);
  const last = steps.at(-1);
  const copies = readCopies(names, last && 'before' in last ? last.before : {});
  const next = steps.map(stillLeft(names, copies)).reduce(applyTo(false), copies);
  // Some of it was copied when the change was made.
  const parts = PARTS.filter((part) => next[part] !== copies[part] || ownMarks.has(names[part]));
  if (!parts.every((part) => writeCopy(names[part], next[part] ?? []))) {
    putBack(names, steps);
    throw new Error('Device storage is full.');
  }
  // From here on no tab calls this copy its own, so the next one that can use the database adds it.
  for (const part of parts) {
    markPendingIdbKey(names[part]);
    ownMarks.delete(names[part]);
  }
  return { changed: parts.length > 0, asShown: isShown(steps, next) };
}

function isShown(steps: Step[], next: ListState): boolean {
  const last = steps.at(-1);
  return !last || !('after' in last) || sameVersions(last.after, next);
}

function take(names: ListNames): Step[] {
  const steps = waiting.get(names.items) ?? [];
  waiting.delete(names.items);
  return steps;
}

function putBack(names: ListNames, steps: Step[]): void {
  if (steps.length) waiting.set(names.items, [...steps, ...waiting.get(names.items) ?? []]);
}

/** Work in localStorage that the database does not have, and that is not this tab's own. */
function findLeftover(names: ListNames): Leftover[] {
  const all = readPendingIdbMap();
  const marks: Record<string, Mark> = {};
  for (const name of [names.items, names.bin]) {
    const mark = all[name];
    if (mark !== undefined && mark !== ownMarks.get(name)) marks[name] = mark;
  }
  if (!Object.keys(marks).length) return [];
  const copyOf = (name: string) => (marks[name] !== undefined ? readCopy(name) : undefined);
  return [{ leftover: { items: copyOf(names.items), bin: copyOf(names.bin) }, marks }];
}

/**
 * An open tab saves its work itself, and it knows what it changed. Here is only its whole list, maybe from
 * before the last words of this tab. To save that as well would take those out, or have the others twice.
 */
function isFromOpenTab(step: Step, open: Set<string>): step is Leftover {
  return 'marks' in step && Object.values(step.marks).every((mark) => open.has(String(mark).split('/')[0]!));
}

/** Is all of this saved by now, maybe together with something newer? */
function hasAll(stored: ListState, { items = [], bin = [] }: ListState): boolean {
  const saved = new Map([...stored.items ?? [], ...stored.bin ?? []].map((item) => [item.id, item]));
  return [...items, ...bin].every((item) => {
    const same = saved.get(item.id);
    if (!same) return false;
    const newer = itemTimestamp(same) - itemTimestamp(item);
    // New words always come with a new time, so whoever has the time has the words. A pin has no time.
    return newer > 0 || (newer === 0 && textOf(same) !== textOf(item)) || sameJson(same, item);
  });
}

/**
 * Some browsers do not say which tabs are open, and the version before this one did not say whose copy it is.
 * Such a tab may have saved its work between the moment this one found the copy and now. What localStorage and
 * `stored` both have by now is not left over any more, and the copy from before must not undo it. Without the
 * database, `stored` is what localStorage has.
 */
function stillLeft(names: ListNames, stored: ListState): (step: Step) => Step {
  const saved = new Map(stored.items?.map((item) => [item.id, item]));
  const done = new Set(readCopy(names.items)?.filter((item) => sameJson(item, saved.get(item.id))).map(({ id }) => id));
  const rest = (list?: SyncIdItem[]) => list?.filter(({ id }) => !done.has(id));
  return (step) => ('leftover' in step ? { ...step, leftover: { items: rest(step.leftover.items), bin: rest(step.leftover.bin) } } : step);
}

function namesOf(name: string): ListNames | undefined {
  for (const items of LIST_KEYS) {
    const base = [items, BIN_OF[items]].find((key) => name === key || name.endsWith(`::${key}`));
    if (!base) continue;
    const owner = name.slice(0, -base.length);
    return { items: owner + items, bin: owner + BIN_OF[items] };
  }
  return undefined;
}

/**
 * The database may have only one of the two lists, because nothing was ever deleted, or because
 * somebody cleared the other one. Then the copy in localStorage counts. If that one has a mark, it
 * is from a later moment, and an item may have moved since: the newest version says where it is.
 */
function addCopies(names: ListNames, stored: ListState): ListState {
  const missing = PARTS.filter((part) => !stored[part]);
  const copies: ListState = Object.fromEntries(missing.map((part) => [part, readCopy(names[part])]));
  const [part] = missing;
  if (part && missing.length === 1 && copies[part] && readPendingIdbMap()[names[part]] !== undefined) {
    return addNewer({ ...stored, [part]: [] }, copies, 'other');
  }
  return { ...stored, ...copies };
}

/**
 * What localStorage has, for a tab that shows `shown`. When the list became too large, the copy
 * there is an old one. A small change on top of it would give old words a new time, and later they
 * would win over the newer ones in the database. So then the change goes on top of what this tab
 * shows. A copy with a mark has unsaved work, so it did fit. And no copy at all means that nothing
 * was saved, or that somebody cleared it. Then nothing of what is on the page may come back.
 */
function readCopies(names: ListNames, shown: ListState): ListState {
  const [copy, bin] = [readCopy(names.items), readCopy(names.bin)];
  if (!copy) return { bin };
  const [times, newest] = [new Map(copy.map((item) => [item.id, itemTimestamp(item)])), newestTime(copy)];
  // Item by item: one note with a time in the future must not make the whole copy look new.
  const isOld = readPendingIdbMap()[names.items] === undefined
    && shown.items?.some((item) => itemTimestamp(item) > (times.get(item.id) ?? newest));
  const items = isOld ? shown.items : copy;
  const listed = new Set(items?.map(({ id }) => id));
  // The bin only has a copy here if it changed while the database failed.
  return { items, bin: bin ?? shown.bin?.filter(({ id }) => !listed.has(id)) };
}

const newestTime = (items: SyncIdItem[]) => items.reduce((newest, item) => Math.max(newest, itemTimestamp(item)), 0);

function readCopy(name: string): SyncIdItem[] | undefined {
  try {
    return toList(JSON.parse(window.localStorage.getItem(name) ?? 'null'));
  } catch {
    return undefined;
  }
}

function writeCopy(name: string, list: SyncIdItem[]): boolean {
  try {
    window.localStorage.setItem(name, JSON.stringify(list));
    return true;
  } catch {
    return false;
  }
}

function dropCopy(name: string): void {
  try {
    window.localStorage.removeItem(name);
  } catch {
    // Ignore storage errors.
  }
}
