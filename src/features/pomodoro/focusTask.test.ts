import { expect, it } from 'vitest';
import { heldFor, holdLengths, taskOf } from './focusTask';

it('goes on to the next length the longer it is held', () => {
  expect([0, 499, 500, 1249, 1250, 2150, 60_000].map(heldFor)).toEqual([0, 0, 1, 1, 2, 3, 3]);
});

it('takes the own length of somebody as the longest', () => {
  expect(holdLengths(25)).toEqual([2, 5, 15, 25]);
  expect(holdLengths(50)).toEqual([2, 5, 15, 50]);
  expect(holdLengths(10)).toEqual([2, 5, 15, 25]);
});

it('knows by its words what a clock is for', () => {
  const reminders = [{ id: 'a', title: 'Move flat', subReminders: [{ title: 'Call the landlord' }] }, { id: 'b', title: 'Buy milk' }];
  expect(taskOf(' Buy milk ', reminders)).toEqual({ id: 'b', title: 'Buy milk' });
  expect(taskOf('Move flat: Call the landlord', reminders)).toEqual({ id: 'a', title: 'Move flat: Call the landlord', step: 'Call the landlord' });
  expect(taskOf('Something else', reminders)).toBeNull();
  expect(taskOf('', reminders)).toBeNull();
});

it('does not guess between two with the same words', () => {
  const step = { title: 'Call the landlord' };
  const twins = [{ id: 'a', title: 'Call Sam' }, { id: 'b', title: 'Call Sam' }, { id: 'c', title: 'Move flat', subReminders: [step, step] }];
  expect(taskOf('Call Sam', twins)).toBeNull();
  expect(taskOf('Move flat: Call the landlord', twins)).toBeNull();
});
