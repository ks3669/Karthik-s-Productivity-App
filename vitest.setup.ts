// Ensures window.localStorage & sessionStorage work reliably on Node 24/25 in CI/Vercel
// where Node's native WebStorage experimental getter can leave localStorage undefined.
function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(String(key), String(value));
    }
  };
}

if (typeof window !== 'undefined') {
  let hasWorkingStorage = false;
  try {
    hasWorkingStorage =
      typeof window.localStorage !== 'undefined' &&
      typeof window.localStorage.setItem === 'function';
  } catch {
    hasWorkingStorage = false;
  }

  if (!hasWorkingStorage) {
    const memoryStorage = createMemoryStorage();
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      enumerable: true,
      value: memoryStorage
    });
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      enumerable: true,
      value: memoryStorage
    });
  }
}
