import { gzipSync } from 'node:zlib';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { downloadModel, ZIPPED_MODEL_URL } from './modelDownload';

const ORIGINAL = 'https://example.invalid/model.onnx';
const model = new Uint8Array(33_760_831);
model.set([7, 8, 9], 1000);
const zipped = gzipSync(model, { level: 1 });
const reply = (body: Uint8Array | string) =>
  new Response(body as BodyInit, { headers: { 'content-length': String(body.length) } });
const get = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const same = (bytes: Uint8Array) => Buffer.compare(bytes, model) === 0;

beforeEach(() => {
  get.mockReset();
  vi.stubGlobal('fetch', get);
});
afterEach(() => vi.unstubAllGlobals());

it('downloads only the zipped copy and unpacks every byte', async () => {
  get.mockResolvedValue(reply(zipped));
  const progress = vi.fn();
  expect(same(await downloadModel(ORIGINAL, progress))).toBe(true);
  expect(get).toHaveBeenCalledOnce();
  expect(get.mock.calls[0][0]).toBe(ZIPPED_MODEL_URL);
  expect(get.mock.calls[0][1]?.cache).toBe('no-store');
  expect(progress).toHaveBeenLastCalledWith(99);
});

it.each([
  ['missing', () => new Response('', { status: 404 })],
  ['replaced by a web page', () => reply('<!doctype html>')],
  ['cut short', () => reply(zipped.subarray(0, zipped.length / 2))],
  ['a different file', () => reply(gzipSync('other'))]
])('uses the original when the zipped copy is %s', async (_, bad) => {
  get.mockResolvedValueOnce(bad()).mockResolvedValueOnce(reply(model));
  expect(same(await downloadModel(ORIGINAL))).toBe(true);
  expect(get.mock.calls.map(call => call[0])).toEqual([ZIPPED_MODEL_URL, ORIGINAL]);
});

it('uses the original in browsers that cannot unzip', async () => {
  vi.stubGlobal('DecompressionStream', undefined);
  get.mockResolvedValue(reply(model));
  expect(same(await downloadModel(ORIGINAL))).toBe(true);
  expect(get.mock.calls[0][0]).toBe(ORIGINAL);
});

it('does not start a larger download after a timeout, and reports being offline', async () => {
  get.mockRejectedValueOnce(new DOMException('slow', 'TimeoutError'));
  await expect(downloadModel(ORIGINAL)).rejects.toThrow('slow');
  expect(get).toHaveBeenCalledOnce();
  get.mockRejectedValue(new TypeError('offline'));
  await expect(downloadModel(ORIGINAL)).rejects.toThrow('offline');
});
