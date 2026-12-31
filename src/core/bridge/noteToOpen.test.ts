// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { askToOpenNote, consumeNoteToOpen, startNote } from './playgroundBridge';

vi.mock('./localBridge', () => ({ localBridgeFetch: vi.fn() }));

const trip = { id: '1', title: 'Trip', html: '<p>Two nights by the lake</p>', updatedAt: 1 };
const saved = () => localStore.get<Array<typeof trip>>(STORAGE_KEYS.NOTES, []);
const anywhere = () => true;
const later = (ms: number) => {
  const now = Date.now();
  vi.spyOn(Date, 'now').mockReturnValue(now + ms);
};

beforeEach(async () => {
  localStorage.clear();
  consumeNoteToOpen(anywhere);
  await localStore.set(STORAGE_KEYS.NOTES, [trip]);
});
afterEach(() => void vi.restoreAllMocks());

describe('a note that another page asks for', () => {
  it('is handed over once, to read or to write in, and the last one that was asked for counts', () => {
    askToOpenNote('1', true);
    askToOpenNote('2');
    expect(consumeNoteToOpen(anywhere)).toEqual({ id: '2', isWriting: false });
    expect(consumeNoteToOpen(anywhere)).toBeNull();
  });

  it('waits for the list, but not for long', () => {
    askToOpenNote('1');
    expect(consumeNoteToOpen(() => false)).toBeNull();
    expect(consumeNoteToOpen((id) => id === '1')).toEqual({ id: '1', isWriting: false });

    askToOpenNote('1');
    later(16_000);
    expect(consumeNoteToOpen(anywhere)).toBeNull();
  });
});

describe('a note that is started on another page', () => {
  it('is saved with the words as its title, before the others, and opens to write in', async () => {
    const told = vi.fn();
    window.addEventListener('playground:notes-updated', told, { once: true });
    const id = await startNote('  call   the plumber ');
    expect(await saved()).toEqual([expect.objectContaining({ id, title: 'Call the plumber', html: '' }), trip]);
    expect(told).toHaveBeenCalledOnce();
    expect(consumeNoteToOpen(anywhere)).toEqual({ id, isWriting: true });
  });

  it('keeps every letter of a long text in the note, with its beginning as the title', async () => {
    const long = `Dear Anna, <b>here</b> is what we talked about: ${'the boiler, the window and the door, '.repeat(30)}and that is all?`;
    const id = await startNote(long);
    const note = (await saved())[0];
    expect(note).toMatchObject({ id, title: 'Dear Anna, <b>here</b> is what we talked about: the boiler, the window and the…' });
    const page = document.createElement('div');
    page.innerHTML = note.html;
    expect(page.textContent).toBe(long);
    expect(page.querySelector('b')).toBeNull();
    // Up to the longest title that a shared note can have, the words are the title.
    await startNote('w'.repeat(160));
    expect((await saved())[0]).toMatchObject({ title: `W${'w'.repeat(159)}`, html: '' });
  });

  it('keeps every pasted line as a line, with the first one as its title', async () => {
    await startNote('\nChapter 1: Lattices\r\n\r\n  a <b> b\n\nChapter 2\n');
    expect((await saved())[0]).toMatchObject({ title: 'Chapter 1: Lattices', html: '<p>  a &lt;b&gt; b</p><p></p><p>Chapter 2</p>' });
    // One that is too long for a title stands in the note as well.
    const long = `${'word '.repeat(60)}end`;
    await startNote(`${long}\nnext`);
    expect((await saved())[0].html).toBe(`<p>${long}</p><p>next</p>`);
  });

  it('is nothing without words', async () => {
    expect(await startNote('   ')).toBeNull();
    expect(await saved()).toEqual([trip]);
    expect(consumeNoteToOpen(anywhere)).toBeNull();
  });

  it('says so when it was not saved, so that the words can stay where they were typed', async () => {
    vi.spyOn(localStore, 'change').mockResolvedValue(undefined);
    expect(await startNote('call the plumber')).toBeNull();
    expect(consumeNoteToOpen(anywhere)).toBeNull();
  });

  it('is in the list like every other note when nobody goes to Notes', async () => {
    const id = await startNote('call the plumber');
    later(16_000);
    expect(consumeNoteToOpen(anywhere)).toBeNull();
    expect((await saved()).map((note) => note.id)).toEqual([id, '1']);
  });
});
