import { useCallback, useEffect, useRef, useState } from 'react';
import { BIN_OF, type ListKey } from './keys';
import { localStore } from './localStore';
import { separate } from './mergeChange';
import { getActiveUserScopeId, getLocalStorageJson, listEvent } from './scope';
import { sameJson, toList, type SyncIdItem } from './syncMerge';

/** Nothing replaces an item that somebody is typing in. It catches up this long after the last key. */
const TYPING_PAUSE_MS = 2000;

interface Lists<Item, Binned> { items: Item[]; bin: Binned[] }

/** The open pages that show each list. There can be two, for example the calendar and one reminder that is open on it. */
const showing = new Map<ListKey, Set<() => void>>();

/**
 * A list and its Recycle Bin, as an open page shows them. A change is shown at once, and only the
 * difference is saved (`mergeChange` has the rules). What other tabs, other devices and other
 * parts of the app save is shown too, without a reload. `examples` stand in while nothing is saved.
 */
export function useSavedLists<Item extends SyncIdItem, Binned extends SyncIdItem>(key: ListKey, examples: Item[]) {
  type Shown = Lists<Item, Binned>;
  const listsFrom = useCallback((items: unknown, bin: unknown): Shown =>
    separate({ items: toList<Item>(items) ?? examples, bin: toList<Binned>(bin) ?? [] }), [examples]);
  const [lists, setLists] = useState(() =>
    listsFrom(getLocalStorageJson(key, null), getLocalStorageJson(BIN_OF[key], null)));
  const [loaded, setLoaded] = useState(false);
  const shown = useRef(lists);
  const owner = useRef(getActiveUserScopeId());
  /** Reads the list again. The others call it when they have changed something. */
  const reload = useRef<() => void>(() => {});
  // Not `Date.now()`, because somebody can set the clock of the computer.
  const typing = useRef({ id: '', at: -Infinity });

  /** `typedIn` is the item somebody is typing in, if that is what made this change. */
  const change = useCallback(async (update: (now: Shown) => Partial<Shown>, typedIn?: string) => {
    // After signing in or out, the page shows the old lists for a moment. Those must never get
    // into the workspace that is open now.
    if (owner.current !== getActiveUserScopeId()) return;
    const before = shown.current;
    const after = { ...before, ...update(before) };
    if (typedIn) typing.current = { id: typedIn, at: performance.now() };
    shown.current = after;
    setLists(after);
    // A failed save is reported by the storage, and is part of the next one.
    await localStore.change(key, before, after).catch(() => {});
    for (const other of showing.get(key) ?? []) if (other !== reload.current) other();
  }, [key]);

  useEffect(() => {
    let mounted = true;
    let reading = false;
    let again = false;
    let pause: number | undefined;

    const show = (next: Shown, scope: string | null) => {
      const rest = typing.current.at + TYPING_PAUSE_MS - performance.now();
      const writing = rest > 0 && owner.current === scope && document.hasFocus();
      window.clearTimeout(pause);
      if (writing) pause = window.setTimeout(load, rest);
      const old = shown.current;
      const wanted = writing ? leaveAlone(typing.current.id, old, next) : next;
      const [items, bin] = [reuse(old.items, wanted.items), reuse(old.bin, wanted.bin)];
      owner.current = scope;
      setLoaded(true);
      if (items === old.items && bin === old.bin) return;
      shown.current = { items, bin };
      setLists(shown.current);
    };

    const load = async () => {
      again = true;
      if (reading) return;
      reading = true;
      try {
        while (again && mounted) {
          again = false;
          const [old, scope] = [shown.current, getActiveUserScopeId()];
          // After signing in or out, the page still shows the lists of the other workspace.
          const mine = owner.current === scope ? old : undefined;
          const [items, bin] = await Promise.all([
            localStore.get<unknown>(key, null, mine), localStore.get<unknown>(BIN_OF[key], null, mine)
          ]);
          // What was read may be from before a change that was made here meanwhile.
          if (shown.current !== old || getActiveUserScopeId() !== scope) again = true;
          else if (mounted) show(listsFrom(items, bin), scope);
        }
      } finally {
        reading = false;
      }
    };

    // A hidden tab waits until somebody looks at it. It would read everything for each key typed elsewhere.
    const onUpdate = (event: Event) => {
      if (!document.hidden && (event as CustomEvent<{ external?: boolean }>).detail?.external) void load();
    };
    // For a tab that was hidden or slept, and for browsers in which tabs cannot send each other messages.
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) void load();
    };
    const loadAgain = () => void load();
    reload.current = loadAgain;
    if (!showing.has(key)) showing.set(key, new Set());
    showing.get(key)!.add(loadAgain);
    void load();
    window.addEventListener(listEvent(key), onUpdate);
    window.addEventListener('playground:storage-scope-changed', load);
    window.addEventListener('pageshow', onShow);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      mounted = false;
      showing.get(key)?.delete(loadAgain);
      window.clearTimeout(pause);
      window.removeEventListener(listEvent(key), onUpdate);
      window.removeEventListener('playground:storage-scope-changed', load);
      window.removeEventListener('pageshow', onShow);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [key, listsFrom]);

  return { ...lists, loaded, change };
}

/** Everything as it is saved, except the item somebody is typing in. That stays as it is here. */
function leaveAlone<Item extends SyncIdItem, Binned extends SyncIdItem>(
  id: string, shown: Lists<Item, Binned>, saved: Lists<Item, Binned>
): Lists<Item, Binned> {
  const at = shown.items.findIndex((item) => item.id === id);
  const typed = shown.items[at];
  if (!typed) return saved;
  const place = saved.items.findIndex((item) => item.id === id);
  const items = saved.items.filter((item) => item.id !== id);
  items.splice(place < 0 ? at : place, 0, typed);
  return { items, bin: saved.bin.filter((item) => item.id !== id) };
}

/** Keeps every item that did not change, so that only the others are drawn again. */
function reuse<T extends SyncIdItem>(old: T[], next: T[]): T[] {
  const known = new Map(old.map((item) => [item.id, item]));
  const items = next.map((item) => {
    const same = known.get(item.id);
    return same && sameJson(same, item) ? same : item;
  });
  return items.length === old.length && items.every((item, i) => item === old[i]) ? old : items;
}
