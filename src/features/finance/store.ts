import { useEffect, useSyncExternalStore } from 'react';
import { onVaultLocking, subscribeE2eeState } from '../../core/crypto/e2eeSession';
import { copyNameOf, saveBeforeLock, type CopyName } from '../../core/storage/accountStore';
import { inTurn } from '../../core/storage/inTurn';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import { canSaveHere, readGuestCopy, takeGuestCopy } from '../../core/storage/onlyHere';
import { getActiveUserScopeId, onAccountLeft } from '../../core/storage/scope';
import { sameJson } from '../../core/storage/syncMerge';
import { EMPTY_FINANCE, type FinanceData } from '../../domain/finance/types';

/**
 * Where Finance keeps what it saved. The data lives on this device only: it is never uploaded, and for a signed-in
 * person it is stored encrypted (`STORAGE_KEYS.FINANCE` is in the lists of `src/core/storage` that say so).
 *
 * What counts is the copy on the device. Every change reads it, changes it and saves it, one after the other across all
 * tabs, so two of them never overwrite each other. The copy in memory is only what the page shows.
 */
const KEY = STORAGE_KEYS.FINANCE;

/** Finance as it is on the device, and which copy that is. */
interface Copy { data: FinanceData; name?: CopyName }
/** `unreadable`: something is saved, but this version cannot read it. Then `data` is empty and nothing is saved over it. */
interface Held extends Copy { unreadable: boolean }

/** Null until it was read for the person who is here now. */
let held: Held | null = null;
let reading: Promise<FinanceData> | null = null;
/** What is on its way to the device right now. */
let saving: Copy | null = null;
/** Goes up when what is just being read does not count any more. */
let round = 0;
const listeners = new Set<() => void>();

type Told = { from: string | null };
const channel = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('finance-saved');
const tellTabsOf = (who: string | null) => channel?.postMessage({ from: who } satisfies Told);

function hold(next: Held | null): void {
  round += 1;
  reading = null;
  held = next;
  listeners.forEach((listener) => listener());
}

const isObject = (value: unknown) => typeof value === 'object' && value !== null;

/** Only believed when it has the shape of this version. */
function asFinance(value: unknown): FinanceData {
  const data = value as Partial<FinanceData> | null;
  const lists = [data?.accounts, data?.imports, data?.rows, data?.rules, data?.series];
  if (data?.version === 1 && lists.every((list) => Array.isArray(list) && list.every(isObject))) return data as FinanceData;
  throw new Error('What is saved here is not Finance data of this version.');
}

/** The copy on the device. Fails when there is one that cannot be read. */
async function readSaved(): Promise<Copy> {
  const value = await localStore.get<object | null>(KEY, null);
  if (value === null) return { data: EMPTY_FINANCE, name: null };
  // The same data stays the same object, so the page has nothing to draw again.
  return { data: held && sameJson(held.data, value) ? held.data : asFinance(value), name: copyNameOf(value) };
}

function read(): Promise<FinanceData> {
  const [mine, who] = [(round += 1), getActiveUserScopeId()];
  reading = readSaved()
    .then((copy): Held => ({ ...copy, unreadable: false }), (): Held => ({ data: EMPTY_FINANCE, unreadable: true }))
    .then((found) => {
      if (mine !== round) return who === getActiveUserScopeId() ? loadFinance() : EMPTY_FINANCE;
      hold(found);
      return found.data;
    });
  return reading;
}

// Another person signs in here: nothing of the one before may stay in memory.
onAccountLeft(() => hold(null));

// Nor may anything stay behind a locked vault. When it opens, it is read again.
let isLocked = false;
subscribeE2eeState(({ status }) => {
  if (isLocked === (status === 'locked')) return;
  isLocked = !isLocked;
  hold(null);
});

// Another tab of the same person saved something. It only says so, and this tab only reads.
channel?.addEventListener('message', (event: MessageEvent<Told>) => {
  if (event.data.from === getActiveUserScopeId() && (held || reading)) void read();
});

/** Reads what is saved, once for each person. What cannot be read is empty here, see `useFinance`. */
export function loadFinance(): Promise<FinanceData> {
  return held ? Promise.resolve(held.data) : reading ?? read();
}

type Change = (now: FinanceData) => FinanceData;
/** A change that somebody asked for and that did not have its turn yet. `saved` when it did not need one any more. */
interface Asked { change: Change; saved?: Promise<boolean> }
const waiting = new Set<Asked>();

// The vault locks, and in a moment nothing can be read or encrypted any more. What fields have just saved, and what still
// waits for its turn, goes on top of the newest copy this tab knows, and all of it is encrypted now.
onVaultLocking((uid) => {
  const newest = saving ?? (held?.unreadable ? null : held);
  if (!newest || !waiting.size || uid !== getActiveUserScopeId()) return;
  let { data } = newest;
  const taken = [...waiting].filter((one) => {
    try {
      data = one.change(data);
      return true;
    } catch {
      return false;
    }
  });
  const saved = saveBeforeLock(uid, KEY, data, newest.name).catch(() => false);
  for (const one of taken) {
    waiting.delete(one);
    one.saved = saved;
  }
  void saved.then((isSaved) => {
    if (!isSaved) return;
    tellTabsOf(uid);
    // The vault can be open again by now, and the page may have read the copy before this one.
    if (uid === getActiveUserScopeId() && (held || reading)) void read();
  });
});

type Write = (data: FinanceData) => Promise<void>;

/** `isDone` tells that the change is not needed any more when its turn comes. */
async function save(change: (now: FinanceData) => FinanceData | Promise<FinanceData>, write: Write, isDone = () => false): Promise<boolean> {
  const who = getActiveUserScopeId();
  // Somebody else can be here by now, or the vault was locked.
  const canGoOn = () => who === getActiveUserScopeId() && canSaveHere(KEY) && !isDone();
  try {
    return await inTurn(KEY, async () => {
      if (!canGoOn()) return false;
      const before = await readSaved();
      if (!canGoOn()) return false;
      const changed = change(before.data);
      // Without a break where there is nothing to wait for: the vault could lock between a change and its encryption.
      const data = changed instanceof Promise ? await changed : changed;
      if (!canGoOn()) return false;
      if (data === before.data) {
        hold({ ...before, unreadable: false });
        return true;
      }
      const written = write(data);
      const copy = saving = { data, name: copyNameOf(data) };
      await written.finally(() => { saving = null; });
      tellTabsOf(who);
      if (canGoOn()) hold({ ...copy, unreadable: false });
      return true;
    });
  } catch {
    // It did not reach the device, or there is something that cannot be read. The page goes on showing what it had.
    return false;
  }
}

/**
 * Changes what is saved. `change` gets the newest copy and returns a new one; returning the same one changes nothing.
 * Gives false when it was not saved on this device, and then nothing has changed. It never throws. What is asked for
 * before the vault locks, even while it does (`playground:before-vault-lock`), is still saved.
 */
export async function changeFinance(change: Change): Promise<boolean> {
  const mine: Asked = { change };
  waiting.add(mine);
  const isSaved = await save((now) => {
    waiting.delete(mine);
    return change(now);
  }, (data) => localStore.set(KEY, data), () => mine.saved !== undefined);
  waiting.delete(mine);
  return mine.saved ?? isSaved;
}

/** Deletes all of it, also what cannot be read. After that Finance begins anew. Gives false when it is still there. */
export async function deleteFinance(): Promise<boolean> {
  const who = getActiveUserScopeId();
  try {
    await localStore.remove(KEY);
  } catch {
    return false;
  }
  tellTabsOf(who);
  const { rows } = await read();
  return held?.unreadable === false && !rows.length;
}

const guestCopy = async (): Promise<FinanceData> => asFinance((await readGuestCopy(KEY)) ?? EMPTY_FINANCE);

/**
 * Whether the page can offer to take over what was imported here without an account: somebody is signed in, they have no
 * lines of their own, and a guest left some in this browser. Nothing moves by itself, because the guest can be somebody else.
 */
export async function guestCopyWaits(): Promise<boolean> {
  const who = getActiveUserScopeId();
  if (!who) return false;
  try {
    const [own, guest] = [await loadFinance(), await guestCopy()];
    return guest.rows.length > 0 && !own.rows.length && held?.unreadable === false && who === getActiveUserScopeId() && canSaveHere(KEY);
  } catch {
    return false;
  }
}

/** Their own come first. What a guest has under the same name does not count. */
function joinLists<T>(own: T[], guest: T[], nameOf: (one: T) => string): T[] {
  const names = new Set(own.map(nameOf));
  return [...own, ...guest.filter((one) => !names.has(nameOf(one)))];
}

/** Saves the guest's statements for the person who is signed in, and only then are they gone for a guest. False when nothing moved. */
export async function moveGuestCopy(): Promise<boolean> {
  if (!getActiveUserScopeId()) return false;
  const isMoved = await save(async (own) => {
    const guest = await guestCopy();
    if (own.rows.length || !guest.rows.length) throw new Error('There is nothing to move, or no room for it.');
    return {
      version: 1,
      accounts: joinLists(own.accounts, guest.accounts, ({ id }) => id),
      imports: joinLists(own.imports, guest.imports, ({ id }) => id),
      rows: guest.rows,
      rules: joinLists(own.rules, guest.rules, ({ key }) => key),
      series: joinLists(own.series, guest.series, ({ key }) => key)
    };
  }, (data) => takeGuestCopy(KEY, data));
  if (isMoved) tellTabsOf(null);
  return isMoved;
}

function listen(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const now = () => held;

/**
 * What Finance has saved, for a page. `loaded` is false until it was read, and `data` is empty until then.
 * `unreadable`: there is something, but it cannot be read. Then `data` is empty and `changeFinance` saves nothing.
 */
export function useFinance(): { data: FinanceData; loaded: boolean; unreadable: boolean } {
  const shown = useSyncExternalStore(listen, now);
  useEffect(() => {
    // It can be that only the key was missing before, so each new page tries again.
    if (held?.unreadable) void read();
  }, []);
  useEffect(() => {
    if (!shown) void loadFinance();
  }, [shown]);
  return { data: shown?.data ?? EMPTY_FINANCE, loaded: shown !== null, unreadable: shown?.unreadable ?? false };
}

/** For tests: forgets what is held, as if the page was opened anew. */
export function forgetFinance(): void {
  held = null;
  reading = null;
  saving = null;
}
