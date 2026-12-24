import { createHash } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { getModel } from './getModel.mjs';

const files = { one: 'first file', two: 'second file' };
const fingerprints = Object.fromEntries(Object.entries(files).map(([name, text]) =>
  [name, createHash('sha256').update(text).digest('hex')]));
const network = vi.fn(async (url) => new Response(files[url.split('/').at(-1)]));
let folder;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'search-model-'));
  vi.stubGlobal('fetch', network);
});
afterEach(() => {
  rmSync(folder, { recursive: true });
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('puts every file in place, and does not download it twice', async () => {
  await getModel(join(folder, 'model'), fingerprints);
  expect(readFileSync(join(folder, 'model', 'two'), 'utf8')).toBe('second file');
  await getModel(join(folder, 'model'), fingerprints);
  expect(network).toHaveBeenCalledTimes(2);
});

it('tries again after a problem on the way', async () => {
  network.mockRejectedValueOnce(new TypeError('connection lost')).mockResolvedValueOnce(new Response('', { status: 502 }));
  await getModel(folder, { one: fingerprints.one });
  expect(network).toHaveBeenCalledTimes(3);
});

it('stops the release when a file is missing or is not the tested one', async () => {
  await expect(getModel(folder, { one: fingerprints.two })).rejects.toThrow('Could not get one of the search model: not the tested file');
  network.mockImplementation(async () => new Response('', { status: 404 }));
  await expect(getModel(folder, { two: fingerprints.two })).rejects.toThrow('HTTP 404');
  expect(readdirSync(folder)).toEqual([]);
});
