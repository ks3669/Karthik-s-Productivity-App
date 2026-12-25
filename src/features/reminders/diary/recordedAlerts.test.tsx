// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { answerLast, names, pass, press, writing, written, writtenInFull } from '../../../core/diary/testPage';
import { close, day, open, task } from './testPage';

const PILL = task('pill1', 'Take the pill', { category: 'health', schedule: day('2027-01-05', '10:16', 'daily') });
const MUM = task('mum2', 'Call the dentist', { schedule: day('2027-01-05', '10:16') });
const whenOpened = vi.fn();

/** Both pop up a minute after the page was opened. */
beforeEach(async () => {
  whenOpened.mockClear();
  await open([PILL, MUM], whenOpened);
  await pass(59);
  await pass(11);
});
afterEach(close);

it('says which alerts popped up, with how each task stood', () => {
  const lines = writtenInFull();
  expect(lines.map(({ action, item }) => `${action} ${item}`)).toEqual(['seen.alert pill1', 'seen.alert mum2']);
  expect(lines[0].details).toEqual({
    words: 3, category: 'health', tag: 'general', due: '2027-01-05T10:16', late: 0, repeat: 'daily', age: 48, open: 2,
    guess: 'home', sure: 50
  });
});

it('says how fast each one was answered, and with what', async () => {
  expect(await press('Got it: Take the pill')).toEqual(['alert.close pill1 waited=12']);
  expect(await press('Later: Call the dentist')).toEqual(['alert.look mum2 waited=13']);
  expect(await press('1h')).toEqual(['alert.later mum2 to=1h waited=14']);
  // It comes back, and says that it is not for the first time.
  await pass(3610);
  expect(written()).toEqual(['seen.alert mum2 again=true']);
});

it('says that "Tomorrow" moves the task itself, and takes it back', async () => {
  await press('Later: Call the dentist');
  expect(await press('Tomorrow'))
    .toEqual(['alert.later mum2 change=later due=2027-01-06T10:16 due_was=2027-01-05T10:16 to=tomorrow waited=13']);
  expect(await answerLast())
    .toEqual(['last.undo', 'task.plan mum2 change=earlier due=2027-01-05T10:16 due_was=2027-01-06T10:16 from=alert how=undo']);
});

it('has one line for a tick, also when its card goes away a moment later', async () => {
  expect(await press('Mark as done: Take the pill')).toEqual(['task.done pill1 from=alert']);
  // It repeats, and they want it back for tomorrow at once.
  expect(await answerLast('also'))
    .toEqual(['last.more', 'task.next pill1 done=true due=2027-01-06T10:16 due_was=2027-01-05T10:16 from=last']);
  await pass(2);
  expect(written()).toEqual([]);
  await press('Mark as done: Call the dentist');
  expect(await answerLast()).toEqual(['last.undo', 'task.undone mum2 from=alert how=undo']);
});

it('has one line for opening the task, although that closes the alert too', async () => {
  expect(await press('View: Take the pill')).toEqual(['alert.open pill1 waited=12']);
  expect(whenOpened).toHaveBeenCalledExactlyOnceWith('reminder');
});

it('has the same line for an alert that they press outside the app', async () => {
  const shown: { onclick?: () => void }[] = [];
  vi.stubGlobal('Notification', Object.assign(function (this: object) { shown.push(this); }, { permission: 'granted' }));
  await press('Later: Take the pill', '1h');
  await pass(3610);
  expect(written()).toEqual(['seen.alert pill1 again=true']);
  await pass(5);
  expect(await writing(shown[0].onclick!)).toEqual([expect.stringMatching(/^alert\.open pill1 from=notification waited=\d+$/)]);
  expect(whenOpened).toHaveBeenCalledExactlyOnceWith('reminder');
  expect(names()).not.toContain('Got it: Take the pill');
});

it('has a line for folding all of them away, for clearing them, and for the switch', async () => {
  expect(await press('2 reminders due')).toEqual(['alert.fold count=2 to=on']);
  expect(await press('2 reminders due')).toEqual(['alert.fold count=2 to=off']);
  expect(await press('Clear all')).toEqual(['alert.close_all count=2']);
  expect(await press('More', 'Alerts on')).toEqual(['alert.switch to=off']);
  expect(await press('Alerts muted')).toEqual(['alert.switch to=on']);
});

it('leaves the alert out that only shows how one looks', async () => {
  await press('Clear all');
  expect(await press('More', 'Test alert')).toEqual([]);
  expect(await press('Got it: ')).toEqual([]);
});

it('writes nothing when an alert goes away by itself', async () => {
  written();
  // They tick it in the list. That is a line for the task, and none for its alert.
  expect(await press('Toggle reminder: Take the pill')).toEqual(['task.done pill1 from=list']);
  await pass(30);
  expect(written()).toEqual([]);
});
