import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Our own search model. It turns a text into a code: 768 numbers that stand for its meaning.
 * getModel.mjs puts the model's files in place during a release.
 */
// Change this name together with the model. Codes from two models cannot be compared.
export const MODEL = 'gte-base-1';
const SIZE = 768;
const MAX_PIECES = 256;
const folder = join(process.cwd(), 'local-notifier/search/model');

let model;
export const isAwake = () => !!model;

async function wakeUp() {
  // Imported here, so that a refused request does not pay for loading them.
  const [runner, { Tokenizer }] = await Promise.all([import('onnxruntime-node'), import('@huggingface/tokenizers')]);
  const { InferenceSession, Tensor } = runner.default ?? runner;
  const tokenizer = new Tokenizer(JSON.parse(readFileSync(join(folder, 'tokenizer.json'), 'utf8')), {});
  const session = await InferenceSession.create(join(folder, 'model.onnx'), {
    executionProviders: ['cpu'], intraOpNumThreads: 1, interOpNumThreads: 1, graphOptimizationLevel: 'disabled'
  });
  return { tokenizer, session, Tensor };
}

/** The codes of all texts in one row, one byte for each number. */
export async function readTexts(texts) {
  model ??= wakeUp();
  const { tokenizer, session, Tensor } = await model.catch((error) => {
    model = undefined;
    throw error;
  });
  const codes = Buffer.alloc(texts.length * SIZE);
  for (const [i, text] of texts.entries()) {
    const { ids } = tokenizer.encode(text, { add_special_tokens: true });
    const pieces = ids.length > MAX_PIECES ? [...ids.slice(0, MAX_PIECES - 1), ids.at(-1)] : ids;
    const row = (values) => new Tensor('int64', values, [1, pieces.length]);
    const { embedding } = await session.run({
      input_ids: row(BigInt64Array.from(pieces, BigInt)),
      attention_mask: row(new BigInt64Array(pieces.length).fill(1n)),
      token_type_ids: row(new BigInt64Array(pieces.length))
    });
    // Only the direction of a code matters, so the largest number may become 127.
    const largest = embedding.data.reduce((most, n) => Math.max(most, Math.abs(n)), 0);
    embedding.data.forEach((n, at) => codes.writeInt8(Math.round((n / largest) * 127), i * SIZE + at));
  }
  return codes;
}
