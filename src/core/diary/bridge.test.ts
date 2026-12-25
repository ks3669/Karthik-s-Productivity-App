// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  appendFocusLogToNotes, askToOpenNote, createReminderFromText, createScheduledRemindersBatch, setPendingFocusTask,
  setPendingHighlightTarget, startNote, toggleLinkedReminderById
} from '../bridge/playgroundBridge';
import { bringBackReminder, putOnDay, removeReminder } from '../bridge/savedReminder';
import { STORAGE_KEYS } from '../storage/keys';
import { localStore } from '../storage/localStore';
import { getLocalStorageJson, setActiveUserScopeId } from '../storage/scope';
import { recordSharedJump } from './bridge';
import { setDiaryKeeper } from './record';
import { where } from './where';

const REST = { jumpedAt: 0, focusAt: 0, roundKeptAt: 0, madeNote: '', screen: 'home' as const, command: false, found: null };
let lines: [string, string | undefined, Record<string, unknown> | undefined][];
const tasks = () => getLocalStorageJson<{ id: string }[]>(STORAGE_KEYS.REMINDERS, []);
const task = (id: string, title: string, steps: string[] = []) => ({
  id, title, tag: 'General', completed: false, category: 'work',
  subReminders: steps.map((step, n) => ({ id: `step${n + 1}`, title: step, completed: false }))
});

beforeEach(async () => {
  localStorage.clear();
  Object.assign(where, REST);
  setActiveUserScopeId('ann');
  await localStore.set(STORAGE_KEYS.REMINDERS, [task('report1', 'Write the report', ['first page']), task('call2', 'Call Sam')]);
  lines = [];
  setDiaryKeeper({ take: (_uid, { action, item, details }) => { lines.push([action, item, details]); }, settle: async () => {} });
});
afterEach(() => {
  expect(JSON.stringify(lines)).not.toMatch(/report |Sam|Rome|Maria/i);
  setDiaryKeeper(null);
  setActiveUserScopeId(null);
  Object.assign(where, REST);
  vi.useRealTimers();
});

it('says where someone came from when they go to an item', () => {
  where.found = { tasks: ['a1', 'report1'], notes: ['trip3'] };
  setPendingHighlightTarget('reminder', 'report1');
  where.command = true;
  askToOpenNote('trip3');
  where.command = false;
  where.found = null;
  setPendingHighlightTarget('pomodoro');
  setPendingHighlightTarget('reminder', 'report1');
  for (const [screen, view] of [['reminder', 'notes'], ['notes', 'reminder'], ['reminder', 'reminder']] as const) {
    where.screen = screen;
    setPendingHighlightTarget(view, 'item9');
  }
  expect(lines).toEqual([
    ['search.open', 'report1', { kind: 'task', place: 2, results: 3, screen: 'home' }],
    ['search.open', 'trip3', { kind: 'note', place: 1, results: 3, screen: 'home', from: 'command' }],
    ['summary.open', undefined, { screen: 'pomodoro' }],
    ['summary.open', 'report1', { screen: 'reminder' }],
    ['link.open', 'item9', { kind: 'note', from: 'task' }],
    ['link.open', 'item9', { kind: 'task', from: 'note' }]
  ]);
  expect(Date.now() - where.jumpedAt).toBeLessThan(1000);
});

it('knows a shared note that a search found from one that they chose in the list', () => {
  recordSharedJump('share7');
  expect([lines, where.jumpedAt]).toEqual([[], 0]);
  where.found = { tasks: [], notes: ['trip3', 'share7'] };
  where.screen = 'notes';
  recordSharedJump('share7');
  expect(lines).toEqual([['search.open', 'share7', { kind: 'note', place: 2, results: 2, screen: 'notes' }]]);
  expect(where.jumpedAt).toBeGreaterThan(0);
  Object.assign(where, REST);
  recordSharedJump('trip3', true);
  expect([lines.length, where.jumpedAt > 0]).toEqual([1, true]);
});

it('knows which task went to the timer, and leaves out what was only typed', () => {
  setPendingFocusTask('Write the report: first page');
  where.command = true;
  setPendingFocusTask('Think about Maria');
  where.command = false;
  where.screen = 'reminder';
  setPendingFocusTask('Call Sam');
  expect(lines).toEqual([
    ['focus.ask', 'report1', { words: 3, category: 'work', tag: 'general', steps: 1, steps_done: 0, open: 2, step: 'step1', from: 'card' }],
    ['focus.ask', undefined, { words: 3, from: 'command' }],
    ['focus.ask', 'call2', { words: 2, category: 'work', tag: 'general', open: 2 }]
  ]);
  expect(Date.now() - where.focusAt).toBeLessThan(1000);
});

it('has one line for a note that they begin on Home, and none for the opening that comes with it', async () => {
  const id = await startNote('call Maria about Rome');
  expect(lines).toEqual([['note.add', id, { words: 4, chars: 0, age: 0, how: 'typed', from: 'home' }]]);
  expect(where.madeNote).toBe(id);
  await appendFocusLogToNotes('Write the report', 25);
  // The question that they answered has the line.
  expect([lines.length, where.roundKeptAt > 0]).toEqual([1, true]);
});

it('has a line for each task that was made outside the Reminders page', async () => {
  const from = { sourceNoteId: 'trip3', sourceNoteTitle: 'Rome' };
  await createReminderFromText('Book the hotel in Rome', { noteId: 'trip3', noteTitle: 'Rome' });
  await createReminderFromText('Ask Maria');
  await createScheduledRemindersBatch([
    { title: 'Tickets', date: '2027-01-05', time: null, tag: 'Today', ...from }, { title: 'Bags', date: null, time: null, tag: 'General', ...from }
  ]);
  await createScheduledRemindersBatch([{ title: 'Pay the invoice', date: null, time: null, tag: 'Urgent' }]);
  expect(lines.map(([action, , details]) => [action, details!.how, details!.words, details!.note])).toEqual([
    ['task.add', 'note', 5, 'trip3'], ['task.add', 'typed', 2, undefined],
    ['task.add', 'checklist', 1, 'trip3'], ['task.add', 'checklist', 1, 'trip3'], ['task.add', 'mail', 3, undefined]
  ]);
  expect(lines[3][2]).toMatchObject({ tag: 'general', open: 6 });
  const ids = tasks().map(({ id }) => id);
  expect(lines.every(([, id]) => ids.includes(id!))).toBe(true);
});

it('has a line for each change to a task next to the note it came from', async () => {
  vi.useFakeTimers({ now: new Date(2027, 0, 5, 9), toFake: ['Date'] });
  await putOnDay('call2', '2027-01-06', new Date());
  await putOnDay('call2', '2027-01-09', new Date());
  await removeReminder('call2');
  await bringBackReminder('call2');
  expect(lines.map(([action, id, { change, due, due_was, from } = {}]) => [action, id, change, due, due_was, from])).toEqual([
    ['task.plan', 'call2', 'set', '2027-01-06', undefined, 'note'],
    ['task.plan', 'call2', 'later', '2027-01-09', '2027-01-06', 'note'],
    ['task.bin', 'call2', undefined, '2027-01-09', undefined, 'note'],
    ['task.restore', 'call2', undefined, '2027-01-09', undefined, 'note']
  ]);
  await removeReminder('gone9');
  await putOnDay('gone9', '2027-01-06', new Date());
  expect(lines).toHaveLength(4);
});

it('knows a tick next to a note', async () => {
  await toggleLinkedReminderById('call2');
  await toggleLinkedReminderById('call2');
  expect(lines).toEqual([
    ['task.done', 'call2', { words: 2, category: 'work', tag: 'general', open: 2, from: 'note' }],
    ['task.undone', 'call2', { words: 2, category: 'work', tag: 'general', open: 1, from: 'note' }]
  ]);
});

it('does its work also when the tasks are damaged', async () => {
  await localStore.set(STORAGE_KEYS.REMINDERS, [null, task('call2', 'Call Sam')]);
  expect(() => setPendingFocusTask('Call Sam')).not.toThrow();
  await expect(putOnDay('call2', '2027-01-06', new Date())).resolves.toBeTruthy();
});
