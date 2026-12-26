import { beforeEach, expect, it } from 'vitest';
import { clearMemory, dropMemory, readMemory, writeMemory } from './accountMemory';

beforeEach(() => {
  clearMemory();
  writeMemory('ann', 'notes', '"of Ann"');
  writeMemory('ann', 'reminders', '"also of Ann"');
});

it('gives the work of one person to nobody else', () => {
  expect(readMemory('ann', 'notes')).toBe('"of Ann"');
  expect(readMemory('ben', 'notes')).toBeUndefined();
});

it('forgets everything of one person as soon as the next one saves something', () => {
  writeMemory('ben', 'notes', '"of Ben"');
  expect(readMemory('ben', 'notes')).toBe('"of Ben"');
  expect(readMemory('ben', 'reminders')).toBeUndefined();
  expect(readMemory('ann', 'notes')).toBeUndefined();
});

it('drops one part for its owner only', () => {
  dropMemory('ben', 'notes');
  expect(readMemory('ann', 'notes')).toBe('"of Ann"');
  dropMemory('ann', 'notes');
  expect(readMemory('ann', 'notes')).toBeUndefined();
  expect(readMemory('ann', 'reminders')).toBe('"also of Ann"');
});
