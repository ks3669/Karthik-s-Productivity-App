// @vitest-environment jsdom
import type { Editor } from '@tiptap/react';
import { act, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Share } from '../../../core/contributions/api';
import { SharedWorkspace } from '../../../core/contributions/workspace';
import { finishOpenLines, withDetails } from '../../../core/diary/record';
import {
  answerLast, closePage, find, leavePage, openPage, pass, press, type, writing, written, writtenInFull
} from '../../../core/diary/testPage';
import { setHidden, where } from '../../../core/diary/where';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import type { NoteItem } from '../../../domain/notes/types';
import { NotesPage } from '../NotesPage';

vi.mock('../../../core/bridge/localBridge', () => ({ localBridgeFetch: vi.fn() }));
vi.mock('../../../core/auth/AuthContext', () => ({ useAuth: () => ({ user: null }) }));
vi.mock('../../../core/contributions/SharedNote', () => ({ SharedNote: () => 'The note of somebody else' }));

const NOW = new Date(2027, 0, 5, 20);
const LIST = '<ul data-type="taskList"><li data-type="taskItem" data-checked="false"><p>Pack</p></li></ul>';
const note = (id: string, title: string, html: string, more: Partial<NoteItem> = {}): NoteItem =>
  ({ id, title, html, createdAt: NOW.getTime() - 10 * 3_600_000, updatedAt: NOW.getTime() - 1000, ...more });
const NOTES = [
  note('trip1', 'Trip to Rome', LIST, { pinned: true }),
  note('work2', 'Work', '<p>Tell Maria about the budget</p>')
];

let share: (page?: Share) => void;
function Page() {
  const [page, setPage] = useState<Share>();
  share = setPage;
  const workspace = { uid: 'ann', page, openNote: setPage, refresh: 0 };
  return <SharedWorkspace.Provider value={workspace}><NotesPage onOpenReminders={() => {}} /></SharedWorkspace.Provider>;
}
const editor = () => (document.querySelector('.ProseMirror') as HTMLElement & { editor: Editor }).editor;

beforeEach(async () => {
  Range.prototype.getClientRects = () => [] as unknown as DOMRectList;
  Range.prototype.getBoundingClientRect = () => new DOMRect();
  await openPage(NOW, 'notes', <Page />, () => {
    localStorage.setItem('karthik_playground_seed10_v1', 'done');
    return localStore.set(STORAGE_KEYS.NOTES, NOTES);
  });
});
afterEach(() => closePage(/Rome|Pack|Maria|budget|Shopping/i));

/** Writes at the end of the open note. */
const write = (words: string) => writing(() =>
  editor().chain().setTextSelection(editor().state.doc.content.size - 1).insertContent(words).run());

describe('reading', () => {
  it('says which note, where it stood, and how long it was really on the screen', async () => {
    await act(async () => find('Work').click());
    expect(writtenInFull()).toEqual([expect.objectContaining({
      action: 'note.open', item: 'work2', details: { words: 1, chars: 27, age: 10, view: 'read', place: 2 }
    })]);
    await pass(30);
    setHidden(true);
    await pass(600); // Another tab is in front.
    setHidden(false);
    await pass(11);
    expect(await press('Back to Notes')).toEqual(['note.close work2 seconds=42 view=read']);
  });

  it('knows a note that was reached from another one', async () => {
    await press('Work', 'Edit note');
    await write(' Rome');
    await press('Done');
    await pass(1);
    // The other note has that word too, so it stands below this one now.
    expect(await press('Trip to RomePack')).toEqual([
      'note.edit work2 chars_added=5 seconds=0', 'note.close work2 seconds=4 view=edit', 'note.open trip1 from=related view=read'
    ]);
  });

  it('closes the note when the app is closed, but not when it is only hidden', async () => {
    await press('Trip to Rome');
    await pass(5);
    expect(await writing(() => finishOpenLines('hide'))).toEqual([]);
    expect(await writing(() => finishOpenLines('close'))).toEqual(['note.close trip1 seconds=5 view=read']);
    expect(await leavePage()).toEqual([]);
  });

  it('says that they looked at it as a diagram, and took a copy of that', async () => {
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText: async () => {} } });
    HTMLDialogElement.prototype.showModal = function (this: HTMLDialogElement) { this.open = true; };
    HTMLDialogElement.prototype.close = function (this: HTMLDialogElement) { this.open = false; };
    await press('Trip to Rome');
    expect(await press('Diagram')).toEqual(['note.diagram trip1']);
    expect(await press('Copy Mermaid')).toEqual(['export.run format=mmd scope=note-single']);
  });

  it('keeps shared notes apart', async () => {
    const theirs = { id: 'share7', title: 'Shopping' } as Share;
    expect(await writing(() => share(theirs))).toEqual(['share.open share7']);
    await pass(3);
    expect(await writing(() => share(undefined))).toEqual(['share.close share7 seconds=3']);
  });
});

describe('writing', () => {
  it('is one line for each sitting, with how much came and went', async () => {
    await press('Work', 'Edit note');
    await write(' today');
    await pass(20);
    await writing(() => editor().commands.setContent('<p>Tell Maria</p>', { emitUpdate: true }));
    await type('Note title', 'Work and more');
    await pass(119);
    expect(written()).toEqual([]);
    await pass(1);
    expect(written()).toEqual(['note.edit work2 chars_added=6 chars_removed=23 seconds=20 words_was=1']);
    await write(' now');
    await press('Done');
    expect(await press('Back to Notes')).toEqual(['note.edit work2 chars_added=4 seconds=0', 'note.close work2 seconds=143 view=edit']);
  });

  it('knows a line that was ticked off from words that were written', async () => {
    await press('Trip to Rome');
    expect(await press('Task item checkbox for Pack')).toEqual(['note.tick trip1']);
    expect(await press('Task item checkbox for Pack')).toEqual(['note.untick trip1']);
    expect(await press('Back to Notes')).toEqual(['note.close trip1 seconds=3 view=read']);
  });

  it('says that it was spoken', async () => {
    await press('Work', 'Edit note');
    await writing(() => withDetails({ how: 'voice' }, () => editor().commands.insertContent('today')));
    await write(' or tomorrow');
    await press('Done');
    expect((await press('Back to Notes'))[0]).toMatch(/^note.edit work2 .*how=voice/);
  });

  it('starts a new note with its first letter, and notices an empty one', async () => {
    expect(await press('New note')).toEqual([]);
    expect(await type('Note title', 'S')).toEqual([expect.stringMatching(/^note.add [-\w]{36} how=typed$/)]);
    expect(await type('Note title', 'Shopping')).toEqual([]);
    expect(await press('Back to Notes')).toEqual([
      expect.stringMatching(/^note.edit [-\w]{36} seconds=0 words_was=0$/), expect.stringMatching(/^note.close .* view=edit$/)
    ]);
    await press('New note');
    await pass(7);
    expect(await press('Back to Notes')).toEqual(['draft.drop kind=note seconds=8']);
  });

  it('knows the words that a note began with, and the ones that nothing was found for', async () => {
    await type('Write a note', 'shopping for two');
    expect(await press('Start')).toEqual([expect.stringMatching(/^note.add [-\w]{36} how=typed$/)]);
    expect(await press('Back to Notes')).toEqual([expect.stringMatching(/^note.close [-\w]{36} seconds=1 view=edit$/)]);
    await type('Search notes', 'zebra');
    await pass(2);
    expect(written()).toEqual(['search.run results=0 screen=notes words=1']);
    expect(await press('Write it')).toEqual([expect.stringMatching(/^note.add [-\w]{36} from=search how=typed$/)]);
  });
});

describe('keeping order', () => {
  it('has a line for each press', async () => {
    expect(await press('Pin note: Work')).toEqual(['note.pin work2']);
    expect(await press('Unpin note: Work')).toEqual(['note.unpin work2']);
    expect(await press('Delete note: Work')).toEqual(['note.bin work2']);
    expect(await answerLast()).toEqual(['last.undo', 'note.restore work2 how=undo']);
    await press('Delete note: Work');
    expect(await press('Recycle Bin')).toEqual(['bin.open count=1 kind=note']);
    expect(await press('Put it back: Work')).toEqual(['note.restore work2']);
    await press('Back to Notes', 'Work', 'More');
    expect(await press('Delete')).toEqual(['note.bin work2', 'note.close work2 seconds=2 view=read']);
  });

  it('says that they searched, never for what', async () => {
    await type('Search notes', 'bud');
    await pass(0.4);
    expect(await type('Search notes', 'budget')).toEqual([]);
    await pass(1.2);
    expect(written()).toEqual(['search.run results=1 screen=notes words=1']);
    await press('Clear search');
    expect(await press('Shared')).toEqual(['note.filter filter=shared']);
    // A jump to a note shows all of them again. Nobody pressed that.
    where.jumpedAt = Date.now() + 1000;
    expect(await press('All')).toEqual([]);
  });
});

describe('tasks in a note', () => {
  it('come from it, and are changed in it', async () => {
    await press('Trip to Rome');
    const [added] = await press('Make a reminder: Pack');
    expect(added).toMatch(/^task.add [-\w]{36} from=note how=note note=trip1$/);
    const made = added.split(' ')[1];
    expect(await press('Tomorrow')).toEqual([`task.plan ${made} change=set due=2027-01-06 from=note note=trip1`]);
    expect(await press('Change the reminder: Pack', 'Remove')).toEqual([`task.bin ${made} from=note note=trip1`]);
    expect(await answerLast()).toEqual(['last.undo', `task.restore ${made} from=note how=undo note=trip1`]);
    expect(await press('Toggle linked reminder: Pack')).toEqual([`task.done ${made} from=note note=trip1`]);
    expect(await press('Open reminder: Pack')).toEqual([`link.open ${made} from=note kind=task`]);
  });
});
