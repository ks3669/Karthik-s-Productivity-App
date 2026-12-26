import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS as K } from './keys';

/**
 * Several tabs of one account, and their messages cross in every way they can. The merging and the
 * messages are the real code. The tabs' memory, the channel and the time are made up, so hundreds
 * of runs take a moment.
 */
interface Note { id: string; title: string; html: string; updatedAt: number; pinned?: boolean; shareIds?: string[]; deletedAt?: number }
interface Lists { items: Note[]; bin: Note[] }
type Tab = Awaited<ReturnType<typeof openTab>>;
const start: Note[] = [
  { id: 'n1', title: 'Plan', html: '<p>Plan</p>', updatedAt: 1 }, { id: 'n2', title: 'Other', html: '<p>Other</p>', updatedAt: 1 }
];
const WORDS = ['apple', 'BREAD', '12345'];
const tabs: Tab[] = [];

async function openTab(me: number) {
  const memory = new Map<string, unknown>();
  const unsent = new Set<string>();
  /** What the other tabs said and this one has not heard yet, by tab. */
  const inbox: unknown[][] = WORDS.map(() => []);
  const channel = {
    onmessage: (_: { data: unknown }) => {},
    postMessage: (data: unknown) => tabs.forEach((tab) => tab !== tabs[me] && tab.inbox[me].push(structuredClone(data)))
  };
  const forget: (() => void)[] = [];
  vi.resetModules();
  vi.doMock('./scope', () => ({ getActiveUserScopeId: () => 'ann', onAccountLeft: (job: () => void) => forget.push(job) }));
  vi.doMock('./accountStore', () => ({
    getAccountValue: (_: string, key: string) => structuredClone(memory.get(key)),
    putAccountValue: (_: string, key: string, value: unknown) => void memory.set(key, value),
    changeAccountValue: (_: string, key: string, value: unknown) => Boolean(memory.set(key, value) && unsent.add(key)),
    getUnsent: () => Object.fromEntries([...unsent].map((key) => [key, 1])), markUnsent: (_: string, key: string) => void unsent.add(key),
    markUploaded: (_: string, stamps: Record<string, number>) => Object.keys(stamps).forEach((key) => unsent.delete(key))
  }));
  vi.stubGlobal('BroadcastChannel', class { constructor() { return channel; } });
  const [lists, messages, server] = await Promise.all([import('./accountLists'), import('./workspaceTabs'), import('./serverCopy')]);
  const saved = () => memory.get(K.NOTES) as Note[];
  let shown: Note[] = [];
  const current = () => ({ items: saved(), bin: memory.get(K.NOTES_TRASH) as Note[] });
  /** Takes over what is in the cloud, as `localStore.ts` does it. */
  const take = (cloud: Lists, isDownload: boolean) => {
    const news = structuredClone(cloud);
    // The server only sends what this tab has not seen, and a tab that hears it again does nothing.
    if (!knows(news)) lists.joinServerLists('ann', K.NOTES, news, isDownload);
    server.markHeard();
  };
  const knows = (cloud: Lists) => {
    const { items = null, bin = null } = server.serverLists(K.NOTES) ?? {};
    return JSON.stringify([items, bin]) === JSON.stringify([cloud.items, cloud.bin]);
  };
  messages.connectTabs({
    onRows: (uid, _from, rows) => void lists.mergeTabList(uid, K.NOTES, new Map(rows.map((row) => [row.key, row]))),
    onServer: (_uid, [{ value }]) => take(value as Lists, false),
    onMade: server.hearMade, onAsked: () => {}, onSaved: () => {}
  });
  return {
    inbox, saved, send: messages.sendNow, lists: current, tell: () => lists.tellLists(K.NOTES),
    /** Opens the account. The lists are what the server has, so this tab has nothing to upload. */
    begin(cloud: Lists = { items: start, bin: [] }) {
      forget.forEach((job) => job());
      unsent.clear();
      memory.clear();
      take(cloud, true);
      shown = saved();
    },
    change(update: (now: Lists) => Partial<Lists>) {
      const before = current();
      lists.changeAccountList('ann', K.NOTES, before, { ...before, ...update(before) });
    },
    /** Takes over what is in the cloud, and tells the other tabs of it. */
    look(cloud: Lists) {
      take(cloud, true);
      messages.tellServerRows('ann', [{ key: K.NOTES, value: cloud }]);
    },
    /** Uploads the lists that this tab has to. The cloud takes them only from a tab that has seen what is in it. Returns how many. */
    upload(cloud: Lists): number {
      if (!unsent.size) return 0;
      if (!knows(cloud)) this.look(cloud);
      const { items, bin } = structuredClone(current());
      const { size } = unsent;
      if (unsent.has(K.NOTES)) cloud.items = items;
      if (unsent.has(K.NOTES_TRASH)) cloud.bin = bin;
      unsent.clear();
      server.setServerLists(K.NOTES, structuredClone(cloud), current());
      messages.tellServerRows('ann', [{ key: K.NOTES, value: cloud }]);
      return size;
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
  hearEverything(writers);
  return writers.map((tab) => tab.text());
}

function hearEverything(all: Tab[]): void {
  for (let i = 0; i < 20; i += 1) {
    all.forEach((tab) => tab.send());
    all.forEach((tab) => all.forEach((_, from) => { while (tab.inbox[from].length) tab.hear(from); }));
  }
}

beforeAll(async () => {
  vi.stubGlobal('window', { setTimeout: () => 1, clearTimeout: () => {} });
  for (const me of WORDS.keys()) tabs.push(await openTab(me));
});
afterAll(() => vi.unstubAllGlobals());
beforeEach(() => tabs.forEach(({ inbox }) => inbox.forEach((list) => list.splice(0))));

/** These take about a second. A busy computer may need longer than the usual limit. */
const BUSY = 60_000;
/** Every line of every note, because lines of two tabs can be in one note. */
const linesOf = (notes: Note[]) => notes.flatMap(({ html }) => html.slice(3, -4).split('</p><p>')).sort();

it.each([
  [2, 'write in the same note', false], [3, 'write in the same note', false],
  [2, 'also delete letters', true], [3, 'also delete letters', true]
])('loses no text when %i tabs %s', (count, _what, deletes) => {
  const writers = tabs.slice(0, count);
  for (let seed = 1; seed <= 200; seed += 1) {
    writers.forEach((tab) => tab.begin());
    const texts = type(dice(seed), writers, deletes);
    if (!deletes) expect(texts).toEqual(WORDS.slice(0, count).map((word) => `Plan${word}`));
    for (const tab of writers) expect(linesOf(tab.saved()), `run ${seed}`).toEqual(expect.arrayContaining([...texts, 'Other']));
    // Two tabs tell each other everything. A third one can put together what the other two keep apart.
    // Then all of them have the same as soon as each one has sent its work to the server.
    if (count === 2) expect(linesOf(writers[1].saved()), `run ${seed}`).toEqual(linesOf(writers[0].saved()));
    const cloud: Lists = structuredClone({ items: start, bin: [] });
    for (let round = 0; round < 2; round += 1) {
      writers.forEach((tab) => tab.upload(cloud));
      hearEverything(writers);
    }
    expect(linesOf(cloud.items), `run ${seed}`).toEqual(expect.arrayContaining([...texts, 'Other']));
    for (const tab of writers) expect(tab.lists(), `run ${seed}`).toEqual(cloud);
    expect(writers.map((tab) => tab.upload(cloud)), `run ${seed}`).toEqual(writers.map(() => 0));
  }
}, BUSY);

const edit = (id: string, change: Partial<Note>) => ({ items }: Lists) =>
  ({ items: items.map((note) => (note.id === id ? { ...note, ...change } : note)) });

it('makes no extra note of a text that its own tab has replaced, although the other tab still has it', () => {
  const [writer, other] = tabs;
  writer.begin();
  other.begin();
  writer.change(edit('n1', { html: '<p>First</p>', updatedAt: 10 }));
  writer.send();
  other.hear(0);
  // Now both do something, and neither has heard of it when the message of the other one comes.
  other.change(edit('n2', { title: 'New name', updatedAt: 11 }));
  writer.change(edit('n1', { html: '<p>Second</p>', updatedAt: 12 }));
  hearEverything([writer, other]);
  for (const tab of [writer, other]) expect(tab.saved().map(({ title, html }) => [title, html])).toEqual([['Plan', '<p>Second</p>'], ['New name', '<p>Other</p>']]);
});

describe('two tabs that write in one note in turns, while there is news from a phone', () => {
  const news = (html: string, updatedAt: number) => ({ items: [{ ...start[0], html, updatedAt }, start[1]], bin: [] });
  const write = (tab: Tab, html: string, updatedAt: number) => {
    tab.change(edit('n1', { html, updatedAt }));
    tab.send();
  };
  it.each<[string, (one: Tab, two: Tab) => void, string]>([
    ['the second tab has not heard any of it', (one, two) => {
      write(two, '<p>Plan a b</p>', 20);
      one.hear(1);
      one.look(news('<p>Plan</p><p>From the phone</p>', 15));
      write(two, '<p>Plan a b c</p>', 30);
    }, '<p>Plan a b c</p><p>From the phone</p>'],
    ['the second tab has only heard the first half of it', (one, two) => {
      one.look(news('<p>Plan</p><p>From the phone</p>', 15));
      two.hear(0);
      one.look(news('<p>Plan</p><p>From the phone</p><p>And more</p>', 16));
      write(two, '<p>Plan a b c</p><p>From the phone</p>', 30);
    }, '<p>Plan a b c</p><p>From the phone</p><p>And more</p>']
  ])('knows that nothing happened at the same moment, and makes no extra note: %s', (_name, act, html) => {
    const [one, two] = tabs;
    [one, two].forEach((tab) => tab.begin());
    write(one, '<p>Plan a</p>', 10);
    two.hear(0);
    act(one, two);
    one.hear(1);
    expect(one.saved().map((note) => [note.title, note.html])).toEqual([['Plan', html], ['Other', '<p>Other</p>']]);
  });
});

describe('a hidden tab that has not downloaded what a phone did', () => {
  const [plan, other] = start;
  const newest = { ...plan, html: '<p>Plan, and words from the phone</p>', updatedAt: 50, pinned: true, shareIds: ['s'] };
  const inTwoSteps = (tab: Tab, ...steps: ((now: Lists) => Partial<Lists>)[]) => steps.forEach((step) => tab.change(step));
  const discard = ({ items, bin }: Lists) =>
    ({ items: items.filter(({ id }) => id !== 'n1'), bin: [{ ...items.find(({ id }) => id === 'n1')!, deletedAt: 90 }, ...bin] });
  const putBack = ({ items, bin: [{ deletedAt: _d, ...note }] }: Lists) => ({ items: [{ ...note, updatedAt: 95 }, ...items], bin: [] });
  const actions: [string, (tab: Tab) => void][] = [
    ['pins the note', (tab) => tab.change(({ items }) => edit('n1', { pinned: !items[0].pinned })({ items, bin: [] }))],
    ['renames the note', (tab) => tab.change(edit('n1', { title: 'New name', updatedAt: 90 }))],
    ['deletes the note', (tab) => tab.change(discard)],
    ['deletes the note and puts it back', (tab) => inTwoSteps(tab, discard, putBack)],
    ['changes another note', (tab) => tab.change(edit('n2', { title: 'New name', updatedAt: 90 }))]
  ];

  it.each(actions)('shows the same as the tab in front when somebody %s there, and uploads nothing', (_name, act) => {
    const [front, hidden] = tabs;
    front.begin({ items: [newest, other], bin: [] });
    hidden.begin();
    act(front);
    const shown = structuredClone(front.lists());
    hearEverything([front, hidden]);
    expect(front.lists()).toEqual(shown);
    expect(hidden.lists()).toEqual(shown);
    expect(hidden.upload({ ...shown })).toBe(0);
  });

  it.each(actions)('keeps what the phone did when somebody %s in the hidden tab', (_name, act) => {
    const [front, hidden] = tabs;
    front.begin({ items: [newest, other], bin: [] });
    hidden.begin();
    const cloud = structuredClone(front.lists());
    act(hidden);
    // It uploads what it knows now, so the tab in front has to follow with what it knows better.
    hidden.upload(cloud);
    hearEverything([front, hidden]);
    front.upload(cloud);
    for (const { items, bin } of [front.lists(), hidden.lists(), cloud]) {
      expect([...items, ...bin].find(({ id }) => id === 'n1')).toMatchObject({ html: newest.html, pinned: true, shareIds: ['s'] });
      expect(items.length + bin.length).toBe(2);
    }
  });

  it('has the words of both in one note when somebody writes in the hidden tab', () => {
    const [front, hidden] = tabs;
    front.begin({ items: [newest, other], bin: [] });
    hidden.begin();
    hidden.change(edit('n1', { html: '<p>Written in the hidden tab</p>', updatedAt: 90 }));
    hearEverything([front, hidden]);
    for (const tab of [front, hidden]) {
      expect(tab.saved().map(({ title, html }) => [title, html])).toEqual([
        ['Plan', `${newest.html}<p>Written in the hidden tab</p>`], ['Other', other.html]
      ]);
    }
  });

  it('has a new word of the hidden tab once, although both tabs put it together with the words from the phone', () => {
    const [front, hidden] = tabs;
    front.begin({ items: [newest, other], bin: [] });
    hidden.begin();
    hidden.change(edit('n1', { html: '<p>Plan again</p>', updatedAt: 90 }));
    hearEverything([front, hidden]);
    for (const tab of [front, hidden]) expect(tab.saved()[0].html).toBe('<p>Plan again, and words from the phone</p>');
  });

  it.each<[string, (now: Lists) => Partial<Lists>, string]>([
    ['writes in both', edit('n1', { html: '<p>Written in front</p>', updatedAt: 90 }), 'Written in front'],
    ['writes in the hidden one and deletes the note in the other', discard, 'Plan, and words from the phone']
  ])('shows the same in both tabs when somebody %s at the same moment', (_name, act, text) => {
    const [front, hidden] = tabs;
    front.begin({ items: [newest, other], bin: [] });
    hidden.begin();
    hidden.change(edit('n1', { html: '<p>Written in the hidden tab</p>', updatedAt: 80 }));
    front.change(act);
    hearEverything([front, hidden]);
    expect(front.lists()).toEqual(hidden.lists());
    const all = Object.values(front.lists()).flat();
    const lines = linesOf(all);
    expect(lines).toEqual(expect.arrayContaining([text, 'Written in the hidden tab', 'Other']));
    expect(new Set(lines).size, 'a line is there twice').toBe(lines.length);
    expect(all.find(({ id }) => id === 'n1')).toMatchObject({ pinned: true, shareIds: ['s'] });
  });

  it('does not bring back a note that the phone deleted', () => {
    const [front, hidden] = tabs;
    const bin = [{ ...plan, deletedAt: 60 }];
    front.begin({ items: [other], bin });
    hidden.begin();
    front.change(edit('n2', { title: 'New name', updatedAt: 90 }));
    hearEverything([front, hidden]);
    for (const tab of [front, hidden]) expect(tab.lists()).toEqual({ items: [{ ...other, title: 'New name', updatedAt: 90 }], bin });
    expect(hidden.upload({ items: [], bin })).toBe(0);
  });

  it.each<[string, string, (front: Tab, hidden: Tab) => void]>([
    ['the list, because the change is later than the deletion', 'items',
      (_, hidden) => hidden.change(edit('n1', { title: 'New name', updatedAt: 90 }))],
    ['the list, also when the tab in front does something else', 'items', (front, hidden) => {
      hidden.change(edit('n1', { title: 'New name', updatedAt: 90 }));
      front.change(edit('n2', { title: 'Something else', updatedAt: 91 }));
    }],
    ['the bin, because a pin has no time', 'bin', (front, hidden) => {
      front.change(edit('n2', { title: 'Something else', updatedAt: 90 }));
      hidden.change(edit('n1', { pinned: true }));
    }]
  ])('has a note that the phone deleted and the hidden tab changed only once, in %s, and in the cloud too', (_name, part, act) => {
    const [front, hidden] = tabs;
    const { pinned: _p, shareIds: _s, ...words } = newest;
    const cloud = { items: [other], bin: [{ ...words, deletedAt: 60 }] };
    front.begin(cloud);
    hidden.begin();
    act(front, hidden);
    hearEverything([front, hidden]);
    // Whoever uploads last.
    hidden.upload(cloud);
    front.upload(cloud);
    for (const lists of [front.lists(), hidden.lists(), cloud]) {
      expect(Object.entries(lists).flatMap(([name, list]) => list.filter(({ id }) => id.startsWith('n1')).map(({ html }) => [name, html])))
        .toEqual([[part, newest.html]]);
      expect(lists).toEqual(front.lists());
    }
  });
});

describe('a phone that saves its old lists over a note that a tab just deleted', () => {
  const third = { ...start[1], id: 'n3' };
  const lists = { items: [...start, third], bin: [] };
  const discard = ({ items: [note, ...items], bin }: Lists) => ({ items, bin: [{ ...note, deletedAt: 60 }, ...bin] });
  const write = edit('n2', { html: '<p>Other, and more</p>', updatedAt: 90 });
  const placesIn = ({ items, bin }: Lists) => [items, bin].map((list) => list.map(({ id }) => id).sort());
  let one: Tab, two: Tab, cloud: Lists;
  beforeEach(() => {
    [one, two] = tabs;
    [one, two].forEach((tab) => tab.begin(lists));
    cloud = structuredClone(lists);
    one.change(discard);
    one.upload(cloud);
    hearEverything([one, two]);
    // The phone deletes something too, and uploads its list and its bin. Both are without the first change.
    cloud = { items: [...start], bin: [{ ...third, deletedAt: 70 }] };
  });

  it.each<[string, () => void]>([
    ['the other tab', () => { two.look(cloud); two.change(write); }],
    ['the other tab, just before it hears from the server', () => { two.change(write); two.look(cloud); }],
    ['the tab that deleted the note', () => { one.look(cloud); one.change(write); }],
    ['the tab that deleted the note, after the other tab was in front', () => { two.look(cloud); one.look(cloud); one.change(write); }],
    ['the tab that deleted the note, and only the other tab heard from the server', () => { two.look(cloud); one.change(write); }],
    // For a tab that was just opened, the others say what they know. All tabs hear that.
    ['the tab that deleted the note, after a third one was opened', () => { two.look(cloud); two.tell(); hearEverything([one, two]); one.change(write); }]
  ])('leaves the note in the bin when somebody writes in %s', (_name, act) => {
    act();
    [one, two].forEach((tab) => tab.upload(cloud));
    hearEverything([one, two]);
    [one, two].forEach((tab) => tab.upload(cloud));
    for (const saved of [cloud, one.lists(), two.lists()]) expect(placesIn(saved)).toEqual([['n2'], ['n1', 'n3']]);
  });

  it('is put right once, and then nobody uploads anything, so two devices never go on forever', () => {
    [one, two, one, two].forEach((tab) => tab.look(cloud));
    // A tab can also say what it knows without a change, for one that was just opened.
    const [,, third] = tabs;
    third.inbox.forEach((list) => list.splice(0));
    third.begin(two.lists());
    third.tell();
    hearEverything(tabs);
    expect(tabs.map((tab) => tab.upload(cloud))).toEqual([2, 0, 0]);
    expect(placesIn(cloud)).toEqual([['n2'], ['n1', 'n3']]);
    hearEverything(tabs);
    tabs.forEach((tab) => tab.look(cloud));
    hearEverything(tabs);
    expect(tabs.map((tab) => tab.upload(cloud))).toEqual([0, 0, 0]);
  });

  it('does not upload a bin again that only the other tab has not heard of', () => {
    two.begin(cloud);
    one.begin({ ...cloud, bin: [] });
    one.change(write);
    hearEverything([one, two]);
    expect(placesIn(one.lists())).toEqual([['n1', 'n2'], ['n3']]);
    expect([one, two].map((tab) => tab.upload(cloud))).toEqual([1, 0]);
  });

  it.each<[string, () => void]>([
    ['once the server has everything', () => { cloud = structuredClone(two.lists()); two.look(cloud); }],
    ['after signing out and in again', () => two.begin(cloud)]
  ])('uploads only what was changed %s', (_name, act) => {
    two.look(cloud);
    act();
    two.change(write);
    expect(two.upload(cloud)).toBe(1);
  });
});

describe('a note whose time is in the future, because a clock was wrong once', () => {
  const [plan, other] = start;
  const early = { ...plan, updatedAt: 5000 };
  const inList = { items: [early, other], bin: [] };
  const inBin = { items: [other], bin: [{ ...early, deletedAt: 60 }] };
  const discard = ({ items }: Lists) => ({ items: items.filter(({ id }) => id !== 'n1'), bin: [{ ...items[0], deletedAt: 90 }] });

  it.each<[string, Lists, Lists, ((tab: Tab) => void) | undefined]>([
    ['the phone deleted it, and one tab does not know', inBin, inList, undefined],
    ['one tab deletes it, and the other does not know a pin of the phone', { items: [{ ...early, pinned: true, shareIds: ['s'] }, other], bin: [] }, inList,
      (tab) => tab.change(discard)]
  ])('is in the bin everywhere when %s, and both change something else', (_name, first, second, act) => {
    for (const lastToUpload of [0, 1]) {
      const [one, two] = tabs;
      one.begin(first);
      two.begin(second);
      const cloud = structuredClone(first);
      act?.(one);
      one.change(edit('n2', { title: 'New name', updatedAt: 91 }));
      two.change(edit('n2', { pinned: true }));
      hearEverything([one, two]);
      [tabs[1 - lastToUpload], tabs[lastToUpload]].forEach((tab) => tab.upload(cloud));
      for (const { items, bin } of [one.lists(), two.lists(), cloud]) {
        expect([items, bin].map((list) => list.map(({ id }) => id))).toEqual([['n2'], ['n1']]);
      }
    }
  });
});

describe('a pin from the phone', () => {
  let one: Tab, two: Tab;
  const HOUR = 3_600_000;
  const pass = (time: number, clockIsSetBack = 0) => {
    vi.setSystemTime(Date.now() - clockIsSetBack);
    vi.advanceTimersByTime(time);
  };
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date', 'performance'] });
    [one, two] = tabs;
    [one, two].forEach((tab) => tab.begin());
    one.change(edit('n1', { title: 'New name', updatedAt: 10 }));
    hearEverything([one, two]);
  });
  afterEach(() => void vi.useRealTimers());

  it.each([
    ['at once', () => {}],
    ['after half a minute', () => pass(31_000)],
    ['after half a minute in which somebody set the clock back', () => pass(31_000, HOUR)],
    // While a Mac or a phone sleeps, `performance.now()` stands still.
    ['after a night in which the computer slept', () => vi.setSystemTime(Date.now() + 8 * HOUR)]
  ])('counts %s when it comes from the server', (_name, wait) => {
    wait();
    const pinned = { ...two.lists(), items: two.saved().map((item) => ({ ...item, pinned: true })) };
    two.look(pinned);
    // Also for a tab that was just opened, and has not heard of any change.
    tabs[2].begin(pinned);
    for (const tab of [two, tabs[2]]) expect(tab.saved().map(({ title, pinned: isPinned }) => [title, isPinned])).toEqual([['New name', true], ['Other', true]]);
  });

  it('does not come back when a tab has just taken it away, and the server does not know that yet', () => {
    const pinned = { items: start.map((item) => ({ ...item, pinned: true })), bin: [] };
    [one, two].forEach((tab) => tab.begin(pinned));
    one.change(edit('n1', { pinned: undefined }));
    hearEverything([one, two]);
    two.look({ ...pinned, items: [pinned.items[0], { ...pinned.items[1], title: 'From the phone', updatedAt: 11 }] });
    hearEverything([one, two]);
    for (const tab of [one, two]) expect(tab.saved().map(({ title, pinned: isPinned }) => [title, isPinned])).toEqual([['Plan', undefined], ['From the phone', true]]);
  });

  it.each([['', 0], [', also when somebody set the clock back', HOUR]])(
    'is taken over from another tab as it is, because that tab must have heard everything%s', (_name, clockIsSetBack) => {
      pass(2000, clockIsSetBack);
      two.begin({ items: one.saved().map((item) => ({ ...item, pinned: item.id === 'n1' })), bin: [] });
      two.change(edit('n2', { title: 'Another name', updatedAt: 20 }));
      one.upload({ items: [], bin: [] });
      hearEverything([one, two]);
      expect(one.saved()[0]).toEqual({ ...start[0], title: 'New name', updatedAt: 10, pinned: true });
      expect(one.upload({ items: [], bin: [] })).toBe(0);
    }
  );
});

it.each([['empty', []], ['not empty', [{ ...start[1], id: 'n3', deletedAt: 5 }]]])(
  'keeps the words of one tab when the other one deletes the note for good at the same moment, and the bin was %s', (_name, bin) => {
    const [writer, other] = tabs;
    [writer, other].forEach((tab) => tab.begin({ items: start, bin }));
    writer.change(edit('n1', { html: '<p>New words</p>', updatedAt: 10 }));
    other.change(({ items: [note, ...items] }) => ({ items, bin: [{ ...note, deletedAt: 20 }, ...bin] }));
    other.change(() => ({ bin: [{ id: 'n1', title: 'Plan', deletedAt: 20, purged: true, purgedAt: 30 } as never, ...bin] }));
    hearEverything([writer, other]);
    for (const tab of [writer, other]) expect(Object.values(tab.lists()).flat().map(({ html }) => html)).toContain('<p>New words</p>');
    expect(other.lists()).toEqual(writer.lists());
  }
);
