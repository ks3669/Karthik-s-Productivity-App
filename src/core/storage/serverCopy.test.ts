import { afterEach, beforeEach, expect, it, vi } from 'vitest';

let copy: typeof import('./serverCopy');
beforeEach(async () => {
  vi.resetModules();
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  copy = await import('./serverCopy');
});
afterEach(() => vi.restoreAllMocks());

/** Saves that the server did not take, one after another. Without a version it only adds a row that is not there yet. */
const refused = (...versions: (string | undefined)[]) => versions.forEach((version) => copy.forgetVersion('notes', version));

it('finds out that a server cannot compare versions, also while another save takes turns with this one', () => {
  refused(undefined, 'one', undefined, 'one', undefined);
  expect(copy.canCompareVersions()).toBe(true);
  refused('one');
  expect(copy.canCompareVersions()).toBe(false);
  expect(console.warn).toHaveBeenCalledTimes(1);
});

it('goes on comparing when another device was quicker each time', () => {
  refused('one', 'two', undefined, 'three', 'four', undefined, undefined, 'five');
  expect(copy.canCompareVersions()).toBe(true);
  expect(copy.hasForgotten()).toBe(true);
});
