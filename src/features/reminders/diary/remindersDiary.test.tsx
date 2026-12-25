// @vitest-environment jsdom
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { finishOpenLines } from '../../../core/diary/record';
import {
  answerLast, find, key, leavePage, names, pass, press, type, writing, written, writtenInFull
} from '../../../core/diary/testPage';
import { STORAGE_KEYS } from '../../../core/storage/keys';
import { localStore } from '../../../core/storage/localStore';
import { page } from './page';
import { close, day, open, task, TASKS } from './testPage';

/*
 * The real page, and its real buttons. Each line is written in short here: what was done, with which
 * task, and what else is in the line besides the facts about that task.
 */
beforeEach(() => open());
afterEach(close);

describe('a press on a task', () => {
  it('is one line, with how the task stood until then', async () => {
    await press('Toggle reminder: Call the bank');
    await answerLast();
    await act(async () => find('Toggle reminder: Call the bank').click());
    expect(writtenInFull()).toEqual([expect.objectContaining({
      action: 'task.done', item: 'bank2',
      details: {
        words: 3, category: 'finance', tag: 'general', due: '2027-01-04T09:00', late: 25 * 60 + 15, moves: 3, age: 48,
        open: 4, overdue: 2, guess: 'home', sure: 50, from: 'list'
      }
    })]);
  });

  it('is there for ticking, deleting and taking either back', async () => {
    expect(await press('Toggle reminder: Call the bank')).toEqual(['task.done bank2 from=list']);
    expect(await answerLast()).toEqual(['last.undo', 'task.undone bank2 from=done_list how=undo']);
    expect(await press('Completed', 'Toggle reminder: Buy stamps')).toEqual(['task.undone old5 from=done_list']);
    expect(await press('Delete reminder: Go to the gym')).toEqual(['task.bin gym3 from=list']);
    expect(await answerLast()).toEqual(['last.undo', 'task.restore gym3 how=undo']);
    expect(await press('Delete reminder: Go to the gym')).toEqual(['task.bin gym3 from=list']);
    expect(await press('Recycle Bin')).toEqual(['bin.open count=1 kind=task']);
    expect(await press('Put it back: Go to the gym')).toEqual(['task.restore gym3']);
  });

  it('says how many words there are now, and never the words', async () => {
    expect(await press('Go to the gym')).toEqual([]);
    await type('Edit reminder title', 'Go to the pool with Tom');
    await key('Edit reminder title', 'Enter');
    await press('Look at trains');
    expect(await type('Edit sub-reminder title', 'Look at trains and buses')).toEqual([]);
    expect(await key('Edit sub-reminder title', 'Enter')).toEqual(['step.rename trip4 from=list step=step1 words_was=3']);
  });

  it('is a look when they opened the words and left them as they were', async () => {
    await press('Go to the gym');
    await pass(3);
    await key('Edit reminder title', 'Enter');
    await pass(1);
    expect(written()).toEqual(['task.look gym3 from=list part=title seconds=3']);
    await press('Go to the gym');
    await type('Edit reminder title', 'Something else');
    await key('Edit reminder title', 'Escape');
    await pass(1);
    expect(written()).toEqual(['task.look gym3 from=list part=title seconds=0']);
  });

  it('is there for steps, also which one', async () => {
    expect(await press('Toggle sub-reminder: Look at trains')).toEqual(['step.done trip4 from=list step=step1']);
    await press('Add a step to: Plan the trip');
    await type('New step', 'Book a hotel');
    const [added] = await key('New step', 'Enter');
    expect(added).toMatch(/^step.add trip4 from=list how=typed step=[-\w]+$/);
    const id = added.split('=').at(-1);
    expect(await press('Delete sub-reminder: Book a hotel')).toEqual([`step.remove trip4 from=list step=${id}`]);
    // It is put together again, as a new one.
    expect(await answerLast()).toEqual(['last.undo', expect.stringMatching(/^step.add trip4 from=list how=undo step=/)]);
  });

  it('is there for a category', async () => {
    await press('Choose a category for: Plan the trip');
    expect(await press('Travel')).toEqual(['task.category trip4 category=travel category_was=none change=set from=list']);
    expect(await press('Remove Travel category from Plan the trip'))
      .toEqual(['task.category trip4 category=none category_was=travel change=remove from=list']);
    expect(await answerLast())
      .toEqual(['last.undo', 'task.category trip4 category=travel category_was=none change=set from=list how=undo']);
    await press('Choose a category for: Go to the gym');
    await press('Choose a category for: Go to the gym');
    await pass(1);
    expect(written()).toEqual(['task.look gym3 from=list part=category seconds=1']);
  });

  it('says where a task was carried to', async () => {
    expect(await key('Pay the rent', 'ArrowDown', { altKey: true }))
      .toEqual(['task.order rent1 above=bank2 how=carry place=2 place_was=1']);
    // From the tasks without a day up to those of today.
    expect((await key('Plan the trip', 'ArrowUp', { altKey: true }))[0])
      .toBe('task.plan trip4 above=rent1 change=set due=2027-01-05 from=list how=carry');
  });
});

describe('another day for a task', () => {
  it('is one line for the whole calendar, whatever they tried in it', async () => {
    await press('Schedule reminder: Call the bank', 'Choose a date');
    expect(await press('Thursday, January 7', 'Friday, January 8', 'Saturday, January 9')).toEqual([]);
    await pass(2);
    expect(await press('Done'))
      .toEqual(['task.plan bank2 change=later count=3 due=2027-01-09T09:00 due_was=2027-01-04T09:00 from=list seconds=7']);
    expect(await answerLast())
      .toEqual(['last.undo', 'task.plan bank2 change=earlier due=2027-01-04T09:00 due_was=2027-01-09T09:00 from=list how=undo']);
  });

  it('is a single press when one of the words is right', async () => {
    expect(await press('Schedule reminder: Go to the gym', 'Tomorrow'))
      .toEqual(['task.plan gym3 change=earlier count=1 due=2027-01-06 due_was=2027-01-08 from=list seconds=1']);
    expect(await press('Schedule reminder: Go to the gym', 'Any day'))
      .toEqual(['task.plan gym3 change=clear count=1 due_was=2027-01-06 from=list seconds=1']);
  });

  it('is a look when they closed it again without one', async () => {
    await press('Schedule reminder: Go to the gym');
    await pass(4);
    await press('Schedule reminder: Go to the gym');
    await pass(1);
    expect(written()).toEqual(['task.look gym3 from=list part=date seconds=5']);
  });

  it('can be the next one of a task that repeats', async () => {
    await close();
    await open([task('pill1', 'Take the pill', { schedule: day('2027-01-05', '08:00', 'daily') })]);
    await press('Toggle reminder: Take the pill', 'Completed');
    expect(await press('Next'))
      .toEqual(['task.next pill1 done=true due=2027-01-06T08:00 due_was=2027-01-05T08:00 from=done_list']);
  });

  it('is a line for each late one, when they all move at once', async () => {
    expect(await press('2 from earlier')).toEqual(['list.late count=2']);
    expect(await press('Tomorrow')).toEqual([
      'tasks.move count=2 from=late_bar to=tomorrow',
      'task.plan rent1 change=later due=2027-01-06 due_was=2027-01-03 from=late_bar to=tomorrow',
      'task.plan bank2 change=later due=2027-01-06T09:00 due_was=2027-01-04T09:00 from=late_bar to=tomorrow'
    ]);
    expect(await answerLast()).toEqual([
      'last.undo',
      'task.plan rent1 change=earlier due=2027-01-03 due_was=2027-01-06 from=list how=undo',
      'task.plan bank2 change=earlier due=2027-01-04T09:00 due_was=2027-01-06T09:00 from=list how=undo'
    ]);
  });
});

describe('a new task', () => {
  const LINE = 'New primary reminder';

  it('says how long it took to write', async () => {
    await type(LINE, 'Buy');
    await pass(6);
    await type(LINE, 'Buy milk');
    expect(await press('Add')).toEqual([expect.stringMatching(/^task.add [-\w]+ from=composer how=typed seconds=7$/)]);
    expect((await answerLast())[1]).toMatch(/^task.bin [-\w]+ from=list how=undo$/);
    await type('Search reminders', 'milk');
    await pass(2);
    expect(await press('Add it')).toEqual([expect.stringMatching(/^task.add [-\w]+ from=search$/)]);
    await press('Clear search', 'Calendar', 'Tomorrow Wed', 'Add something');
    await type(LINE, 'Call the dentist');
    expect(await press('Add')).toEqual([expect.stringMatching(/^task.add [-\w]+ from=calendar how=typed seconds=1$/)]);
  });

  it('is noticed when they give it up, but not for a letter or two', async () => {
    await type(LINE, 'Call the dentist');
    await pass(20);
    expect(await type(LINE, '')).toContain('draft.drop how=typed kind=task seconds=20 words=3');
    await type(LINE, 'Ca');
    expect(await type(LINE, '')).toEqual([]);
    await type(LINE, 'Call the dentist');
    expect(await leavePage()).toEqual(['draft.drop how=typed kind=task seconds=0 words=3']);
  });

  it.each([
    ['Keep the one you have', ['task.double gym3 keep=old']],
    ['Use the new one',
      ['task.double gym3 change=later due=2027-01-09 due_was=2027-01-08 how=typed keep=new seconds=3']],
    ['Keep both',
      ['task.double gym3 keep=both', expect.stringMatching(/^task.add [-\w]+ from=composer how=typed seconds=3$/)]],
    ['Cancel', ['task.double gym3 keep=back']]
  ])('that is there already gets their answer: %s', async (answer, expected) => {
    await type(LINE, 'Go to the gym on saturday');
    await pass(1);
    await key(LINE, 'Enter');
    await pass(1);
    expect(await press(answer)).toEqual(expected);
    // Those words are not given up now, whatever they pressed.
    if (answer !== 'Cancel') expect(await leavePage()).toEqual([]);
  });
});

describe('short pushes', () => {
  it('tell why the two minutes ended', async () => {
    expect(await press('Start 2-minute ignition for: Call the bank')).toEqual(['ignite.start bank2 from=list']);
    await pass(9);
    expect(await press('Park it')).toEqual(['ignite.stop bank2 seconds=10 why=parked']);
    await press('Start 2-minute ignition for: Go to the gym');
    expect(await press('Pause')).toEqual(['ignite.pause gym3 to=on']);
    expect(await press('Resume')).toEqual(['ignite.pause gym3 to=off']);
    expect(await press('Keep going (25m)')).toEqual(['focus.ask gym3', 'ignite.stop gym3 seconds=3 why=kept_going']);
    await press('Start 2-minute ignition for: Call the bank');
    // They stop by themselves when they are over. Nobody pressed that.
    await pass(125);
    expect(written()).toEqual([]);
    expect(await press('Done')).toEqual(['task.done bank2 from=ignite', 'ignite.stop bank2 seconds=126 why=done']);
  });

  it('tell the way through a round', async () => {
    await press('2 from earlier');
    expect(await press('Do it now')).toEqual(['sprint.start count=2 from=late_bar']);
    expect(await press('Skip')).toEqual(['sprint.skip rent1 place=1']);
    expect(await press('Move it', 'Tomorrow')).toEqual([
      'task.plan bank2 change=later due=2027-01-06T09:00 due_was=2027-01-04T09:00 from=sprint to=tomorrow',
      'sprint.stop count=0 seconds=3 why=finished'
    ]);
    expect(await press('Close')).toEqual([]);
  });

  it('are offered for a task that they keep moving', async () => {
    expect(await press('Tiny 2-min step')).toEqual(['tip.take bank2 from=list tip=smaller']);
    await type('Tiny 2-minute first step', 'Find the number');
    expect(await press('Add step')).toEqual([expect.stringMatching(/^step.add bank2 from=help how=typed step=[-\w]+$/)]);
  });

  it('can be turned down, and can end with letting the task go', async () => {
    expect(await press('Let go')).toEqual(['task.bin bank2 from=help']);
    await answerLast();
    expect(await press('Dismiss avoidance prompt')).toEqual(['tip.refuse bank2 from=list tip=smaller']);
  });
});

describe('looking for the right task', () => {
  it('has a line for each filter, order and group that they press', async () => {
    expect(await press('Today')).toEqual(['list.filter filter=today']);
    expect(await press('All')).toEqual(['list.filter filter=all']);
    expect(await press('All')).toEqual([]);
    expect(await press('Finance')).toEqual(['list.filter category=finance filter=category']);
    expect(await press('Finance')).toEqual(['list.filter filter=all']);
    expect(await press('Sort', 'All, by category')).toEqual(['list.sort sort=category']);
    expect(await press('2 Bank & Bills')).toEqual(['tip.take count=2 tip=batch']);
    expect(await press('Dismiss batch suggestions')).toEqual(['tip.refuse count=1 tip=batch']);
  });

  it('has a line for each list and window that they open', async () => {
    expect(await press('Completed')).toEqual(['list.done to=on']);
    expect(await press('Completed')).toEqual(['list.done to=off']);
    expect(await press('More', 'Your week')).toEqual(['list.mirror to=on']);
    expect(await press('Start 2 minutes')).toEqual(['ignite.start bank2 from=mirror']);
    await press('Park it');
    expect(await press('Let go')).toEqual(['task.bin bank2 from=mirror']);
    expect(await press('Close Your week')).toEqual(['list.mirror to=off']);
  });

  it('opens what is folded away because it is long until then', async () => {
    await close();
    const far = [1, 2, 3, 4, 5, 6, 7, 8].map((n) => task(`tax${n}`, `Send letter ${n}`, { schedule: day(`2027-0${n + 1}-10`) }));
    await open([...TASKS, ...far]);
    expect(await press(names().find((name) => /^\d+ more, the next one/.test(name))!)).toEqual(['list.far count=4']);
  });

  it('follows them through the calendar', async () => {
    expect(await press('Calendar')).toEqual(['list.layout layout=week']);
    await press('Next week', 'Next week');
    await pass(2);
    // One line for all of it, two weeks ahead.
    expect(written()).toEqual(['list.turn layout=week place=2']);
    await press('Previous week', 'Previous week');
    expect(await press('Fri Jan 8')).toEqual(['list.turn layout=week place=0', 'list.day due=2027-01-08 layout=week']);
    expect(await press('Toggle reminder: Go to the gym')).toEqual(['task.done gym3 from=calendar']);
    expect(await press('Any day')).toEqual(['list.day layout=week']);
    expect(await press('Month')).toEqual(['list.layout layout=month']);
    expect(await press('List')).toEqual(['list.layout layout=list']);
  });

  it('waits until they stop typing a search, and never writes the search itself', async () => {
    await type('Search reminders', 'gym');
    await pass(0.5);
    expect(await type('Search reminders', 'gym bank')).toEqual([]);
    await pass(2);
    expect(written()).toEqual(['search.run results=2 screen=reminder words=2']);
    await type('Search reminders', 'x');
    await press('Clear search');
    await pass(2);
    expect(written()).toEqual([]);
  });
});

it('writes nothing when the app itself changes something', async () => {
  expect(await writing(async () => {
    await localStore.set(STORAGE_KEYS.REMINDERS, [TASKS[1]]);
    window.dispatchEvent(new CustomEvent('playground:reminders-updated', { detail: { external: true } }));
  })).toEqual([]);
  await pass(3);
  expect(written()).toEqual([]);
});

it('finishes what was going on when the page is left, and starts clean the next time', async () => {
  await type('New primary reminder', 'Call the dentist');
  await press('Schedule reminder: Go to the gym', 'Choose a date', 'Wednesday, January 6');
  // They may be back in a moment, but may also never be. So what they chose is written, and the calendar goes on.
  expect(await writing(() => finishOpenLines('hide'))).toEqual(['task.plan gym3 change=earlier count=1 due=2027-01-06 due_was=2027-01-08 from=list seconds=2']);
  await press('2 from earlier', 'Do it now');
  expect(await leavePage()).toEqual(['sprint.stop count=2 seconds=0 why=stopped', 'draft.drop how=typed kind=task seconds=5 words=3']);
  expect(page).toMatchObject({ now: null, draft: null, part: null, tryFrom: 0, sprintFrom: 0 });
});
