import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import type { Plugin } from 'vite';
import { ZIPPED_MODEL_URL } from '../src/core/ml/modelDownload';

const SOURCE = 'https://huggingface.co/Xenova/bge-small-en-v1.5/resolve/ea104dacec62c0de699686887e3f920caeb4f3e3/onnx/model_int8.onnx';
const SHA256 = 'bf64d05457cb391fa88d045faf5927a15ea36d96228ddf23ea970087afdc1197';
const CACHE_DIR = 'node_modules/.cache/zipped-model';

const isModel = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex') === SHA256;

async function loadModel(): Promise<Uint8Array> {
  const saved = `${CACHE_DIR}/model_int8.onnx`;
  const local = await readFile(saved).catch(() => null);
  if (local && isModel(local)) return local;
  const res = await fetch(SOURCE, { signal: AbortSignal.timeout(120_000) });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (!isModel(bytes)) throw new Error('the file does not match the expected model');
  await mkdir(CACHE_DIR, { recursive: true });
  await writeFile(saved, bytes);
  return bytes;
}

/**
 * Puts a zipped copy of the on-device model in the build: 22 MB instead of 34 MB,
 * with identical contents after unzipping. Keeps the large file out of Git.
 */
export function zippedModel(): Plugin {
  return {
    name: 'zipped-model',
    apply: 'build',
    async generateBundle() {
      try {
        const source = gzipSync(await loadModel(), { level: 9 });
        this.emitFile({ type: 'asset', fileName: ZIPPED_MODEL_URL.slice(1), source });
      } catch (err) {
        // The app then downloads the full file from its original home, as before.
        this.warn(`Zipped model left out: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  };
}
