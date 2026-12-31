// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { MOST_BACKUP_BYTES, MOST_BYTES, readFile, textOf } from './readFile';

const bytes = (...all: number[]) => new Uint8Array(all);
const fileOf = (text: string, size?: number, name = 'a.csv') => {
  const file = { name, size: size ?? text.length, arrayBuffer: async () => new TextEncoder().encode(text).buffer };
  return file as unknown as File;
};

it('reads the letters of old and new programs', () => {
  expect(textOf(new TextEncoder().encode('Café, 5 €'))).toBe('Café, 5 €');
  // The same letters from a program that writes Windows-1252. (Node reads its euro sign wrong, browsers read it right.)
  expect(textOf(bytes(0x43, 0x61, 0x66, 0xe9, 0x20, 0xf1))).toBe('Café ñ');
  // Excel: UTF-16 with its mark in front, both ways around.
  expect(textOf(bytes(0xff, 0xfe, 0x41, 0x00, 0x42, 0x00))).toBe('AB');
  expect(textOf(bytes(0xfe, 0xff, 0x00, 0x41, 0x00, 0x42))).toBe('AB');
});

it('says in words what is wrong with a file', async () => {
  expect(await readFile(fileOf('Date,Amount'))).toBe('Date,Amount');
  expect(await readFile(fileOf('  \n'))).toEqual({ problem: 'This file is empty.' });
  expect(await readFile(fileOf('x', MOST_BYTES + 1))).toEqual({ problem: expect.stringContaining('larger than 10 MB') });
  const gone = { name: 'a.csv', size: 3, arrayBuffer: () => Promise.reject(new Error('gone')) } as unknown as File;
  expect(await readFile(gone)).toEqual({ problem: 'This file could not be opened.' });
});

it('opens a backup that is much larger than a statement may be, and does not send anybody to the bank for it', async () => {
  expect(await readFile(fileOf('{}', MOST_BYTES * 4, 'finance.JSON'))).toBe('{}');
  const tooLarge = await readFile(fileOf('{}', MOST_BACKUP_BYTES + 1, 'finance.json'));
  expect(tooLarge).toEqual({ problem: 'This backup is larger than 100 MB. That is too large to open here.' });
});
