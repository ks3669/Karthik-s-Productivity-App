/** The end of the line for each name, in this tab. */
const last = new Map<string, Promise<unknown>>();

/**
 * Does one piece of work after the other, across all tabs of this browser. Whoever reads something, changes it and
 * saves it again needs that, or two tabs would both begin with the same copy and the later one would win. A browser
 * without locks between tabs still does them one after the other in each tab. Work that waits here for another turn
 * of the same name would wait forever.
 */
export function inTurn<T>(name: string, work: () => Promise<T>): Promise<T> {
  const before = last.get(name) ?? Promise.resolve();
  const mine = before.then(async () => navigator.locks ? await navigator.locks.request(`in-turn:${name}`, work) : await work());
  last.set(name, mine.catch(() => {}));
  return mine;
}
