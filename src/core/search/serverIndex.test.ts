// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { ReminderItem } from '../../domain/reminders/types';
import { fromBase64 } from '../crypto/sealedBox';
import { setActiveUserScopeId } from '../storage/scope';
import type { ItemCodes, ItemName } from './serverCodes';
import { buildServerIndex, noteParts } from './serverIndex';
import type { ReadableNote } from './semanticIndex';
import type { DejaVuCandidate } from './similarity';

// The device and the database as two simple lists, and a server that remembers what it was asked to read.
const world = vi.hoisted(() => ({
  state: 'on', device: new Map<string, ItemCodes>(), database: new Map<string, unknown[]>(),
  read: [] as string[][], calls: [] as string[]
}));
vi.mock('./serverCodes', () => ({
  itemKey: ({ kind, itemId }: ItemName) => `${kind}:${itemId}`,
  listCodes: vi.fn(async () => [...world.device.values()]),
  updateCodes: vi.fn(async (_uid: string, changed: ItemCodes[], gone: ItemName[] = []) => {
    changed.forEach((row) => world.device.set(`${row.kind}:${row.itemId}`, row));
    gone.forEach((row) => world.device.delete(`${row.kind}:${row.itemId}`));
  })
}));
vi.mock('./serverSearch', async (original) => ({
  ...(await original<typeof import('./serverSearch')>()),
  getServerSearchState: () => world.state,
  askDatabase: vi.fn(async (_uid: string, name: string, body: { wanted?: Record<string, string[]> | null; items?: unknown[][] }) => {
    world.calls.push(name);
    if (name === 'codes') {
      return [...world.database.values()].filter(([kind, id]) =>
        !body.wanted || body.wanted[kind as string].includes(id as string));
    }
    body.items!.forEach((item) => world.database.set(`${item[0]}:${item[1]}`, item));
    return 'on';
  }),
  readOnServer: vi.fn(async (_uid: string, texts: string[]) => {
    world.read.push(texts);
    return texts.map((text) => new Int8Array(768).fill(text.length % 100));
  })
}));
const server = vi.mocked(await import('./serverSearch'));

const note = (id: string, html: string, title = 'Note ' + id): ReadableNote => ({ id, title, html });
const reminder = (id: string, title: string) => ({ id, title, completed: false }) as ReminderItem;
const run = async (notes: ReadableNote[], reminders: ReminderItem[] = [], signal = new AbortController().signal) => {
  const shown: { rows: DejaVuCandidate[]; total: number; whole: boolean }[] = [];
  world.read = [];
  world.calls = [];
  const done = await buildServerIndex('ann', notes, reminders, signal,
    (rows, total, whole) => shown.push({ rows, total, whole }));
  return { done, shown, last: shown.at(-1)! };
};
const lines = (count: number, from = 0) =>
  Array.from({ length: count }, (_, i) => `<p>Line ${i + from} says something of its own about subject ${(i + from) * 7}.</p>`).join('');

beforeEach(() => {
  vi.stubGlobal('requestIdleCallback', (run: () => void) => run());
  setActiveUserScopeId('ann');
  Object.assign(world, { state: 'on', device: new Map(), database: new Map(), read: [], calls: [] });
});
afterEach(() => {
  setActiveUserScopeId(null);
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('cuts long notes at the end of a line, a sentence or a word, and loses nothing', () => {
  expect([...noteParts('<p>Buy milk</p>')]).toEqual(['Buy milk']);
  expect([...noteParts('')]).toEqual(['']);
  const words = (html: string) => [...noteParts(html)].join(' ').replace(/\s+/g, '');
  for (const html of [lines(40), lines(40).replace(/<\/?p>/g, ' '), `<p>${'word '.repeat(400)}</p>`, 'x'.repeat(1000)]) {
    const parts = [...noteParts(html)];
    expect(Math.max(...parts.map((part) => part.length))).toBeLessThanOrEqual(160);
    expect(words(html)).toBe(html.replace(/<[^>]+>|\s+/g, ''));
  }
  expect([...noteParts(lines(40))].every((part) => part.startsWith('Line') && part.endsWith('.'))).toBe(true);
});

it('does not read a long note again when something is added at the top', async () => {
  const before = lines(200);
  await run([note('n', before)]);
  const first = world.read.flat().length;
  expect(first).toBeGreaterThan(60);
  await run([note('n', '<p>A new first line.</p>' + before)]);
  expect(world.read.flat().length).toBeGreaterThan(0);
  expect(world.read.flat().length).toBeLessThan(first / 8);
});

it('reads everything once, in small requests, and shows what it has after each', async () => {
  const notes = Array.from({ length: 30 }, (_, i) => note(String(i), `<p>Text ${i}</p>`));
  const { done, shown, last } = await run(notes, [reminder('d', 'Dentist')]);
  expect(done).toBe(true);
  expect(world.read.map((texts) => texts.length)).toEqual([16, 15]);
  expect(world.read[0].slice(0, 2)).toEqual(['Dentist', 'Note 0. Text 0']);
  expect(shown.map(({ rows, total, whole }) => [rows.length, total, whole])).toEqual([[0, 31, true], [16, 31, true], [31, 31, true]]);
  expect(last.rows[0]).toMatchObject({ kind: 'reminder', itemId: 'd', title: 'Dentist' });
  expect(last.rows[1]).toMatchObject({ kind: 'note', itemId: '0', title: 'Note 0', snippet: 'Text 0' });
  expect(world.device.size).toBe(31);
  expect(world.database.size).toBe(31);
  // Neither copy holds the words.
  expect(JSON.stringify([[...world.device], [...world.database]])).not.toMatch(/Dentist|Text/);

  await run(notes, [reminder('d', 'Dentist')]);
  expect(world.read).toEqual([]);
  expect(world.calls).toEqual([]);
});

it('keeps every request short', async () => {
  await run([note('n', lines(300), 'A long title '.repeat(20))]);
  expect(world.read.flat().length).toBeGreaterThan(100);
  for (const texts of world.read) {
    expect(texts.length).toBeLessThanOrEqual(16);
    expect(texts.join('').length).toBeLessThanOrEqual(3000);
  }
});

it('takes codes from the database on a new device, and reads only what changed since', async () => {
  const notes = [note('a', '<p>Alpha</p>'), note('b', '<p>Beta</p>')];
  await run(notes);
  const codes = world.device.get('note:a')!.vector;
  world.device.clear();
  const { done, shown, last } = await run([notes[0], note('b', '<p>Beta changed</p>')]);
  expect(done).toBe(true);
  expect(world.read).toEqual([['Note b. Beta changed']]);
  expect(shown.map(({ rows }) => rows.length)).toEqual([0, 1, 2]);
  expect(last.rows[0].vector).toEqual(codes);
  expect(world.device.size).toBe(2);
  expect(world.calls).toEqual(['codes', 'save']);
  const [, , prints, text] = world.database.get('note:b') as [string, string, string[], string];
  expect(prints).toEqual(world.device.get('note:b')!.prints);
  expect(new Int8Array(fromBase64(text).buffer)).toEqual(world.device.get('note:b')!.vector);
});

it('asks the database only for what this device is missing', async () => {
  await run([note('a', '<p>Alpha</p>')], [reminder('r', 'Rent')]);
  await run([note('a', '<p>Alpha</p>'), note('new', '<p>New</p>')], [reminder('r', 'Rent')]);
  expect(server.askDatabase.mock.calls.filter(([, name]) => name === 'codes').map(([, , body]) => body)).toEqual([
    { reader: 'gte-base-1', wanted: null }, { reader: 'gte-base-1', wanted: { note: ['new'], reminder: [] } }
  ]);
});

it('keeps codes of shared copies on this device only', async () => {
  const { last } = await run([note('shared:1', '<p>Plan</p>'), note('mine', '<p>Other</p>')]);
  expect(last.rows).toHaveLength(2);
  expect([...world.device.keys()].sort()).toEqual(['note:mine', 'note:shared:1']);
  expect([...world.database.keys()]).toEqual(['note:mine']);
  world.device.delete('note:shared:1');
  await run([note('shared:1', '<p>Plan</p>'), note('mine', '<p>Other</p>')]);
  expect(world.calls).toEqual([]);
  expect(world.read).toEqual([['Note shared:1. Plan']]);
});

it('forgets deleted items and codes from an older model', async () => {
  await run([note('a', '<p>Alpha</p>'), note('b', '<p>Beta</p>')]);
  world.device.get('note:a')!.model = 'older';
  world.database.clear();
  await run([note('a', '<p>Alpha</p>')]);
  expect([...world.device.keys()]).toEqual(['note:a']);
  expect(world.device.get('note:a')!.model).toBe('gte-base-1');
  expect(world.read).toEqual([['Note a. Alpha']]);
});

it('keeps what it has when it is stopped halfway', async () => {
  const controller = new AbortController();
  server.readOnServer.mockImplementationOnce(async (_uid, texts) => {
    controller.abort();
    return texts.map(() => new Int8Array(768).fill(1));
  });
  const notes = Array.from({ length: 40 }, (_, i) => note(String(i), `<p>Text ${i}</p>`));
  const { done, shown } = await run(notes, [], controller.signal);
  expect(done).toBe(false);
  expect(shown).toHaveLength(1);
  expect(world.device.size).toBe(16);
  expect(world.database.size).toBe(16);
  await run(notes);
  expect(world.read.flat()).toHaveLength(24);
});

it.each([
  ['the server rests', async () => { world.state = 'resting'; return null; }, false],
  ['a request fails', async () => { throw new Error('offline'); }, 'offline']
])('keeps what it has when %s', async (_name, end, expected) => {
  const notes = Array.from({ length: 20 }, (_, i) => note(String(i), `<p>Text ${i}</p>`));
  server.readOnServer.mockImplementationOnce(async (_uid, texts) => texts.map(() => new Int8Array(768))).mockImplementationOnce(end);
  const result = await run(notes).then(({ done }) => done, (error: Error) => error.message);
  expect(result).toBe(expected);
  expect(world.device.size).toBe(16);
});

it('sends nothing more to the database once smart search is off', async () => {
  server.readOnServer.mockImplementationOnce(async (_uid, texts) => texts.map(() => new Int8Array(768)))
    .mockImplementationOnce(async () => { world.state = 'off'; return null; });
  const notes = Array.from({ length: 20 }, (_, i) => note(String(i), `<p>Text ${i}</p>`));
  expect((await run(notes)).done).toBe(false);
  expect(world.calls).toEqual(['codes']);
  expect(world.database.size).toBe(0);
});

it('stops between two packets for the database as well', async () => {
  const original = server.askDatabase.getMockImplementation()!;
  server.askDatabase.mockImplementation(async (uid, name, body) => {
    if (name === 'save') world.state = 'off';
    return original(uid, name, body);
  });
  await run(Array.from({ length: 70 }, (_, i) => note(String(i), `<p>Text ${i}</p>`)));
  server.askDatabase.mockImplementation(original);
  expect(world.calls).toEqual(['codes', 'save']);
  expect(world.database.size).toBe(50);
});

it('reads nothing once smart search is off or the account changed', async () => {
  world.state = 'off';
  expect((await run([note('a', '<p>Alpha</p>')])).done).toBe(false);
  world.state = 'on';
  setActiveUserScopeId('bob');
  expect((await run([note('a', '<p>Alpha</p>')])).done).toBe(false);
  expect(world.read).toEqual([]);
  expect(world.calls).toEqual([]);
});

it('works on when the database has no more room, and does not keep trying', async () => {
  const original = server.askDatabase.getMockImplementation()!;
  server.askDatabase.mockImplementation(async (uid, name, body) => {
    if (name !== 'save') return original(uid, name, body);
    world.calls.push('save');
    throw new Error('HTTP 400');
  });
  const { done } = await run(Array.from({ length: 120 }, (_, i) => note(String(i), `<p>Text ${i}</p>`)));
  server.askDatabase.mockImplementation(original);
  expect(done).toBe(true);
  expect(world.device.size).toBe(120);
  expect(world.calls).toEqual(['codes', 'save']);
});

it('says so when there is more text than it may read', async () => {
  const notes = Array.from({ length: 5003 }, (_, i) => note(String(i), `<p>Text ${i}</p>`));
  const { done, last } = await run(notes);
  expect(done).toBe(true);
  expect(last).toMatchObject({ total: 5000, whole: false });
  expect(world.device.size).toBe(5000);
});

it('takes turns with other tabs', async () => {
  const request = vi.fn((_name: string, _options: object, task: () => Promise<boolean>) => task());
  vi.stubGlobal('navigator', { locks: { request } });
  const controller = new AbortController();
  expect((await run([note('a', '<p>Alpha</p>')], [], controller.signal)).done).toBe(true);
  expect(request.mock.calls[0].slice(0, 2)).toEqual(['search-codes:ann', { signal: controller.signal }]);
});

it('does not publish an incomplete response as a finished index', async () => {
  server.readOnServer.mockResolvedValueOnce([]);
  const { done, shown } = await run([note('missing', '<p>Unanswered request</p>')]);
  expect(done).toBe(false);
  expect(shown.every(({ rows }) => rows.length === 0)).toBe(true);
});
