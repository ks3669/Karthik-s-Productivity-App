// @vitest-environment jsdom
import { AsyncLocalStorage } from 'node:async_hooks';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BIN_OF, STORAGE_KEYS as K } from './keys';
import { ServerRows, Signals } from './pretendServer';

/**
 * Devices of one person that work at the same time. Each one loads the app's storage code again,
 * and hears of the others only through the server, which is a pretend one. Nobody looks at the
 * server unless the test says so, because an open app asks it only once a minute.
 */
const ANN = 'aaaaaaaa-0000-4000-8000-000000000001';
interface Note { id: string; title: string; html: string; updatedAt: number; pinned?: boolean; deletedAt?: number; purged?: boolean; purgedAt?: number }
interface Lists { items: Note[]; bin: Note[] }
type Device = Awaited<ReturnType<typeof open>>;

let server: ServerRows;
/** What goes wrong on the way: nothing gets there, or it gets there and the answer is lost. */
const network = { isDown: false, losesAnswers: false, before: undefined as (() => unknown) | undefined };
const saves = () => vi.mocked(fetch).mock.calls.filter(([url, init]) => String(url).includes('playground_kv') && init?.method);
const downloads = () => vi.mocked(fetch).mock.calls.filter(([url, init]) => String(url).includes('playground_kv') && !init?.method);
const signOut: (() => void)[] = [];
const held: { name: string }[] = [];
/** Pages that are gone, with the device they were on. All devices share one storage here, but nobody finds what is on another one. */
const closed: { name: string; device: string }[] = [];
/** The device that is doing something. */
const at = new AsyncLocalStorage<string>();
const RealChannel = globalThis.BroadcastChannel;

const note = (id: string, updatedAt = 1, more: Partial<Note> = {}): Note =>
  ({ id, title: id, html: `<p>${id}</p>`, updatedAt, ...more });
const idsOf = (list: { id: string }[]) => list.map(({ id }) => id);

/** Two of these with the same name are two tabs in one browser. */
async function open(name: string) {
  const device = await at.run(name, () => openPage(name));
  const there = (work: unknown) => (typeof work === 'function' ? (...all: unknown[]) => at.run(name, () => work(...all)) : work);
  return Object.fromEntries(Object.entries(device).map(([key, value]) => [key, there(value)])) as typeof device;
}

async function openPage(name: string) {
  const channels: BroadcastChannel[] = [];
  vi.stubGlobal('BroadcastChannel', class extends RealChannel {
    constructor(channel: string) {
      super(name + channel);
      channels.push(this);
    }
  });
  const locks = held.length;
  vi.resetModules();
  const [store, scope, trash, { isAccountLoaded }] = await Promise.all([
    import('./localStore'), import('./scope'), import('./trashSync'), import('./accountStore')
  ]);
  const lock = held[locks];
  scope.setActiveUserScopeId(ANN);
  signOut.push(() => scope.setActiveUserScopeId(null));
  await store.syncUserWorkspaceNow(ANN, { fullRefresh: true });
  const lists = async (): Promise<Lists> => ({
    items: await store.localStore.get<Note[]>(K.NOTES, []), bin: await store.localStore.get<Note[]>(K.NOTES_TRASH, [])
  });
  return {
    ...store, ...trash, lists, isAccountLoaded,
    /** Somebody changes something. The app sends it a moment later. */
    async change(update: (shown: Lists) => Partial<Lists>) {
      const before = await lists();
      await store.localStore.change(K.NOTES, before, { ...before, ...update(before) });
    },
    send: () => store.flushPendingUserSync(),
    look: () => store.syncUserWorkspaceNow(ANN),
    /** The page is gone, for example because the phone needs the room. What it could not send is still in the browser. */
    close() {
      closed.push({ ...held.splice(held.indexOf(lock), 1)[0], device: name });
      channels.forEach((channel) => channel.close());
      scope.setActiveUserScopeId(null);
    }
  };
}

const add = (id: string, updatedAt: number) => ({ items }: Lists) => ({ items: [note(id, updatedAt), ...items] });
const edit = (id: string, more: Partial<Note>) => ({ items }: Lists) =>
  ({ items: items.map((item) => (item.id === id ? { ...item, ...more } : item)) });
const discard = (id: string, deletedAt: number) => ({ items, bin }: Lists) =>
  ({ items: items.filter((item) => item.id !== id), bin: [{ ...items.find((item) => item.id === id)!, deletedAt }, ...bin] });
const putBack = (id: string, updatedAt: number) => ({ items, bin }: Lists) => {
  const { deletedAt: _, ...item } = bin.find((one) => one.id === id)!;
  return { items: [{ ...item, updatedAt }, ...items], bin: bin.filter((one) => one.id !== id) };
};

const onServer = () => ({ items: (server.get(K.NOTES) ?? []) as Note[], bin: (server.get(K.NOTES_TRASH) ?? []) as Note[] });
/** A moment in which nobody does anything, so that the messages between tabs arrive. */
const pause = async (ms = 120) => {
  for (let step = 0; step < 4; step += 1) await new Promise((resolve) => setTimeout(resolve, ms / 4));
};

/** Everybody looks once more. Then all have the same as the server, and it stays that way. */
async function inTheEnd(...devices: Device[]): Promise<Lists> {
  for (const device of [...devices, ...devices]) await device.look();
  const lists = structuredClone(onServer());
  const count = saves().length;
  for (const device of devices) {
    await device.look();
    expect(await device.lists()).toEqual(lists);
  }
  expect(saves()).toHaveLength(count);
  expect(onServer()).toEqual(lists);
  return lists;
}

beforeEach(() => {
  localStorage.clear();
  held.length = closed.length = 0;
  server = new ServerRows();
  Object.assign(network, { isDown: false, losesAnswers: false, before: undefined });
  const key = btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))));
  localStorage.setItem('karthik_playground_supabase_session_v1', JSON.stringify({
    access_token: 'made-up', refresh_token: 'made-up', expires_at: Date.now() / 1000 + 3600, user: { id: ANN, email: 'test@example.invalid' }
  }));
  // Nobody takes the work of another open device for something that a closed tab left behind.
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { locks: {
    request: async (name: string) => { held.push({ name }); },
    query: async () => ({ held: [...held, ...closed.filter(({ device }) => device !== at.getStore())] })
  } }));
  vi.stubEnv('VITE_SUPABASE_URL', 'https://mock.supabase.co');
  vi.stubEnv('VITE_SUPABASE_ANON_KEY', 'mock');
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
    if (network.isDown) throw new TypeError('offline');
    if (String(url).endsWith('/rpc/account_device_key')) return Response.json(key);
    const { before } = network;
    network.before = undefined;
    await before?.();
    const answer = server.answer(String(url), init);
    if (network.losesAnswers && init?.method) throw new TypeError('no answer');
    return answer;
  });
});
afterEach(() => {
  signOut.splice(0).forEach((leave) => leave());
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('devices that add things at the same time', () => {
  it.each([2, 3])('%i of them have all 24 in the end', async (count) => {
    server.set(K.NOTES, [note('start')]);
    const devices: Device[] = [];
    for (let i = 0; i < count; i += 1) devices.push(await open(`device ${i}`));
    for (let i = 0; i < 24; i += 1) {
      const device = devices[i % count];
      await device.change(add(`thing ${i}`, 100 + i));
      expect(await device.send()).toBe(true);
    }
    const { items } = await inTheEnd(...devices);
    expect(idsOf(items).sort()).toEqual(['start', ...Array.from({ length: 24 }, (_, i) => `thing ${i}`)].sort());
  });

  it('has everything when both send in the same moment', async () => {
    const [phone, computer] = [await open('phone'), await open('computer')];
    for (let i = 0; i < 6; i += 1) {
      await Promise.all([phone.change(add(`phone ${i}`, 100 + i)), computer.change(add(`computer ${i}`, 100 + i))]);
      expect(await Promise.all([phone.send(), computer.send()])).toEqual([true, true]);
    }
    expect((await inTheEnd(phone, computer)).items).toHaveLength(12);
  });

  it('has everything when one of them has no network every other time', async () => {
    const [phone, computer] = [await open('phone'), await open('computer')];
    for (let i = 0; i < 12; i += 1) {
      await computer.change(add(`computer ${i}`, 100 + i));
      await computer.send();
      await phone.change(add(`phone ${i}`, 100 + i));
      network.isDown = i % 2 === 0;
      expect(await phone.send()).toBe(!network.isDown);
      network.isDown = false;
    }
    expect((await inTheEnd(phone, computer)).items).toHaveLength(24);
  });

  it('has everything when the server gets it but the answers are lost', async () => {
    const [phone, computer] = [await open('phone'), await open('computer')];
    await phone.change(add('first', 10));
    network.losesAnswers = true;
    expect(await phone.send()).toBe(false);
    network.losesAnswers = false;
    // Somebody goes on writing on the phone, before it hears from the server again.
    await phone.change(edit('first', { html: '<p>Quite different words</p>', updatedAt: 20 }));
    await computer.change(add('second', 15));
    await computer.send();
    const { items } = await inTheEnd(phone, computer);
    expect(items.map(({ html }) => html).sort()).toEqual(['<p>Quite different words</p>', '<p>second</p>']);
  });
});

describe('what two devices do to the things they both have', () => {
  let phone: Device, computer: Device;
  beforeEach(async () => {
    server.set(K.NOTES, [note('one'), note('two'), note('three')]).set(K.NOTES_TRASH, [note('old', 1, { deletedAt: 5 })]);
    [phone, computer] = [await open('phone'), await open('computer')];
  });
  const both = async (first: () => Promise<unknown>, second: () => Promise<unknown>) => {
    await first();
    await phone.send();
    await second();
    await computer.send();
    return inTheEnd(phone, computer);
  };

  it('keeps a deletion', async () => {
    const { items, bin } = await both(() => phone.change(discard('one', 20)), () => computer.change(add('new', 30)));
    expect([idsOf(items), idsOf(bin)]).toEqual([['new', 'two', 'three'], ['one', 'old']]);
  });

  it('keeps a deletion for good', async () => {
    const forGood = { id: 'old', activeKey: K.NOTES, trashKey: BIN_OF[K.NOTES] } as const;
    const { items, bin } = await both(async () => {
      expect(await phone.executeConfirmedPermanentDelete(forGood)).toMatchObject({ status: 'ok' });
    }, () => computer.change(discard('one', 20)));
    expect([idsOf(items), bin.map(({ id, purged }) => [id, purged])]).toEqual([['two', 'three'], [['one', undefined], ['old', true]]]);
  });

  it('keeps something that was put back', async () => {
    const { items, bin } = await both(() => phone.change(putBack('old', 20)), () => computer.change(discard('one', 30)));
    expect([idsOf(items), idsOf(bin)]).toEqual([['old', 'two', 'three'], ['one']]);
  });

  it('keeps an order that somebody made by hand, and a pin', async () => {
    const { items } = await both(async () => {
      await phone.change(({ items: [one, two, three] }) => ({ items: [three, one, two] }));
      await phone.change(edit('two', { pinned: true }));
    }, () => computer.change(add('new', 30)));
    expect(items.map(({ id, pinned }) => [id, pinned])).toEqual([['new', undefined], ['three', undefined], ['one', undefined], ['two', true]]);
  });

  it('takes a pin away again when the other device does that', async () => {
    await both(() => phone.change(edit('two', { pinned: true })), () => computer.change(add('new', 30)));
    const { items } = await both(() => computer.change(edit('two', { pinned: false })), () => phone.change(add('newer', 40)));
    expect(items.find(({ id }) => id === 'two')).toMatchObject({ pinned: false });
  });

  it('keeps two different changes of one thing', async () => {
    const { items } = await both(
      () => phone.change(edit('one', { title: 'New title', updatedAt: 20 })), () => computer.change(edit('one', { html: '<p>New words</p>', updatedAt: 30 }))
    );
    expect(items.map(({ title, html }) => [title, html])).toEqual([['New title', '<p>New words</p>'], ['two', '<p>two</p>'], ['three', '<p>three</p>']]);
  });

  it('has the words of both when somebody wrote in one note on both, and a third device adds no more', async () => {
    const tablet = await open('tablet');
    await both(
      () => phone.change(edit('one', { html: '<p>From the phone</p>', updatedAt: 20 })), () => computer.change(edit('one', { html: '<p>From the computer</p>', updatedAt: 30 }))
    );
    const { items } = await inTheEnd(tablet, phone, computer);
    expect(items.map(({ title, html }) => [title, html])).toEqual([
      ['one', '<p>From the phone</p><p>From the computer</p>'], ['two', '<p>two</p>'], ['three', '<p>three</p>']
    ]);
  });

  it('counts the later one when one device deletes something and the other changes it', async () => {
    const { items, bin } = await both(
      async () => {
        await phone.change(discard('one', 20));
        await phone.change(edit('two', { title: 'Changed before', updatedAt: 25 }));
      },
      async () => {
        await computer.change(edit('one', { title: 'Changed after', updatedAt: 30 }));
        await computer.change(discard('two', 40));
      }
    );
    expect([items.map(({ title }) => title), bin.map(({ title }) => title)]).toEqual([['Changed after', 'three'], ['Changed before', 'old']]);
  });

  it('knows its own words again when only the answer was lost', async () => {
    await phone.change(edit('one', { html: '<p>First words</p>', updatedAt: 20 }));
    network.losesAnswers = true;
    expect(await phone.send()).toBe(false);
    network.losesAnswers = false;
    await phone.change(edit('one', { html: '<p>Something else</p>', updatedAt: 30 }));
    const { items } = await inTheEnd(phone, computer);
    expect(items.map(({ html }) => html)).toEqual(['<p>Something else</p>', '<p>two</p>', '<p>three</p>']);
  });

  it('has a thing that moves in the list or in the bin at every moment, also when the network goes away in between', async () => {
    const places = () => Object.values(onServer()).flat().filter(({ id }) => id === 'one' || id === 'old').length;
    for (const change of [discard('one', 20), putBack('old', 30)]) {
      await phone.change(change);
      let count = 0;
      vi.mocked(fetch).mockImplementationOnce(async (url, init) => {
        const answer = server.answer(String(url), init);
        count = places();
        network.isDown = true;
        return answer;
      });
      expect(await phone.send()).toBe(false);
      expect(count).toBeGreaterThanOrEqual(2);
      network.isDown = false;
      // Meanwhile the other device sees it once.
      await computer.look();
      expect(Object.values(await computer.lists()).flat().filter(({ id }) => id === 'one' || id === 'old')).toHaveLength(2);
    }
    const { items, bin } = await inTheEnd(phone, computer);
    expect([idsOf(items), idsOf(bin)]).toEqual([['old', 'two', 'three'], ['one']]);
  });

  it.each([1, 2, 3])('has everything when one thing goes and one comes back, and the network ends after %i requests', async (count) => {
    await phone.change(discard('one', 20));
    await phone.change(putBack('old', 30));
    const real = vi.mocked(fetch).getMockImplementation()!;
    let left = count;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method && String(url).includes('playground_kv') && (left -= 1) < 0) throw new TypeError('offline');
      return real(url, init);
    });
    await phone.send();
    vi.mocked(fetch).mockImplementation(real);
    const there = onServer();
    expect(new Set(idsOf([...there.items, ...there.bin]))).toEqual(new Set(['one', 'two', 'three', 'old']));
    // Each of them is in the later place for everybody else, also when the phone never comes back.
    const tablet = await open('tablet');
    const { items, bin } = await inTheEnd(computer, tablet);
    const isDone = count > 1;
    expect(idsOf(bin)).toContain('one');
    expect(idsOf(isDone ? items : bin)).toContain('old');
    expect([...items, ...bin]).toHaveLength(4);
    const last = await inTheEnd(phone, computer, tablet);
    expect([idsOf(last.items), idsOf(last.bin)]).toEqual([['old', 'two', 'three'], ['one']]);
  });

  it.each(['the list', 'the bin'])('has everything when a page closes at once, and only %s gets there', async (arrives) => {
    await phone.change(discard('one', 20));
    await phone.change(putBack('old', 30));
    const real = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      const isBin = `${url}${init?.body}`.includes(K.NOTES_TRASH);
      if (init?.method && String(url).includes('playground_kv') && isBin !== (arrives === 'the bin')) throw new TypeError('closed');
      return real(url, init);
    });
    await phone.flushPendingUserSync({ keepalive: true });
    vi.mocked(fetch).mockImplementation(real);
    const there = onServer();
    expect(new Set(idsOf([...there.items, ...there.bin]))).toEqual(new Set(['one', 'two', 'three', 'old']));
    const { items, bin } = await inTheEnd(phone, computer);
    expect([idsOf(items), idsOf(bin)]).toEqual([['old', 'two', 'three'], ['one']]);
  });

  it('does not bring back the words of a note that was deleted for good, when only the bin has got there', async () => {
    await phone.look();
    const words = { html: '<p>Written last</p>', updatedAt: 9 };
    server.set(K.NOTES, onServer().items.map((item) => (item.id === 'one' ? { ...item, ...words } : item)));
    server.set(K.NOTES_TRASH, [{ id: 'one', title: 'one', deletedAt: 20, purged: true, purgedAt: 30 }, ...onServer().bin]);
    const { items, bin } = await inTheEnd(phone, computer);
    expect(items.map(({ id }) => id)).toEqual(['two', 'three']);
    expect(bin.map(({ id, html, purged }) => [id, html, purged])).toEqual([['one', undefined, true], ['old', '<p>old</p>', undefined]]);
  });

  it('says that something is gone for good only when the server has that', async () => {
    const forGood = { id: 'old', activeKey: K.NOTES, trashKey: BIN_OF[K.NOTES] } as const;
    // The computer is quicker each time, so the phone has to try again.
    network.before = () => { network.before = () => computer.change(discard('one', 20)).then(() => computer.send()); };
    expect(await phone.executeConfirmedPermanentDelete(forGood)).toMatchObject({ status: 'ok' });
    expect(onServer().bin.map(({ id, purged }) => [id, purged]).sort()).toEqual([['old', true], ['one', undefined]]);
  });

  it('keeps what a wrong clock dates before the version it was made from', async () => {
    await phone.change(edit('one', { title: 'From a clock that is ahead', updatedAt: 9000 }));
    await phone.send();
    await computer.look();
    await computer.change(edit('one', { title: 'Later, but dated earlier', updatedAt: 50 }));
    await phone.change(add('new', 9100));
    await phone.send();
    await computer.send();
    expect((await inTheEnd(phone, computer)).items.map(({ title }) => title)).toEqual(['new', 'Later, but dated earlier', 'two', 'three']);
  });
});

describe('one note that is open on two devices', () => {
  const box = (words: string, checked = false) => `<li data-checked="${checked}" data-type="taskItem"><label>` +
    `<input type="checkbox"${checked ? ' checked="checked"' : ''}><span></span></label><div><p>${words}</p></div></li>`;
  const list = (...lines: string[]) => `<ul data-type="taskList">${lines.join('')}</ul>`;
  const texts = ({ items }: Lists) => items.map(({ title, html }) => [title, html]);
  let phone: Device, computer: Device;
  beforeEach(async () => {
    server.set(K.NOTES, [note('Trip', 1, { html: list(box('Tent'), box('Mats')) }), note('Other')]);
    [phone, computer] = [await open('phone'), await open('computer')];
  });
  /** Somebody writes letter by letter. What comes in meanwhile does not change the text under their fingers. */
  const typeOn = async (device: Device, letters: string, page: (typed: string) => string, updatedAt: number, onKey: (count: number) => Promise<unknown>) => {
    let shown = await device.lists();
    for (let count = 1; count <= letters.length; count += 1) {
      const next = { ...shown, ...edit('Trip', { html: page(letters.slice(0, count)), updatedAt: updatedAt + count })(shown) };
      await device.localStore.change(K.NOTES, shown, next);
      shown = next;
      await onKey(count);
    }
  };

  it('has what the phone wrote when the computer types before it has heard of that', async () => {
    await phone.change(edit('Trip', { html: list(box('Tent'), box('Mats'), box('Lamp')), updatedAt: 20 }));
    await phone.send();
    await computer.change(edit('Trip', { html: list(box('Tent for two'), box('Mats')), updatedAt: 30 }));
    await computer.send();
    expect(texts(await inTheEnd(phone, computer))).toEqual([['Trip', list(box('Tent for two'), box('Mats'), box('Lamp'))], ['Other', '<p>Other</p>']]);
  });

  it('has what the phone wrote when the computer only ticks a box, and makes no other version', async () => {
    await phone.change(edit('Trip', { html: `${list(box('Tent for two'), box('Mats'))}<p>Leave at nine</p>`, title: 'Trip in May', updatedAt: 20 }));
    await phone.send();
    await computer.change(edit('Trip', { html: list(box('Tent', true), box('Mats')), updatedAt: 30 }));
    await computer.send();
    expect(texts(await inTheEnd(phone, computer))).toEqual([['Trip in May', `${list(box('Tent for two', true), box('Mats'))}<p>Leave at nine</p>`], ['Other', '<p>Other</p>']]);
  });

  it.each([0, 500])('has the words of both when they come back from a time without a network, the second one %i ms later', async (ms) => {
    network.isDown = true;
    await phone.change(edit('Trip', { html: list(box('Tent'), box('Mats'), box('Lamp')), updatedAt: 20 }));
    await computer.change(edit('Trip', { html: list(box('Tent'), box('Two mats')), updatedAt: 30 }));
    expect(await Promise.all([phone.send(), computer.send()])).toEqual([false, false]);
    network.isDown = false;
    await Promise.all([phone.send(), pause(ms).then(() => computer.send())]);
    expect(texts(await inTheEnd(phone, computer))).toEqual([['Trip', list(box('Tent'), box('Two mats'), box('Lamp'))], ['Other', '<p>Other</p>']]);
  });

  it('has both lines, one below the other, when both wrote the same one anew', async () => {
    await phone.change(edit('Trip', { html: list(box('Tent at ten'), box('Mats')), updatedAt: 20 }));
    await phone.send();
    await computer.look();
    await Promise.all([
      phone.change(edit('Trip', { html: list(box('Tent at six'), box('Mats')), updatedAt: 40 })),
      computer.change(edit('Trip', { html: list(box('Tent at noon'), box('Mats')), updatedAt: 30 }))
    ]);
    await phone.send();
    await computer.send();
    expect(texts(await inTheEnd(phone, computer))).toEqual([['Trip', list(box('Tent at noon'), box('Tent at six'), box('Mats'))], ['Other', '<p>Other</p>']]);
  });

  it('has whole words when the phone writes while the computer is typing', async () => {
    await typeOn(computer, ' and a lamp', (typed) => list(box(`Tent${typed}`), box('Mats')), 100, async (count) => {
      if (count === 3) await phone.change(edit('Trip', { html: list(box('Big Tent'), box('Mats, two')), updatedAt: 50 })).then(() => phone.send());
      if (count === 5) await computer.send();
    });
    await computer.send();
    expect(texts(await inTheEnd(phone, computer))).toEqual([['Trip', list(box('Big Tent and a lamp'), box('Mats, two'))], ['Other', '<p>Other</p>']]);
  });

  const wordsOf = ({ items }: Lists) => items[0].html.replace(/<[^>]*>/g, ' ').trim().split(/\s+/).sort();

  it('has a short word twice when both wrote it in the same row', async () => {
    await phone.change(edit('Trip', { html: list(box('Tent and the lamp'), box('Mats')), updatedAt: 20 }));
    await phone.send();
    await computer.change(edit('Trip', { html: list(box('Tent the'), box('Mats')), updatedAt: 30 }));
    await computer.send();
    expect(wordsOf(await inTheEnd(phone, computer))).toEqual(['Mats', 'Tent', 'and', 'lamp', 'the', 'the']);
  });

  it('has it twice too when this device knows of the other one, but the page does not show that yet', async () => {
    await typeOn(computer, ' the', (typed) => list(box(`Tent${typed}`), box('Mats')), 100, async (count) => {
      if (count !== 1) return;
      await phone.change(edit('Trip', { html: list(box('Tent and the lamp'), box('Mats')), updatedAt: 50 }));
      await phone.send();
      await computer.look();
    });
    await computer.send();
    expect(wordsOf(await inTheEnd(phone, computer))).toEqual(['Mats', 'Tent', 'and', 'lamp', 'the', 'the']);
  });

  it('has a short word twice too when it is from a second tab, and the server did not take what the first one sent', async () => {
    const second = await open('computer');
    await computer.change(edit('Other', { title: 'New title', updatedAt: 10 }));
    network.before = async () => {
      await phone.change(edit('Trip', { html: list(box('Tent and the lamp'), box('Mats')), updatedAt: 20 }));
      await phone.send();
      await second.change(edit('Trip', { html: list(box('Tent the'), box('Mats')), updatedAt: 30 }));
    };
    await computer.send();
    await pause();
    expect(wordsOf(await second.lists())).toEqual(['Mats', 'Tent', 'and', 'lamp', 'the', 'the']);
    expect(wordsOf(await inTheEnd(phone, computer, second))).toEqual(['Mats', 'Tent', 'and', 'lamp', 'the', 'the']);
  });

  it('has the words of the first tab once when its answer was lost, the phone went on with them, and the second tab looks', async () => {
    const second = await open('computer');
    await computer.change(edit('Trip', { html: list(box('Tent and the lamp'), box('Mats')), updatedAt: 20 }));
    network.losesAnswers = true;
    expect(await computer.send()).toBe(false);
    network.losesAnswers = false;
    await pause();
    await phone.look();
    await phone.change(edit('Trip', { html: list(box('Tent and the lamp, please'), box('Mats')), updatedAt: 30 }));
    await phone.send();
    await second.look();
    expect(texts(await second.lists())[0]).toEqual(['Trip', list(box('Tent and the lamp, please'), box('Mats'))]);
    expect(texts(await inTheEnd(phone, computer, second))[0]).toEqual(['Trip', list(box('Tent and the lamp, please'), box('Mats'))]);
  });

  it('has the words of the phone once when a tab is just opening and hears them from the other tab first', async () => {
    const answer = vi.mocked(fetch).getMockImplementation()!;
    let isFirst = true;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (!isFirst || !String(url).includes('playground_kv')) return answer(url, init);
      isFirst = false;
      const old = await answer(url, init);
      await phone.change(edit('Trip', { html: list(box('Tent and the lamp'), box('Mats')), updatedAt: 20 }));
      await phone.send();
      await computer.look();
      await computer.change(edit('Trip', { html: list(box('Tent and the lamp, please'), box('Mats')), updatedAt: 30 }));
      await pause();
      return old;
    });
    const second = await open('computer');
    await pause();
    expect(texts(await second.lists())).toEqual([['Trip', list(box('Tent and the lamp, please'), box('Mats'))], ['Other', '<p>Other</p>']]);
    await Promise.all([computer.send(), second.send()]);
    expect(texts(await inTheEnd(phone, computer, second))).toEqual([['Trip', list(box('Tent and the lamp, please'), box('Mats'))], ['Other', '<p>Other</p>']]);
  });

  it('has the words of the phone once when its answer was lost and the computer went on with them', async () => {
    await phone.change(edit('Trip', { html: list(box('Tent and the lamp'), box('Mats')), updatedAt: 20 }));
    network.losesAnswers = true;
    expect(await phone.send()).toBe(false);
    network.losesAnswers = false;
    await computer.look();
    await computer.change(edit('Trip', { html: list(box('Tent and the lamp, please'), box('Mats')), updatedAt: 30 }));
    await computer.send();
    expect(texts(await inTheEnd(phone, computer))).toEqual([['Trip', list(box('Tent and the lamp, please'), box('Mats'))], ['Other', '<p>Other</p>']]);
  });

  it.each([['right', 50], ['an hour ahead', 3_600_000]])(
    'makes at most two other versions, not one for every key, when the two texts do not fit together and the clock of the phone is %s', async (_name, updatedAt) => {
      await typeOn(computer, 'Lamp, rope', (typed) => list(box('Tent'), box('Mats'), box(typed)), 100, async (count) => {
        if (count === 3) await phone.change(edit('Trip', { html: '<p>Mats, but no list</p>', updatedAt })).then(() => phone.send());
        if (count > 3) await computer.send();
      });
      const { items } = await inTheEnd(phone, computer);
      expect(items.length).toBeLessThanOrEqual(4);
      expect(items.map(({ html }) => html)).toEqual(expect.arrayContaining([list(box('Tent'), box('Mats'), box('Lamp, rope')), '<p>Mats, but no list</p>']));
    });

  it('has every word when the answer to the phone was lost and both go on', async () => {
    await phone.change(edit('Trip', { html: list(box('Tent'), box('Mats'), box('Lamp')), updatedAt: 20 }));
    network.losesAnswers = true;
    expect(await phone.send()).toBe(false);
    network.losesAnswers = false;
    await computer.look();
    await computer.change(edit('Trip', { html: list(box('Tent'), box('Two mats'), box('Lamp')), updatedAt: 30 }));
    await computer.send();
    await phone.change(edit('Trip', { html: list(box('Tent'), box('Mats'), box('Lamp'), box('Rope')), updatedAt: 40 }));
    await phone.send();
    expect(texts(await inTheEnd(phone, computer))).toEqual([['Trip', list(box('Tent'), box('Two mats'), box('Lamp'), box('Rope'))], ['Other', '<p>Other</p>']]);
  });
});

describe('a device that still runs the version before this one', () => {
  /** It sends its whole list, over whatever is there. */
  const older = () => {
    let known = structuredClone(onServer());
    return {
      save(update: (shown: Lists) => Partial<Lists>) {
        const next = { ...known, ...update(known) };
        server.set(K.NOTES, next.items);
        if (next.bin !== known.bin) server.set(K.NOTES_TRASH, next.bin);
        known = next;
      }
    };
  };

  it('pushes something out, and a device that has seen it brings it back', async () => {
    server.set(K.NOTES, [note('one'), note('two'), note('three')]);
    const [phone, computer, old] = [await open('phone'), await open('computer'), older()];
    await phone.change(add('from the phone', 10));
    await phone.change(edit('two', { title: 'New title', updatedAt: 20 }));
    await phone.change(discard('three', 25));
    await phone.send();
    old.save(edit('one', { title: 'From the old app', updatedAt: 30 }));
    const { items, bin } = await inTheEnd(phone, computer);
    expect(items.map(({ title }) => title)).toEqual(['from the phone', 'From the old app', 'New title']);
    expect(idsOf(bin)).toEqual(['three']);
  });

  it('deletes a note and does not know the newest words, so those go into the bin with it', async () => {
    server.set(K.NOTES, [note('one'), note('two')]);
    const [phone, computer, old] = [await open('phone'), await open('computer'), older()];
    await phone.change(edit('one', { html: '<p>The newest words</p>', updatedAt: 20 }));
    await phone.send();
    old.save(discard('one', 30));
    const { items, bin } = await inTheEnd(computer, phone);
    expect(idsOf(items)).toEqual(['two']);
    expect(bin.map(({ id, html }) => [id, html])).toEqual([['one', '<p>The newest words</p>']]);
  });

  it('and a second one leave two versions of one note, and nobody loses the words of either', async () => {
    server.set(K.NOTES, [note('one'), note('two')]);
    const [phone, tablet, laptop] = [await open('phone'), older(), older()];
    tablet.save(edit('one', { html: '<p>Written on the tablet</p>', updatedAt: 20 }));
    laptop.save(edit('one', { html: '<p>And this on the laptop</p>', updatedAt: 25 }));
    laptop.save(discard('one', 30));
    tablet.save(edit('two', { title: 'New title', updatedAt: 40 }));
    // One device knew the note before, and one is new.
    const { items, bin } = await inTheEnd(phone, await open('computer'));
    expect([...items, ...bin].map(({ html }) => html).sort()).toEqual(['<p>And this on the laptop</p>', '<p>Written on the tablet</p>', '<p>two</p>']);
  });

  it('deletes something for good, and nobody brings that back', async () => {
    const many = Array.from({ length: 120 }, (_, i) => note(`n${i}`, 1, { deletedAt: 5 }));
    server.set(K.NOTES, [note('one')]).set(K.NOTES_TRASH, many);
    const [phone, old] = [await open('phone'), older()];
    // The app keeps only a hundred markers of what is gone.
    old.save(({ bin }) => ({ bin: bin.slice(0, 100).map(({ id, title }) => ({ id, title, deletedAt: 5, purged: true, purgedAt: 50 } as Note)) }));
    await phone.change(add('new', 60));
    const { items, bin } = await inTheEnd(phone);
    expect(idsOf(items)).toEqual(['new', 'one']);
    expect(bin.filter(({ purged }) => !purged)).toEqual([]);
  });
});

describe('devices that do everything in any order', () => {
  /** The same numbers every time, so that a failure can be repeated. */
  const dice = (seed: number) => {
    let state = seed * 7919;
    return (sides: number) => {
      state = (state * 1664525 + 1013904223) >>> 0;
      return Math.floor((state / 2 ** 32) * sides);
    };
  };
  const wordsIn = (html: string) => html.replace(/<[^>]+>/g, ' ').trim().split(/\s+/);
  /** What was written in one note, and when somebody last did something with it, or deleted it for good. All by the clock of that device. */
  interface Story { words: Map<string, number>; touched: number; purged: number; isSure: boolean }

  /** Every night takes many other ones: `FIRST_RUN` and `RUNS`. */
  const RUNS = Array.from({ length: Number(process.env.RUNS) || 12 }, (_, i) => (Number(process.env.FIRST_RUN) || 1) + i);
  /** A new note begins with a whole sentence. */
  const sentence = (word: string) => [word, ...['b', 'c', 'd', 'e', 'f'].map((letter) => word + letter)];

  /** Two or three devices, each with a clock of its own. Now and then there is no network. In every other run, answers get lost too. */
  async function live(seed: number, steps: number, closesPages = false) {
    const roll = dice(seed);
    const begin = (word: string, at: number): [string, Story] =>
      [word, { words: new Map(sentence(word).map((one) => [one, at])), touched: at, purged: 0, isSure: true }];
    const fresh = (word: string, at: number) => note(word, at, { html: `<p>${sentence(word).join(' ')}</p>` });
    const stories = new Map([begin('A', 1), begin('B', 1)]);
    server.set(K.NOTES, [fresh('A', 1), fresh('B', 1)]);
    // Always the same day, so that a failure can be repeated.
    let now = Date.UTC(2027, 0, 1);
    vi.useFakeTimers({ toFake: ['Date'], now });
    const session = JSON.parse(localStorage.getItem('karthik_playground_supabase_session_v1')!);
    localStorage.setItem('karthik_playground_supabase_session_v1', JSON.stringify({ ...session, expires_at: now / 1000 + 3600 }));
    const devices: Device[] = [];
    for (let i = 0; i < 2 + roll(2); i += 1) devices.push(await open(`device ${i}`));
    const [isExact, losesAnswers] = [!roll(2), !roll(2)];
    const clocks = devices.map(() => (isExact ? 0 : [0, 90_000, -90_000][roll(3)]));
    const act = async (device: Device, at: number) => {
      vi.setSystemTime(at);
      const { items, bin } = await device.lists();
      const [item, gone] = [items, bin.filter(({ purged }) => !purged)].map((list) => list[roll(list.length)]);
      const [what, word] = [roll(12), `w${now - Date.UTC(2027, 0, 1)}`];
      const story = stories.get((what < 7 ? item : gone)?.id);
      if (what < 2) {
        stories.set(...begin(word, at));
        return device.change(({ items: shown }) => ({ items: [fresh(word, at), ...shown] }));
      }
      if (!story) return;
      if (what < 6) {
        const [first, ...rest] = item.html.split('</p>');
        const html = [`${item.html}<p>${word}</p>`, `<p>${word}</p>${item.html}`, [`${first} ${word}`, ...rest].join('</p>'), item.html.replace('<p>', `<p>${word} `)][roll(4)];
        story.words.set(word, at);
        await device.change(edit(item.id, { html, updatedAt: at }));
      } else if (what < 7) await device.change(discard(item.id, at));
      else if (what < 9) await device.change(putBack(gone.id, at));
      else if (what < 10) {
        const { status } = await device.executeConfirmedPermanentDelete({ id: gone.id, activeKey: K.NOTES, trashKey: BIN_OF[K.NOTES] });
        // Without an answer, nobody knows whether the server has it.
        if ((status === 'ok' || status === 'error') && at > story.purged) Object.assign(story, { purged: at, isSure: status === 'ok' });
        return;
      } else return;
      story.touched = Math.max(story.touched, at);
    };
    for (let step = 0; step < steps; step += 1) {
      now += 1 + roll(4000);
      Object.assign(network, { isDown: !roll(5), losesAnswers: losesAnswers && !roll(8) });
      const me = roll(devices.length);
      if (closesPages && !roll(10)) {
        devices[me].close();
        devices[me] = await open(`device ${me}`);
      }
      const [device, what] = [devices[me], roll(10)];
      // Before its work is there, a page that was opened without a network shows nothing that somebody could change.
      if (!device.isAccountLoaded()) await device.look();
      else if (what < 6) await act(device, now + clocks[me]);
      else if (what < 8) await device.send();
      else if (what < 9) await device.look();
      else await Promise.all(devices.map((one) => one.send()));
    }
    Object.assign(network, { isDown: false, losesAnswers: false });
    return { stories, isExact, losesAnswers, lists: await inTheEnd(...devices) };
  }

  // The last ones are rare: the server has no bin yet, a note is in both lists for a moment and a third
  // device knows both, or a device knows of something before it has it.
  it.each([...RUNS, 1004, 1103, 1725, 2173, 2792])('has every word once, and nothing twice, run %i', async (seed) => {
    const { stories, isExact, losesAnswers, lists: { items, bin } } = await live(seed, 40);
    const all = [...items, ...bin];
    // Words that nobody knew of who deleted a note for good stay in the bin, as another version of it.
    expect(idsOf(all).filter((id) => !stories.has(id) && !stories.get(id.split('-')[0])?.purged), 'nothing else came up').toEqual([]);
    expect(new Set(idsOf(all)).size, 'each one is in one place').toBe(all.length);
    for (const [id, { words, touched, purged, isSure }] of stories) {
      const found = all.find((item) => item.id === id && !item.purged);
      // With clocks that agree, what somebody did last says whether it is gone for good.
      if (!found) expect(purged, `${id} is gone`).toBeGreaterThan(isExact ? touched : 0);
      else if (isExact && isSure) expect(purged, `${id} is there`).toBeLessThan(touched);
      const there = found ? wordsIn(found.html) : [];
      // When only the answer was lost, a row can be there as it was saved and as somebody went on with it.
      expect(there.filter((word, i) => !words.has(word) || (there.indexOf(word) !== i && !losesAnswers)), `${id} has something twice`).toEqual([]);
      const needed = [...words].filter(([, at]) => found && (!purged || (isExact && at > purged))).map(([word]) => word);
      expect(needed.filter((word) => !there.includes(word)), `${id} has everything`).toEqual([]);
    }
  });

  it.each(RUNS)('loses no word when pages are closed now and then, run %i', async (seed) => {
    const { stories, isExact, lists: { items, bin } } = await live(seed, 40, true);
    const all = [...items, ...bin];
    expect(idsOf(all).filter((id) => !stories.has(id.split('-')[0])), 'nothing else came up').toEqual([]);
    expect(new Set(idsOf(all)).size, 'each one is in one place').toBe(all.length);
    for (const [id, { words, touched, purged }] of stories) {
      const versions = all.filter((item) => item.id.split('-')[0] === id && !item.purged);
      if (!versions.some((item) => item.id === id)) expect(purged, `${id} is gone`).toBeGreaterThan(isExact ? touched : 0);
      const there = versions.flatMap(({ html }) => wordsIn(html));
      const needed = [...words].filter(([, at]) => !purged || (isExact && at > purged)).map(([word]) => word);
      expect(needed.filter((word) => !there.includes(word)), `${id} has everything`).toEqual([]);
    }
  });
});

describe('a page that was closed before it could send a note', () => {
  const rows = (...words: string[]) => words.map((row) => `<p>${row}</p>`).join('');
  const texts = (list: Note[]) => list.map(({ title, html }) => [title, html]);
  const [START, WATER] = [rows('Train at nine', 'Bags'), rows('Train at nine', 'Bags', 'Bring water')];
  const TICKETS = rows('Train at nine', 'Buy tickets', 'Bags');
  const OTHER = ['Other', '<p>Other</p>'];
  let phone: Device, computer: Device;
  beforeEach(async () => {
    server.set(K.NOTES, [note('Trip', 1, { html: START }), note('Other')]);
    [phone, computer] = [await open('phone'), await open('computer')];
  });
  /** On the phone, somebody changes something without a network. Then the page is closed, and opened again later. */
  const writeAndClose = async (update: (shown: Lists) => Partial<Lists>) => {
    network.isDown = true;
    await phone.change(update);
    await phone.send();
    phone.close();
    network.isDown = false;
  };
  const onComputer = async (update: (shown: Lists) => Partial<Lists>) => {
    await computer.change(update);
    expect(await computer.send()).toBe(true);
  };

  it.each([
    ['later', 90, TICKETS, WATER], ['earlier', 20, WATER, TICKETS]
  ])('has the words of both when the computer wrote in the same note %s', async (_name, updatedAt, newer, older) => {
    await writeAndClose(edit('Trip', { html: WATER, updatedAt: 50 }));
    await onComputer(edit('Trip', { html: TICKETS, updatedAt }));
    phone = await open('phone');
    expect(texts((await inTheEnd(phone, computer)).items)).toEqual([['Trip', newer], ['Trip (other version)', older], OTHER]);
  });

  it('makes no other version when nobody else wrote in the note', async () => {
    await writeAndClose(edit('Trip', { html: WATER.replace('Bags', 'Bags and shoes'), updatedAt: 50 }));
    await onComputer(edit('Other', { html: '<p>Other things</p>', updatedAt: 90 }));
    phone = await open('phone');
    expect(texts((await inTheEnd(phone, computer)).items)).toEqual([
      ['Trip', rows('Train at nine', 'Bags and shoes', 'Bring water')], ['Other', '<p>Other things</p>']
    ]);
  });

  it('makes no other version when the last save got there, and the computer went on from it', async () => {
    network.losesAnswers = true;
    await phone.change(edit('Trip', { html: WATER, updatedAt: 50 }));
    await phone.send();
    phone.close();
    network.losesAnswers = false;
    await computer.look();
    await onComputer(edit('Trip', { html: `${rows('Buy tickets')}${WATER}${rows('Call Ben')}`, updatedAt: 90 }));
    phone = await open('phone');
    expect(texts((await inTheEnd(phone, computer)).items)).toEqual([['Trip', rows('Buy tickets', 'Train at nine', 'Bags', 'Bring water', 'Call Ben')], OTHER]);
  });

  // This is one note too many. But the page does not know any more what it had from the server and what was changed in it.
  it('keeps the text from before as well when somebody took words out, on the phone or on the computer', async () => {
    await writeAndClose(edit('Trip', { html: rows('Train at ten'), updatedAt: 50 }));
    await onComputer(edit('Other', { html: '<p>Something else</p>', updatedAt: 90 }));
    phone = await open('phone');
    expect(texts((await inTheEnd(phone, computer)).items)).toEqual([
      ['Trip', rows('Train at ten')], ['Trip (other version)', START], ['Other', '<p>Something else</p>'], ['Other (other version)', '<p>Other</p>']
    ]);
  });

  it('makes one other version, also when the page is closed again and again before it can save', async () => {
    await writeAndClose(edit('Trip', { html: WATER, updatedAt: 50 }));
    await onComputer(edit('Trip', { html: TICKETS, updatedAt: 20 }));
    const real = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (init?.method && String(url).includes('playground_kv')) throw new TypeError('offline');
      return real(url, init);
    });
    for (let i = 0; i < 3; i += 1) {
      phone = await open('phone');
      expect(texts((await phone.lists()).items)).toEqual([['Trip', WATER], ['Trip (other version)', TICKETS], OTHER]);
      phone.close();
    }
    vi.mocked(fetch).mockImplementation(real);
    phone = await open('phone');
    expect((await inTheEnd(phone, computer)).items).toHaveLength(3);
  });

  it('has the words of both in the bin when the computer wrote in the note and then deleted it', async () => {
    await writeAndClose(edit('Trip', { html: WATER, updatedAt: 50 }));
    await onComputer(edit('Trip', { html: TICKETS, updatedAt: 80 }));
    await onComputer(discard('Trip', 90));
    phone = await open('phone');
    const { items, bin } = await inTheEnd(phone, computer);
    expect([texts(items), texts(bin)]).toEqual([[OTHER], [['Trip', TICKETS], ['Trip (other version)', WATER]]]);
    expect(bin.every(({ deletedAt }) => deletedAt)).toBe(true);
  });

  it('brings nothing back of a note that was deleted for good later', async () => {
    await writeAndClose(edit('Trip', { html: WATER, updatedAt: 50 }));
    await onComputer(discard('Trip', 90));
    expect(await computer.executeConfirmedPermanentDelete({ id: 'Trip', activeKey: K.NOTES, trashKey: BIN_OF[K.NOTES] })).toMatchObject({ status: 'ok' });
    phone = await open('phone');
    const { items, bin } = await inTheEnd(phone, computer);
    expect([texts(items), bin.map(({ purged, html }) => [purged, html])]).toEqual([[OTHER], [[true, undefined]]]);
  });
});

describe('something that is gone from the server without a marker', () => {
  const marker = (id: string) => ({ id, title: id, deletedAt: 5, purged: true, purgedAt: 50 }) as Note;

  it('stays away when it was in the bin', async () => {
    server.set(K.NOTES, [note('one')]).set(K.NOTES_TRASH, [note('old', 1, { deletedAt: 5 }), note('older', 1, { deletedAt: 4 })]);
    const [phone, computer] = [await open('phone'), await open('computer')];
    server.set(K.NOTES_TRASH, [marker('old')]);
    await phone.change(add('new', 60));
    const { items, bin } = await inTheEnd(phone, computer);
    expect([idsOf(items), bin.map(({ id, purged }) => [id, purged])]).toEqual([['new', 'one'], [['old', true]]]);
  });

  it('stays away when the bin has as many markers as the app keeps', async () => {
    server.set(K.NOTES, [note('one'), note('two')]);
    const phone = await open('phone');
    // Elsewhere, somebody deleted it and then emptied a bin with more things than that.
    server.set(K.NOTES, [note('one')]).set(K.NOTES_TRASH, Array.from({ length: 100 }, (_, i) => marker(`n${i}`)));
    await phone.change(add('new', 60));
    expect(idsOf((await inTheEnd(phone)).items)).toEqual(['new', 'one']);
  });

  it('stays away when nobody here has heard from the server for a month, because markers go away too', async () => {
    server.set(K.NOTES, [note('one'), note('two')]);
    const phone = await open('phone');
    server.set(K.NOTES, [note('one')]);
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 31 * 24 * 60 * 60 * 1000 });
    const session = JSON.parse(localStorage.getItem('karthik_playground_supabase_session_v1')!);
    localStorage.setItem('karthik_playground_supabase_session_v1', JSON.stringify({ ...session, expires_at: Date.now() / 1000 + 3600 }));
    expect(idsOf((await inTheEnd(phone)).items)).toEqual(['one']);
  });
});

it('takes a list over the next time when that failed once', async () => {
  server.set(K.NOTES, [note('one')]);
  const phone = await open('phone');
  server.set(K.NOTES, [note('one'), note('from the computer', 10)]);
  const { parse } = JSON;
  // Something goes wrong while the lists are put together, after the answer came.
  vi.spyOn(Storage.prototype, 'getItem').mockImplementationOnce(() => { throw new Error('made up'); });
  const failing = vi.spyOn(JSON, 'parse').mockImplementation((text, reviver) => {
    if (String(text).startsWith('[{"id":"one"')) throw new Error('made up');
    return parse(text, reviver);
  });
  await phone.look();
  failing.mockRestore();
  await phone.change(add('from the phone', 20));
  expect(idsOf((await inTheEnd(phone)).items).sort()).toEqual(['from the computer', 'from the phone', 'one']);
});

it('tries again at once when the database stops one of two saves of the very same moment', async () => {
  server.set(K.NOTES, [note('one')]);
  const phone = await open('phone');
  const real = vi.mocked(fetch).getMockImplementation()!;
  let isStopped = false;
  vi.mocked(fetch).mockImplementation(async (url, init) => {
    if (init?.method !== 'PATCH' || isStopped) return real(url, init);
    isStopped = true;
    server.set(K.NOTES, [note('from the old app', 5), note('one')]);
    return Response.json({ code: '40P01', message: 'deadlock detected' }, { status: 500 });
  });
  await phone.change(add('new', 10));
  expect(await phone.send()).toBe(true);
  expect(phone.getSyncStatus().state).toBe('synced');
  expect(idsOf((await inTheEnd(phone)).items).sort()).toEqual(['from the old app', 'new', 'one']);
});

describe('two tabs in one browser, and a phone', () => {
  it('adds no other version of a note when a tab that only heard of the change gets newer words from the phone', async () => {
    server.set(K.NOTES, [note('plan')]);
    const [front, behind, phone] = [await open('computer'), await open('computer'), await open('phone')];
    await front.change(edit('plan', { html: '<p>Written in front</p>', updatedAt: 10 }));
    await pause();
    await front.send();
    await pause();
    await phone.look();
    await phone.change(edit('plan', { html: '<p>Written anew on the phone</p>', updatedAt: 20 }));
    await phone.send();
    const { items } = await inTheEnd(behind, front, phone);
    expect(items.map(({ html }) => html)).toEqual(['<p>Written anew on the phone</p>']);
  });

  it('hears what the other one changed before it hears what that one made of it with news from the phone', async () => {
    server.set(K.NOTES, [note('start')]);
    const [phone, tab] = [await open('phone'), await open('laptop')];
    const heard: { rows?: { value: Note[] }[] }[] = [];
    const listener = new RealChannel('laptop' + 'playground-workspace-v1');
    listener.onmessage = ({ data }) => heard.push(data);
    await phone.change(add('from the phone', 20));
    await phone.send();
    await tab.change(add('from here', 30));
    await tab.look();
    await pause();
    listener.close();
    expect(heard.flatMap(({ rows = [] }) => rows.map(({ value }) => idsOf(value)))[0]).toEqual(['from here', 'start']);
  });

  it('does not ask again for what the other tab has just sent or downloaded', async () => {
    server.set(K.NOTES, [note('plan')]);
    const [front, behind, phone] = [await open('computer'), await open('computer'), await open('phone')];
    await phone.change(add('from the phone', 5));
    await phone.send();
    await front.look();
    await front.change(add('from the front', 10));
    await front.send();
    await pause();
    const before = saves().length;
    await behind.change(add('from behind', 20));
    expect(await behind.send()).toBe(true);
    expect(saves().length - before).toBe(1);
    expect(idsOf(onServer().items)).toEqual(['from behind', 'from the front', 'from the phone', 'plan']);
  });
});

describe('what an older version of the app or an import has left behind', () => {
  it.each([2, 3])('is put right, and then %i devices become quiet', async (count) => {
    const mess: Lists = {
      items: [
        note('twice', 5), note('twice', 5), note('both', 10, { html: '<p>In the list</p>' }), note('same', 5),
        note('rival', 5), note('rival', 9, { html: '<p>Newer words</p>' }), note('gone', 5), note('back', 90), note('plain')
      ],
      bin: [
        note('both', 4, { html: '<p>In the bin</p>', deletedAt: 20 }), note('same', 5, { deletedAt: 5 }), note('gone', 5, { purged: true, deletedAt: 6, purgedAt: 50 }),
        note('back', 5, { purged: true, deletedAt: 6, purgedAt: 50 }), note('binned twice', 3, { deletedAt: 7 }), note('binned twice', 3, { deletedAt: 7 })
      ]
    };
    server.set(K.NOTES, mess.items).set(K.NOTES_TRASH, mess.bin);
    const devices: Device[] = [];
    for (let i = 0; i < count; i += 1) devices.push(await open(`device ${i}`));
    for (const [i, device] of devices.entries()) await device.change(add(`new ${i}`, 100 + i));
    for (const device of devices) await device.send();
    const { items, bin } = await inTheEnd(...devices);
    const all = [...items, ...bin];
    expect(new Set(idsOf(all)).size).toBe(all.length);
    const words = new Set(all.map(({ html }) => html));
    for (const { html, id } of [...mess.items, ...mess.bin]) if (id !== 'gone') expect(words).toContain(html);
    expect(idsOf(items)).not.toContain('gone');
    expect(idsOf(items)).toContain('back');
    // Putting it right takes a few requests, and every later look at the server only one.
    const sent = saves().length;
    const asked = downloads().length;
    for (let round = 0; round < 3; round += 1) for (const device of devices) await device.look();
    expect([saves().length - sent, downloads().length - asked]).toEqual([0, 3 * count]);
  });
});

describe('a server that is not quite as this app expects', () => {
  /** How often the console says this, word for word. Somebody can look for it, and it has nothing of anybody's work. */
  const warned = (line: string) => vi.mocked(console.warn).mock.calls.filter((said) => said.length === 1 && said[0] === line).length;

  it('takes everything from two devices, also when it does not know its own versions again', async () => {
    server.set(K.NOTES, [note('start')]);
    server.set(K.REMINDERS, [note('first')]);
    server.knowsItsVersions = false;
    const [phone, computer] = [await open('phone'), await open('computer')];
    const all = Array.from({ length: 6 }, (_, i) => `thing ${i}`);
    // Each one adds a note, a line to the note that both have, and a reminder. The two lists go to the server at the same time.
    for (const [i, name] of all.entries()) {
      const device = [phone, computer][i % 2];
      await device.change(add(name, 100 + i));
      const { html } = (await device.lists()).items.find(({ id }) => id === 'start')!;
      await device.change(edit('start', { html: `${html}<p>${name}</p>`, updatedAt: 200 + i }));
      const reminders = await device.localStore.get<Note[]>(K.REMINDERS, []);
      await device.localStore.change(K.REMINDERS, { items: reminders, bin: [] }, { items: [...reminders, note(name, 100 + i)] });
      expect(await device.send()).toBe(true);
    }
    expect(idsOf(server.get(K.REMINDERS) as Note[]).sort()).toEqual(['first', ...all]);
    const { items } = await inTheEnd(phone, computer);
    expect(idsOf(items).sort()).toEqual(['start', ...all]);
    const { html } = items.find(({ id }) => id === 'start')!;
    expect(html.slice(3, -4).split('</p><p>').sort()).toEqual(['start', ...all]);
    // Each page says so once. The next one tries again.
    expect(warned('[Playground Sync] The server does not compare versions. Each save looks at what is there first.')).toBe(2);
    server.knowsItsVersions = true;
    phone.close();
    const next = await open('phone');
    await next.change(add('later', 300));
    expect(await next.send()).toBe(true);
    expect(String(saves().at(-1)![0])).toContain('updated_at=eq.');
    expect((await inTheEnd(next, computer)).items).toHaveLength(8);
  });

  it('is asked for newer rows when it cannot leave out what a device knows already', async () => {
    server.set(K.NOTES, [note('start')]);
    server.canLeaveOut = false;
    const [phone, computer] = [await open('phone'), await open('computer')];
    await phone.change(add('new', 20));
    expect(await phone.send()).toBe(true);
    const count = downloads().length;
    for (let i = 0; i < 3; i += 1) await computer.look();
    expect(idsOf((await computer.lists()).items)).toEqual(['new', 'start']);
    // The first time it has to ask twice.
    const asked = () => downloads().slice(count).map(([url]) => /updated_at=(gt|not\.in)/.exec(String(url))?.[1]);
    expect(asked()).toEqual(['not.in', 'gt', 'gt', 'gt']);
    // The page says so once. The next one tries again.
    expect(warned('[Playground Sync] The server cannot leave out known rows. From now on, downloads ask for newer ones.')).toBe(1);
    server.canLeaveOut = true;
    computer.close();
    const next = await open('computer');
    await next.look();
    expect(asked().slice(4)).toEqual([undefined, 'not.in']);
  });

  it('is asked for everything once, when a row was not among the newer ones and it does not take a save of that', async () => {
    server.set(K.NOTES, [note('start')]);
    server.canLeaveOut = false;
    const [phone, computer] = [await open('phone'), await open('computer')];
    await phone.change(add('phone', 20));
    expect(await phone.send()).toBe(true);
    server.set(K.REMINDERS, []);
    server.unseen.add(K.NOTES);
    await computer.look();
    server.unseen.clear();
    await computer.look();
    expect(idsOf((await computer.lists()).items)).toEqual(['start']);
    await computer.change(add('computer', 30));
    expect(await computer.send()).toBe(true);
    expect(idsOf((await inTheEnd(phone, computer)).items).sort()).toEqual(['computer', 'phone', 'start']);
  });
});

describe('devices that hear of each other at once', () => {
  let signals: Signals;
  const until = (check: () => unknown) => vi.waitFor(check, { timeout: 5000, interval: 20 });
  /** Like `open`, and the page also listens, as it does in the app. Nobody has to call `look` or `send`. */
  const listen = async (name: string) => {
    const device = await open(name);
    const { followOtherDevices } = await at.run(name, () => import('./otherDevices'));
    signOut.push(at.run(name, () => followOtherDevices(ANN)));
    return device;
  };
  /** Longer than any wait of the app, apart from its look once a minute. After that nobody saves or downloads any more. */
  const comesToRest = async () => {
    await pause(1500);
    const count = vi.mocked(fetch).mock.calls.length;
    await pause(1500);
    expect(fetch).toHaveBeenCalledTimes(count);
  };

  beforeEach(() => {
    signals = new Signals();
    signals.follow(ANN, server);
    vi.stubGlobal('WebSocket', class {
      readyState = 1;
      onopen?: () => void;
      onclose?: (event: object) => void;
      onmessage?: (event: { data: string }) => void;
      private readonly line = signals.open((data) => setTimeout(() => this.onmessage?.({ data })));
      constructor() { setTimeout(() => this.onopen?.()); }
      send(text: string) { this.line.hear(text); }
      close() {
        this.readyState = 3;
        this.line.leave();
        this.onclose?.({ code: 1000 });
      }
    });
  });

  it('shows on one what the other one did, and then both are quiet', async () => {
    server.set(K.NOTES, [note('start')]);
    const [phone, computer] = [await listen('phone'), await listen('computer')];
    await until(() => expect(signals.listening(ANN)).toBe(2));
    await pause(1200);
    const asked = downloads().length;
    await phone.change(add('from the phone', 100));
    await phone.send();
    await until(async () => expect(idsOf((await computer.lists()).items)).toEqual(['from the phone', 'start']));
    await comesToRest();
    // Only the other one downloads, and only once.
    expect(downloads().length - asked).toBe(1);
    await computer.change(discard('start', 200));
    await computer.send();
    await until(async () => expect(idsOf((await phone.lists()).items)).toEqual(['from the phone']));
    await comesToRest();
    expect(await phone.lists()).toEqual(await computer.lists());
  });

  it('comes to rest with everything after both did a lot at the same time', async () => {
    server.set(K.NOTES, [note('start')]);
    const devices = [await listen('phone'), await listen('computer'), await listen('tablet')];
    await until(() => expect(signals.listening(ANN)).toBe(3));
    for (let i = 0; i < 24; i += 1) {
      await devices[i % 3].change(add(`thing ${i}`, 100 + i));
      await devices[(i + 1) % 3].change(edit('start', { html: `<p>${i}</p>`, updatedAt: 200 + i }));
      if (i % 4 === 0) await pause(100);
    }
    await until(async () => { for (const device of devices) expect((await device.lists()).items).toHaveLength(25); });
    await comesToRest();
    for (const device of devices) expect(await device.lists()).toEqual(onServer());
    // Texts that were written in the same moment are all kept, so there can be more than the last one.
    expect(onServer().items.find(({ id }) => id === 'start')!.html).toContain('<p>23</p>');
  });
});

describe('what it costs', () => {
  it('sends one change with one request, and never downloads its own work again', async () => {
    server.set(K.NOTES, [note('one')]);
    const phone = await open('phone');
    const [sent, asked] = [saves().length, downloads().length];
    await phone.change(add('new', 10));
    await phone.send();
    expect(saves().length - sent).toBe(1);
    await phone.look();
    expect(downloads().length - asked).toBe(1);
    const answer = await vi.mocked(fetch).mock.results.at(-1)!.value as Response;
    expect(answer.bodyUsed).toBe(true);
    const address = String(vi.mocked(fetch).mock.calls.at(-1)![0]);
    expect(await server.answer(address).json()).toEqual([]);
  });

  it('stops for a while when the server refuses every time', async () => {
    server.set(K.NOTES, [note('one')]);
    const phone = await open('phone');
    const real = vi.mocked(fetch).getMockImplementation()!;
    vi.mocked(fetch).mockImplementation(async (url, init) => (init?.method === 'PATCH' ? Response.json([]) : real(url, init)));
    await phone.change(add('new', 10));
    expect(await phone.send()).toBe(false);
    const count = vi.mocked(fetch).mock.calls.length;
    expect(count).toBeLessThan(30);
    await pause(2000);
    expect(fetch).toHaveBeenCalledTimes(count);
    expect(phone.getSyncStatus().state).toBe('error');
    // Nothing is lost. It goes up when the server takes it again.
    vi.mocked(fetch).mockImplementation(real);
    expect(idsOf((await inTheEnd(phone)).items)).toEqual(['new', 'one']);
  });
});
