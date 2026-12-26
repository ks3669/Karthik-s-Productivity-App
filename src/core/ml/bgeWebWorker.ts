import { Tokenizer } from '@huggingface/tokenizers';
// The CPU-only build. The default one adds 15 MB of graphics card support we never use.
import * as ort from 'onnxruntime-web/wasm';
import { downloadFile, downloadModel } from './modelDownload';

// Single-threaded WASM avoids needing COEP headers while keeping 2-5 word inference fast (~15-35 ms).
ort.env.wasm.numThreads = 1;

const HF_BASE = 'https://huggingface.co/Xenova/bge-small-en-v1.5/resolve/main';
const CACHE_NAME = 'smart-schedule-bge-v1';
const MODEL_URL = `${HF_BASE}/onnx/model_int8.onnx`;
const TOKENIZER_URL = `${HF_BASE}/tokenizer.json`;
const TOKENIZER_CFG_URL = `${HF_BASE}/tokenizer_config.json`;

interface LoadedRuntime {
  tokenizer: Tokenizer;
  session: ort.InferenceSession;
}

let runtimePromise: Promise<LoadedRuntime> | null = null;
// Single-threaded WASM ORT sessions cannot run overlapping `session.run()` calls.
let inferQueue: Promise<void> = Promise.resolve();

function enqueueInference(task: () => Promise<void>): void {
  inferQueue = inferQueue.then(task, task);
}

async function fetchCachedBytes(
  url: string,
  onProgress?: (pct: number) => void
): Promise<Uint8Array> {
  // Private browsing and full device storage can deny CacheStorage.
  // In that case the initialized session still works for this page.
  let cache: Cache | null = null;
  try {
    cache = await caches.open(CACHE_NAME);
  } catch {
    // No persistent storage.
  }
  if (cache) {
    const hit = await cache.match(url).catch(() => undefined);
    const bytes = await hit?.arrayBuffer().catch(() => undefined);
    if (bytes?.byteLength) {
      onProgress?.(100);
      return new Uint8Array(bytes);
    }
  }

  const bytes = url === MODEL_URL
    ? await downloadModel(url, onProgress)
    : await downloadFile(url, onProgress);
  // Always saved unzipped under the original address, so earlier downloads stay valid.
  if (cache) {
    await cache.put(
      url,
      new Response(bytes.slice(), { headers: { 'content-type': 'application/octet-stream' } })
    ).catch(() => undefined);
  }
  onProgress?.(100);
  return bytes;
}

function getRuntime(onProgress: (pct: number) => void): Promise<LoadedRuntime> {
  if (!runtimePromise) {
    runtimePromise = (async () => {
      const [tokBytes, cfgBytes, modelBytes] = await Promise.all([
        fetchCachedBytes(TOKENIZER_URL),
        fetchCachedBytes(TOKENIZER_CFG_URL),
        fetchCachedBytes(MODEL_URL, onProgress)
      ]);
      try {
        const decoder = new TextDecoder();
        const tokenizer = new Tokenizer(
          JSON.parse(decoder.decode(tokBytes)) as object,
          JSON.parse(decoder.decode(cfgBytes)) as object
        );
        const session = await ort.InferenceSession.create(modelBytes, {
          executionProviders: ['wasm']
        });
        return { tokenizer, session };
      } catch (err) {
        // Corrupt assets must not poison the next manual retry.
        try { await caches.delete(CACHE_NAME); } catch { /* CacheStorage unavailable */ }
        throw err;
      }
    })().catch((err: unknown) => {
      runtimePromise = null;
      throw err;
    });
  }
  return runtimePromise;
}

function l2Normalize(vec: Float32Array): number[] {
  let sumSq = 0;
  for (const value of vec) sumSq += value * value;
  const inv = sumSq > 0 ? 1 / Math.sqrt(sumSq) : 1;
  const out = new Array<number>(vec.length);
  vec.forEach((value, i) => { out[i] = value * inv; });
  return out;
}

function toBigInt64Tensor(values: number[]): ort.Tensor {
  const arr = BigInt64Array.from(values, BigInt);
  return new ort.Tensor('int64', arr, [1, values.length]);
}

self.addEventListener('message', (event: MessageEvent) => {
  const msg = event.data as { id?: number; type?: string; text?: string };
  if (!msg || typeof msg.id !== 'number') return;

  const { id, type, text } = msg;

  if (type === 'warmup') {
    void getRuntime((pct) => {
      self.postMessage({ type: 'progress', pct });
    })
      .then(() => {
        self.postMessage({ id, type: 'ready' });
      })
      .catch((err: unknown) => {
        self.postMessage({
          id,
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to load model'
        });
      });
    return;
  }

  if (type === 'embed' && typeof text === 'string') {
    enqueueInference(async () => {
      try {
        const { tokenizer, session } = await getRuntime((pct) => {
          self.postMessage({ type: 'progress', pct });
        });
        const enc = tokenizer.encode(text, {
          add_special_tokens: true,
          return_token_type_ids: true
        });
        const feeds: Record<string, ort.Tensor> = {
          input_ids: toBigInt64Tensor(enc.ids),
          attention_mask: toBigInt64Tensor(enc.attention_mask)
        };
        if (session.inputNames.includes('token_type_ids')) {
          feeds.token_type_ids = toBigInt64Tensor(enc.token_type_ids);
        }
        const results = await session.run(feeds);
        const [first] = session.outputNames;
        const outTensor = results.last_hidden_state ?? (first === undefined ? undefined : results[first]);
        if (!outTensor) throw new Error('Missing embedding output');
        const hiddenSize = outTensor.dims[outTensor.dims.length - 1];
        const clsVec = (outTensor.data as Float32Array).subarray(0, hiddenSize);
        self.postMessage({ id, type: 'embedding', embedding: l2Normalize(clsVec) });
      } catch (err: unknown) {
        self.postMessage({
          id,
          type: 'error',
          message: err instanceof Error ? err.message : 'Inference failed'
        });
      }
    });
  }
});
