/**
 * Only for tests: the large store of the browser (IndexedDB), which test pages do not have. What it holds lies in `large`,
 * so a test can look at it, and tabs that are opened with the same one share it. It needs `IDBKeyRange` from the test
 * only where a whole range of names is read or deleted. While `large.isFull` is set nothing can be saved, as on a full device.
 */
export class Large extends Map<string, unknown> {
  isFull = false;
  /** Every name that was saved, in order. */
  readonly saves: string[] = [];
}

interface Range { from: string; to: string }
type What = string | Range;

export function pretendDatabase(large: Large) {
  const isIn = (name: string, what: What) => (typeof what === 'string' ? name === what : name >= what.from && name <= what.to);
  const names = (what?: What) => [...large.keys()].filter((name) => !what || isIn(name, what));
  // A real one also takes a moment for each step, and other tabs go on meanwhile.
  const moment = () => new Promise((resolve) => { setTimeout(resolve); });
  const full = () => {
    if (large.isFull) throw new DOMException('The device is full.', 'QuotaExceededError');
  };
  const put = (value: unknown, name: string) => {
    large.saves.push(name);
    large.set(name, structuredClone(value));
  };
  const remove = (what: What) => names(what).forEach((name) => large.delete(name));
  const db = {
    get: async (_: string, name: string) => {
      await moment();
      return structuredClone(large.get(name));
    },
    put: async (_: string, value: unknown, name: string) => {
      await moment();
      full();
      put(value, name);
    },
    delete: async (_: string, what: What) => {
      await moment();
      remove(what);
    },
    getAllKeys: async (_: string, what?: What) => names(what),
    /** All of it happens in one step at the end, or nothing does. */
    transaction: () => {
      const steps: Array<() => void> = [];
      const done = moment().then(() => {
        if (steps.length) full();
        steps.forEach((step) => step());
      });
      return {
        done,
        store: {
          get: async (name: string) => structuredClone(large.get(name)),
          put: (value: unknown, name: string) => { steps.push(() => put(value, name)); return done; },
          delete: (what: What) => { steps.push(() => remove(what)); return done; }
        }
      };
    }
  };
  return { STORE_NAME: 'kv', getDb: async () => db };
}
