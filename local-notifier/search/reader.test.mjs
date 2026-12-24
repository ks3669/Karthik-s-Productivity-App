import { beforeEach, expect, it, vi } from 'vitest';

// The real runner and model are only installed during a release, so both are played here.
const { create, run } = vi.hoisted(() => ({ create: vi.fn(), run: vi.fn() }));
vi.mock('onnxruntime-node', () => ({
  default: {
    InferenceSession: { create },
    Tensor: class { constructor(type, data, size) { Object.assign(this, { type, data, size }); } }
  }
}));
vi.mock('@huggingface/tokenizers', () => ({
  Tokenizer: class { encode(text) { return { ids: [101, ...text.split(' ').map(Number), 102] }; } }
}));
vi.mock('node:fs', async (original) => ({ ...await original(), readFileSync: () => '{}' }));

let reader;
beforeEach(async () => {
  create.mockReset().mockResolvedValue({ run });
  run.mockReset().mockResolvedValue({ embedding: { data: Float32Array.of(0.5, -1, 0.25, ...Array(765).fill(0)) } });
  vi.resetModules();
  reader = await import('./reader.mjs');
});

it('wakes up once and gives one byte for each number', async () => {
  expect(reader.isAwake()).toBe(false);
  const [two, none] = await Promise.all([reader.readTexts(['7', '8 9']), reader.readTexts([])]);
  expect(reader.isAwake()).toBe(true);
  expect(create).toHaveBeenCalledTimes(1);
  expect([two.length, none.length]).toEqual([2 * 768, 0]);
  expect([0, 1, 2, 3, 768, 769].map((at) => two.readInt8(at))).toEqual([64, -127, 32, 0, 64, -127]);
  expect([...run.mock.calls[1][0].input_ids.data]).toEqual([101n, 8n, 9n, 102n]);
});

it('cuts a very long text and keeps its end mark', async () => {
  await reader.readTexts([Array(400).fill('5').join(' ')]);
  const { input_ids: ids, attention_mask: mask } = run.mock.calls[0][0];
  expect([ids.size, ids.data[0], ids.data[255], mask.data.length]).toEqual([[1, 256], 101n, 102n, 256]);
});

it('tries again after it could not wake up', async () => {
  create.mockRejectedValueOnce(new Error('no memory'));
  await expect(reader.readTexts(['1'])).rejects.toThrow('no memory');
  expect(reader.isAwake()).toBe(false);
  expect((await reader.readTexts(['1'])).length).toBe(768);
});
