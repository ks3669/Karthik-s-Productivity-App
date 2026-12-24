import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { STORAGE_KEYS as K } from './keys';

/**
 * Several tabs of one account type in the same note, and their messages cross in every way they
 * can. The merging and the messages are the real code. The tabs' memory, the channel and the time
 * are made up, so hundreds of runs take a moment.
 */
type Note = { id: string; title: string; html: string; updatedAt: number };
type Tab = Awaited<ReturnType<typeof openTab>>;
const start: Note[] = [
  { id: 'n1', title: 'Plan', html: '<p>Plan</p>', updatedAt: 1 }, { id: 'n2', title: 'Other', html: '<p>Other</p>', updatedAt: 1 }
];
const WORDS = ['apple', 'BREAD', '12345'];
const tabs: Tab[] = [];

vi.mock('./scope', () => ({ getActiveUserScopeId: () => 'ann', onAccountLeft: () => {} }));

async function openTab(me: number) {
  const memory = new Map<string, unknown>();
  /** What the other tabs said and this one has not heard yet, by tab. */
  const inbox: unknown[][] = WORDS.map(() => []);
  const channel = {
    onmessage: (_: { data: unknown }) => {},
    postMessage: (data: unknown) => tabs.forEach((tab) => tab !== tabs[me] && tab.inbox[me].push(structuredClone(data)))
  };
  vi.resetModules();
  vi.doMock('./accountStore', () => ({
    getAccountValue: (_: string, key: string) => structuredClone(memory.get(key)),
    putAccountValue: (_: string, key: string, value: unknown) => void memory.set(key, value),
    changeAccountValue: (_: string, key: string, value: unknown) => Boolean(memory.set(key, value)),
    getUnsent: () => ({}), markUnsent: () => {}
  }));
  vi.stubGlobal('BroadcastChannel', class { constructor() { return channel; } });
  const [lists, messages] = await Promise.all([import('./accountLists'), import('./workspaceTabs')]);
  messages.connectTabs({
    onRows: (uid, _from, rows) => void lists.mergeTabList(uid, K.NOTES, new Map(rows.map((row) => [row.key, row]))),
    onAsked: () => {}, onSaved: () => {}
  });
  const saved = () => memory.get(K.NOTES) as Note[];
  let shown: Note[] = [];
  return {
    inbox, saved, send: messages.sendNow,
    begin() {
      memory.set(K.NOTES, structuredClone(start)).set(K.NOTES_TRASH, []);
      shown = saved();
    },
    hear: (from: number) => { if (inbox[from].length) channel.onmessage({ data: inbox[from].shift() }); },
    /** The page shows what is saved, except the note somebody is typing in. */
    show: () => { shown = saved().map((note) => (note.id === 'n1' ? shown.find(({ id }) => id === 'n1') ?? note : note)); },
    text: () => shown.find(({ id }) => id === 'n1')!.html.slice(3, -4),
    write(text: string, updatedAt: number) {
      const before = shown;
      shown = shown.map((note) => (note.id === 'n1' ? { ...note, html: `<p>${text}</p>`, updatedAt } : note));
      lists.changeAccountList('ann', K.NOTES, { items: before }, { items: shown });
    }
  };
}

/** Made-up numbers that are the same on every run. */
function dice(seed: number) {
  let state = seed * 7919;
  return (sides: number) => {
    state = (state * 1664525 + 1013904223) >>> 0;
    return Math.floor((state / 2 ** 32) * sides);
  };
}

/** Everybody types a word, and now and then deletes a letter. Returns the texts they see in the end. */
function type(roll: (sides: number) => number, writers: Tab[], deletes: boolean): string[] {
  let time = 10;
  const typed = writers.map(() => 0);
  while (typed.some((count, i) => count < WORDS[i].length)) {
    const me = roll(writers.length);
    const [tab, what] = [writers[me], roll(10)];
    if (what < 2) tab.send();
    else if (what < 5) tab.hear(roll(writers.length));
    else if (what < 6) tab.show();
    else if (deletes && typed[me] && !roll(5)) {
      typed[me] -= 1;
      tab.write(tab.text().slice(0, -1), time += 5 + roll(60));
    } else if (typed[me] < WORDS[me].length) {
      typed[me] += 1;
      tab.write(tab.text() + WORDS[me][typed[me] - 1], time += 5 + roll(60));
    }
  }
  for (let i = 0; i < 20; i += 1) {
    writers.forEach((tab) => tab.send());
    writers.forEach((tab) => writers.forEach((_, from) => { while (tab.inbox[from].length) tab.hear(from); }));
  }
  return writers.map((tab) => tab.text());
}

beforeAll(async () => {
  vi.stubGlobal('window', { setTimeout: () => 1, clearTimeout: () => {} });
  for (const me of WORDS.keys()) tabs.push(await openTab(me));
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => tabs.forEach(({ inbox }) => inbox.forEach((list) => list.splice(0))));

/** These take about a second. A busy computer may need longer than the usual limit. */
const BUSY = 60_000;
const textsOf = (tab: Tab) => tab.saved().map(({ html }) => html.slice(3, -4)).sort();

it.each([2, 3])('keeps one note for each text when %i tabs type in the same note', (count) => {
  const writers = tabs.slice(0, count);
  for (let seed = 1; seed <= 200; seed += 1) {
    writers.forEach((tab) => tab.begin());
    const texts = type(dice(seed), writers, false);
    expect(texts).toEqual(WORDS.slice(0, count).map((word) => `Plan${word}`));
    for (const tab of writers) expect(textsOf(tab), `run ${seed}`).toEqual([...texts, 'Other'].sort());
  }
}, BUSY);

it.each([2, 3])('loses no text when somebody also deletes letters in one of %i tabs', (count) => {
  const writers = tabs.slice(0, count);
  for (let seed = 1; seed <= 200; seed += 1) {
    writers.forEach((tab) => tab.begin());
    const texts = type(dice(seed), writers, true);
    for (const tab of writers) {
      expect(textsOf(tab), `run ${seed}`).toEqual(expect.arrayContaining([...texts, 'Other']));
      expect(textsOf(tab), `run ${seed}`).toEqual(textsOf(writers[0]));
    }
  }
}, BUSY);
