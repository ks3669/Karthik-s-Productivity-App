// The page in the tests has its own localStorage and sessionStorage. Node 25 and newer bring some too, and
// vitest keeps those. Vercel builds with such a Node, so without this the tests would use another storage
// there than on GitHub, and one that they cannot fill up.
const page = (globalThis as { jsdom?: { window: Window } }).jsdom?.window;

if (page) {
  for (const name of ['localStorage', 'sessionStorage'] as const) {
    Object.defineProperty(globalThis, name, { configurable: true, enumerable: true, get: () => page[name] });
  }
}
