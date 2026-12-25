// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  answerLast, closePage, key, leavePage, openPage, pass, press, type, writing, written
} from '../../core/diary/testPage';
import { finishOpenLines } from '../../core/diary/record';
import { setHidden } from '../../core/diary/where';
import { STORAGE_KEYS } from '../../core/storage/keys';
import { localStore } from '../../core/storage/localStore';
import type { ReminderItem } from '../../domain/reminders/types';
import { rememberNotToday } from '../../features/home/components/notToday';
import { HomeWithReminders } from '../HomeWithReminders';

vi.mock('../../core/auth/AuthContext', async (original) => ({
  ...(await original<typeof import('../../core/auth/AuthContext')>()), useAuth: () => ({ user: null, status: 'guest' })
}));

/** Tuesday, a quarter past ten. */
const NOW = new Date(2027, 0, 5, 10, 15);
const task = (id: string, title: string, date: string | null = null, time: string | null = null) => ({
  id, title, tag: 'General', completed: false, subReminders: [], createdAt: NOW.getTime() - 48 * 3_600_000,
  schedule: date || time ? { date, time, repeat: 'none' } : null
}) as unknown as ReminderItem;
const TASKS = [
  task('plants1', 'Water the plants', '2027-01-04'), task('meet2', 'Team meeting', '2027-01-05', '08:00'),
  task('c3', 'Call the dentist'), task('c4', 'Call mom back'), task('c5', 'Call the plumber'),
  task('report6', 'Write the report', '2027-01-05', '15:00'), task('trip7', 'Pack for the trip', '2027-01-06')
];
const TIMER = { minutesToday: 0, task: '', rounds: 0, minutes: 25 };
const onSelect = vi.fn();
const open = (tasks = TASKS) => openPage(NOW, 'home',
  <HomeWithReminders timer={TIMER} prefetchService={() => {}} onSelect={onSelect} onOpenPalette={() => {}} />,
  async () => {
    rememberNotToday(null);
    onSelect.mockClear();
    await localStore.set(STORAGE_KEYS.REMINDERS, tasks);
    await localStore.set(STORAGE_KEYS.NOTES, []);
  });

beforeEach(() => open());
afterEach(() => closePage(/\b(water|plants|meeting|dentist|mom|plumber|report|trip|milk)\b/i));

describe('the card with a good place to start', () => {
  it('says what it offered once somebody can have read it, and what they thought of it', async () => {
    await pass(1);
    expect(await press('Pick another')).toEqual(['offer.swap plants1 count=1 kind=late waited=3']);
    await pass(0.9);
    expect(written()).toEqual([]);
    await pass(0.1);
    expect(written()).toEqual(['seen.offer c3 count=3 kind=batch']);
    expect(await press('Hide until tomorrow')).toEqual(['offer.later c3 count=3 kind=batch waited=2']);
    expect(await answerLast()).toEqual(['last.undo']);
  });

  it('counts nothing as seen in a tab that nobody looks at', async () => {
    await press('Pick another');
    const look = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const turn = () => writing(() => { setHidden(document.visibilityState === 'hidden'); document.dispatchEvent(new Event('visibilitychange')); });
    await turn();
    await pass(600);
    expect(written()).toEqual([]);
    look.mockReturnValue('visible');
    await turn();
    await pass(1);
    expect(written()).toEqual(['seen.offer c3 count=3 kind=batch']);
    // Those ten minutes were no time to think about it.
    expect(await press('Pick another')).toEqual(['offer.swap c3 count=3 kind=batch waited=2']);
    look.mockRestore();
  });

  it('is a place where a task is done or moved', async () => {
    expect(await press('Already done')).toEqual(['task.done plants1 from=card']);
    expect(await answerLast()).toEqual(['last.undo', 'task.undone plants1 from=home how=undo']);
    expect(await press('Saturday')).toEqual(['task.plan plants1 change=later due=2027-01-09 due_was=2027-01-04 from=card']);
  });

  it('follows the two minutes, also while they are on another page', async () => {
    expect(await press('Start 2 minutes')).toEqual(['ignite.start plants1 from=card kind=late waited=2']);
    expect(await press('Pause')).toEqual(['ignite.pause plants1 from=card to=on']);
    expect(await press('Resume')).toEqual(['ignite.pause plants1 from=card to=off']);
    expect(await press('Done')).toEqual(['task.done plants1 from=card', 'ignite.stop plants1 from=card seconds=3 why=done']);
    await answerLast();
    await press('Start 2 minutes');
    expect(await press('Stop')).toEqual(['ignite.stop plants1 from=card seconds=1 why=parked']);
    await press('Start 2 minutes');
    expect(await leavePage()).toEqual([]);
    await pass(30);
    expect(await writing(() => finishOpenLines('hide'))).toEqual([]);
    expect(await writing(() => finishOpenLines('close'))).toEqual(['ignite.stop plants1 from=card seconds=30 why=closed']);
  });

  it('follows a round of several', async () => {
    await press('Pick another');
    await pass(1);
    expect(await press('Start 2 minutes')).toEqual(['sprint.start count=3 from=card kind=batch waited=2']);
    expect(await press('Skip')).toEqual(['sprint.skip c3 from=card place=1']);
    expect(await press('Done')).toEqual(['task.done c4 from=card']);
    expect(await press('Keep going')).toEqual(['focus.ask c5 from=card', 'sprint.stop count=1 from=card seconds=3 why=kept_going']);
    expect(onSelect).toHaveBeenCalledExactlyOnceWith('pomodoro');
  });
});

describe('the list and the line on Home', () => {
  it('has a line for a tick and for going to a task', async () => {
    expect(await press('Toggle reminder: Team meeting')).toEqual(['task.done meet2 from=home']);
    expect(await press('Pack for the trip')).toEqual(['summary.open trip7 screen=reminder']);
  });

  it('knows finding something from adding it', async () => {
    await type('Search', 'plumb');
    await pass(2);
    expect(written()).toEqual(['search.run results=1 screen=home words=1']);
    expect(await key('Search', 'Enter')).toEqual(['search.open c5 kind=task place=1 results=1 screen=home']);
    await type('Search', 'Buy milk');
    const [searched, added] = await press('Remind me: ');
    expect([searched, added]).toEqual([
      'search.run results=0 screen=home words=2', expect.stringMatching(/^task.add [-\w]{36} from=home how=typed$/)
    ]);
    expect(await answerLast()).toEqual(['last.undo', `task.bin ${added.split(' ')[1]} from=home how=undo`]);
    await type('Search', 'Milk for the trip');
    await pass(2);
    expect(await press('Start a note: ')).toEqual([expect.stringMatching(/^note.add [-\w]{36} from=home how=typed$/)]);
  });
});
