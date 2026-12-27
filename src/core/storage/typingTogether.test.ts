// @vitest-environment jsdom
import { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { showText } from '../../features/notes/utils/noteEditor';
import { normalizeLegacyNoteHtml } from '../../features/notes/utils/noteHtml';
import { createNoteTipTapExtensions, storedHtml } from '../../features/notes/utils/tiptapConfig';
import { STORAGE_KEYS as K } from './keys';

/**
 * Two people write in one note at the same time, on a laptop and on a phone, letter by letter. Now
 * and then one of them thinks for a while, or goes on in another tab. What puts the changes together
 * is the real code. The server, the way there, the messages between tabs and the clock are made up,
 * so a minute takes no time, and every run can be repeated by its number.
 */
interface Note { id: string; title: string; html: string; updatedAt: number }
interface Lists { items: Note[]; bin: Note[] }
type Tab = Awaited<ReturnType<typeof openTab>>;

const LAPTOP = '123 456 789';
const PHONE = 'QRS TUQ SRT';
const box = (words: string, checked = false) => `<li data-checked="${checked}" data-type="taskItem"><label>` +
  `<input type="checkbox"${checked ? ' checked="checked"' : ''}><span></span></label><div><p>${words}</p></div></li>`;
const STARTS = { rows: '<p>Plan</p><p>End</p>', boxes: `<ul data-type="taskList">${box('Plan')}${box('End')}</ul>` };

let tabs: Tab[] = [];
let cloud: Lists & { version: number };
let now = 0;
let jobs: { at: number; run: () => void }[] = [];
const later = (ms: number, run: () => void) => void jobs.push({ at: now + ms, run });

async function openTab(device: string) {
  const memory = new Map<string, unknown>();
  const unsent = new Map<string, number>();
  let stamp = 0;
  const channel = {
    onmessage: (_: { data: unknown }) => {},
    // The other tabs of this device hear it a few milliseconds later, one message after the other.
    postMessage: (data: unknown) => tabs.filter((other) => other !== tab && other.device === device).forEach((other) => other.tell(structuredClone(data)))
  };
  const forget: (() => void)[] = [];
  vi.resetModules();
  vi.doMock('./scope', () => ({ getActiveUserScopeId: () => 'ann', onAccountLeft: (job: () => void) => forget.push(job) }));
  vi.doMock('./accountStore', () => ({
    getAccountValue: (_: string, key: string) => structuredClone(memory.get(key)),
    putAccountValue: (_: string, key: string, value: unknown) => void memory.set(key, value),
    changeAccountValue: (_: string, key: string, value: unknown) => Boolean(memory.set(key, value) && unsent.set(key, stamp += 1)),
    getUnsent: () => Object.fromEntries(unsent), markUnsent: (_: string, key: string) => void unsent.set(key, stamp += 1),
    markUploaded: (_: string, stamps: Record<string, number>) => Object.entries(stamps).forEach(([key, at]) => unsent.get(key) === at && unsent.delete(key))
  }));
  vi.stubGlobal('BroadcastChannel', class { constructor() { return channel; } });
  const [lists, messages, server] = await Promise.all([import('./accountLists'), import('./workspaceTabs'), import('./serverCopy')]);
  const current = () => ({ items: memory.get(K.NOTES) as Note[], bin: (memory.get(K.NOTES_TRASH) ?? []) as Note[] });
  let shown: Note[] = [];
  let [seen, typedAt, heardAt, isBusy, isWaiting] = [0, -Infinity, 0, false, false];
  /** What `localStore.ts` does with news from the server, and with what another tab says about it. */
  const take = (news: typeof cloud, isDownload: boolean) => {
    if (news.version <= seen) return;
    messages.sendNow();
    lists.joinServerLists('ann', K.NOTES, structuredClone({ items: news.items, bin: news.bin }), isDownload);
    seen = news.version;
    server.markHeard();
  };
  const tellServer = (news: typeof cloud) => messages.tellServerRows('ann', [{ key: K.NOTES, value: news }]);
  const tab = {
    device, unsent, current,
    begin() {
      forget.forEach((job) => job());
      [unsent, memory].forEach((map) => map.clear());
      [seen, typedAt, heardAt, isBusy, isWaiting] = [0, -Infinity, 0, false, false];
      take(cloud, true);
      shown = current().items;
    },
    tell(data: unknown) {
      heardAt = Math.max(heardAt, now + 1 + roll(15));
      later(heardAt - now, () => channel.onmessage({ data }));
    },
    /** Downloads what is new, like every open app does once in a while. */
    look(then?: () => void) {
      if (isBusy) return later(50, () => tab.look(then));
      isBusy = true;
      later(way(), () => {
        const answer = structuredClone(cloud);
        later(way(), () => {
          isBusy = false;
          const isNews = answer.version > seen;
          take(answer, true);
          if (isNews) tellServer(answer);
          then?.();
        });
      });
    },
    /** Sends the note a moment after a change. The server takes it only from somebody who has seen what is there. */
    upload() {
      if (isBusy) return later(50, tab.upload);
      if (!unsent.size) return;
      isBusy = true;
      messages.sendNow();
      const made = { key: K.NOTES, names: server.noteMade(K.NOTES, current()) };
      messages.tellMade('ann', made);
      server.markSent(K.NOTES);
      const [sent, stamps, known] = [structuredClone(current()), Object.fromEntries(unsent), seen];
      later(way(), () => {
        const isTaken = cloud.version === known;
        if (isTaken) cloud = { ...structuredClone(sent), version: known + 1 };
        const saved = structuredClone(cloud);
        later(way(), () => {
          isBusy = false;
          if (!isTaken) {
            server.markRefused(K.NOTES);
            messages.tellMade('ann', { ...made, isRefused: true });
            return tab.look(tab.upload);
          }
          if (saved.version <= seen) return;
          seen = saved.version;
          server.setServerLists(K.NOTES, sent, current());
          tellServer(saved);
          Object.entries(stamps).forEach(([key, at]) => unsent.get(key) === at && unsent.delete(key));
        });
      });
    },
    uploadSoon() {
      if (isWaiting || !unsent.size) return;
      isWaiting = true;
      later(200 + roll(1500), () => { isWaiting = false; tab.upload(); });
    },
    /** What the page shows. The note somebody types in stays as it is until two seconds after the last key. */
    page() {
      const own = now - typedAt < 2000 && shown.find(({ id }) => id === 'n1');
      shown = current().items.map((note) => (own && note.id === 'n1' ? own : note));
      return shown.find(({ id }) => id === 'n1')!.html;
    },
    put(html: string, isTyping: boolean, ahead = 0) {
      const before = shown;
      shown = before.map((note) => (note.id === 'n1' ? { ...note, html, updatedAt: now + ahead } : note));
      if (isTyping) typedAt = now;
      lists.changeAccountList('ann', K.NOTES, { items: before }, { items: shown });
    }
  };
  messages.connectTabs({
    onRows: (uid, _from, rows) => void lists.mergeTabList(uid, K.NOTES, new Map(rows.map((row) => [row.key, row]))),
    onServer: (_uid, [{ value }]) => take(value as typeof cloud, false),
    onMade: server.hearMade, onAsked: () => {}, onSaved: () => {}
  });
  return tab;
}

/** The same numbers every time, so that a failure can be repeated. */
let state = 0;
const roll = (sides: number) => {
  state = (state * 1664525 + 1013904223) >>> 0;
  return Math.floor((state / 2 ** 32) * sides);
};
/** To the server or back. */
const way = () => 20 + roll(150);

/** The next letter goes where the cursor is: behind what was written so far. */
function withLetter(html: string, phrase: string, count: number, place: number): string {
  const letter = phrase[count];
  if (!count) {
    const row = html.includes('taskList') ? html.replace('</ul>', `${box(letter)}</ul>`) : `${html}<p>${letter}</p>`;
    return [html.replace(/(Plan[^<]*)</, `$1 ${letter}<`), html.replace(/(End[^<]*)</, `$1 ${letter}<`), row, html.replace('Plan', `${letter} Plan`)][place];
  }
  for (let from = 0; from < count; from += 1) {
    const at = html.indexOf(phrase.slice(from, count));
    if (at >= 0) return html.slice(0, at + count - from) + letter + html.slice(at + count - from);
  }
  return expect.fail(`"${phrase.slice(0, count)}" is not on the page any more: ${html}`);
}

/** Runs everything that is planned, in its order. Until nobody has anything left to do. */
function letTimePass() {
  for (let steps = 0; jobs.length; steps += 1) {
    if (steps > 5000) expect.fail('It never comes to an end.');
    const job = jobs.reduce((first, one) => (one.at < first.at ? one : first));
    jobs.splice(jobs.indexOf(job), 1);
    now = job.at;
    job.run();
    tabs.forEach((tab) => tab.uploadSoon());
  }
}

beforeAll(() => {
  // The messages between tabs wait for a moment. Here, that is one of the jobs.
  vi.spyOn(window, 'setTimeout').mockImplementation(((run: () => void, ms: number) => { later(ms, run); return 1; }) as never);
  vi.spyOn(window, 'clearTimeout').mockImplementation(() => {});
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
beforeEach(() => { jobs = []; });

function begin(html: string) {
  now = 100_000;
  cloud = { items: [{ id: 'n1', title: 'Plan', html, updatedAt: 1 }, { id: 'n2', title: 'Other', html: '<p>Other</p>', updatedAt: 1 }], bin: [], version: 1 };
  tabs.forEach((tab) => tab.begin());
}

/** Everybody writes to the end, and then looks twice at what the others did. */
function end() {
  letTimePass();
  for (const tab of [...tabs, ...tabs]) { tab.look(); letTimePass(); }
}

function checkAllSame(story: string) {
  expect(cloud.items, story).toHaveLength(2);
  const words = ({ items, bin }: Lists) => [...items, ...bin].map(({ updatedAt: _, ...note }) => note);
  for (const tab of tabs) {
    expect(words(tab.current()), story).toEqual(words(cloud));
    expect(tab.unsent.size, story).toBe(0);
  }
}

it.each<[string, string[], boolean]>([
  ['a laptop and a phone', ['laptop', 'phone'], false],
  ['a laptop with a second tab, and a phone', ['laptop', 'laptop', 'phone'], false],
  ['a laptop, going on in its other tab now and then, and a phone', ['laptop', 'laptop', 'phone'], true],
  ['two tabs on each of them', ['laptop', 'laptop', 'phone', 'phone'], true]
])('one note has every word of both: %s', async (_name, devices, switches) => {
  tabs = [];
  for (const device of devices) tabs.push(await openTab(device));
  for (const [kind, html] of Object.entries(STARTS)) {
    // The clock of the phone is right, or a minute wrong.
    for (const ahead of [0, 60_000, -60_000]) {
      for (let run = 1; run <= 25; run += 1) {
        state = run * 7919;
        begin(html);
        const [laptop, phone] = [tabs[0], tabs.at(-1)!];
        const places = [roll(4), roll(4)];
        const type = (tab: Tab, phrase: string, place: number, count = 0) => {
          if (count === phrase.length) return;
          tab.put(withLetter(tab.page(), phrase, count, place), true, tab.device === 'phone' ? ahead : 0);
          const rests = !roll(12);
          const other = rests && switches && tabs.find((one) => one !== tab && one.device === tab.device);
          later(rests ? 2500 : 60 + roll(200), () => type(other || tab, phrase, place, count + 1));
        };
        later(roll(1500), () => type(laptop, LAPTOP, places[0]));
        later(roll(1500), () => type(phone, PHONE, places[1]));
        if (kind === 'boxes') later(roll(3000), () => {
          const last = laptop.page().lastIndexOf('<li data-checked="false"');
          laptop.put(laptop.page().slice(0, last) + laptop.page().slice(last).replace('"false"', '"true"').replace('type="checkbox"', '$& checked="checked"'), false);
        });
        for (const tab of [...tabs, ...tabs]) later(roll(5000), () => tab.look());
        end();

        const story = `run ${run} with ${kind}, clock ${ahead}: ${cloud.items.map((note) => note.html.replace(/<[^>]*>/g, ' ')).join(' || ')}`;
        const text = cloud.items.map((note) => note.html.replace(/<[^>]*>/g, ' ')).join(' ');
        expect(text.match(/\d+/g)?.sort(), story).toEqual(LAPTOP.split(' '));
        expect(text.match(/[Q-U]+/g)?.sort(), story).toEqual(PHONE.split(' ').sort());
        if (kind === 'boxes') expect(cloud.items[0].html, story).toContain('data-checked="true"');
        checkAllSame(story);
      }
    }
  }
}, 60_000);

/** Full of the same short words, so that one could be taken for the other. */
const SENTENCES = [
  'Take the umbrella and a map to the station.', 'The bread is in the bag and the milk is in the car.', 'I need a tent, a lamp and a mat.',
  'Buy milk and bread and a bag of tea', 'the key is in the red bag', 'We meet at the station at nine and take the train.',
  'and two more of the big ones', 'No, I take the bus to the station', 'It is in the car, not in the bag', 'to do: call the bank and the shop'
];
const PLACES = ['behind the first row', 'behind the last row', 'in a new row', 'in front of the first row'];

/** Puts the cursor there. Returns what somebody types who begins a sentence there. */
function sitDown(editor: Editor, place: number, sentence: string): string {
  const rows: number[][] = [];
  editor.state.doc.descendants((node, at) => { if (node.isTextblock && node.content.size) rows.push([at + 1, at + 1 + node.content.size]); });
  const [start, end] = (place === 1 || place === 2 ? rows.at(-1) : rows[0])!;
  editor.view.dispatch(editor.state.tr.setSelection(TextSelection.create(editor.state.doc, place === 3 ? start : end)));
  if (place === 2 && !editor.commands.splitListItem('taskItem')) editor.commands.splitBlock();
  return [` ${sentence}`, ` ${sentence}`, sentence, `${sentence} `][place];
}

// In parts, so that a slow computer gets through each of them in time.
describe.each([1, 9, 17, 25])('one note has every word of two sentences that were typed in the editor, from run %i', (from) => it.each([
  ['a laptop and a phone', ['laptop', 'phone']], ['a laptop with a second tab, and a phone', ['laptop', 'laptop', 'phone']]
])('%s', async (_name, devices) => {
  tabs = [];
  for (const device of devices) tabs.push(await openTab(device));
  for (let run = from; run < from + 8; run += 1) {
    state = run * 7919;
    const html = Object.values(STARTS)[run % 2];
    begin(html);
    const first = roll(SENTENCES.length);
    // Every second time both write at the same place, because that is the hardest.
    const place = Math.floor(run / 2) % 4;
    const people = [
      { tab: tabs[0], sentence: SENTENCES[first], place },
      { tab: tabs.at(-1)!, sentence: SENTENCES[(first + 1 + roll(SENTENCES.length - 1)) % SENTENCES.length], place: run % 4 < 2 ? place : roll(4) }
    ].map((one) => ({ ...one, shown: html, phrase: '', editor: new Editor({ content: html, extensions: createNoteTipTapExtensions() }) }));
    for (const person of people) {
      const { tab, editor } = person;
      const type = (count: number) => {
        const page = tab.page();
        if (page !== person.shown) showText(editor, normalizeLegacyNoteHtml(page));
        if (!count) person.phrase = sitDown(editor, person.place, person.sentence);
        if (count === person.phrase.length) return;
        editor.view.dispatch(editor.state.tr.insertText(person.phrase[count]));
        person.shown = storedHtml(editor);
        tab.put(person.shown, true);
        later(roll(14) ? 60 + roll(150) : 2500, () => type(count + 1));
      };
      later(roll(2500), () => type(0));
    }
    for (const tab of [...tabs, ...tabs]) later(roll(6000), () => tab.look());
    end();
    people.forEach(({ editor }) => editor.destroy());

    const wordsIn = (text: string) => text.replace(/<[^>]*>/g, ' ').match(/[A-Za-z]+/g)?.sort();
    const story = `run ${run}, ${people.map((one) => `"${one.sentence}" ${PLACES[one.place]}`).join(', ')}: ${cloud.items[0].html}`;
    expect(wordsIn(cloud.items[0].html), story).toEqual(wordsIn([html, ...people.map(({ sentence }) => sentence)].join(' ')));
    checkAllSame(story);
  }
}, 60_000));
