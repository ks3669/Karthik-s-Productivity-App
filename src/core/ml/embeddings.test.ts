// @vitest-environment jsdom
import { expect, it, vi } from 'vitest';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm?url';
import { encodeText, getCachedLocalEmbedding, searchRuntimeAvailable, setBgeOptIn, terminateIdleBgeWorker } from './embeddings';

it('shares pending work but does not cache an old account response after switching', async () => {
  let reply!: (e: { data: unknown }) => void;
  const post = vi.fn();
  vi.stubGlobal('Worker', class {
    postMessage = post;
    terminate() {}
    addEventListener(type: string, fn: typeof reply) { if (type === 'message') reply = fn; }
  });
  try {
    setBgeOptIn(true);
    expect(await searchRuntimeAvailable()).toBe(false);
    expect(post).not.toHaveBeenCalled();
    const first = encodeText('reminder');
    const second = encodeText('reminder');
    expect(post).toHaveBeenCalledOnce();
    window.dispatchEvent(new Event('playground:storage-scope-changed'));
    reply({ data: { id: post.mock.calls[0][0].id, type: 'embedding', embedding: [1, 0] } });
    expect(await first).toBe(await second);
    expect(getCachedLocalEmbedding('reminder')).toBeNull();
  } finally {
    terminateIdleBgeWorker();
    setBgeOptIn(false);
    vi.unstubAllGlobals();
  }
});

it('survives an update that renames the small worker script, but not a missing large file', async () => {
  const base = 'https://huggingface.co/Xenova/bge-small-en-v1.5/resolve/main/';
  const files = new Set([wasmUrl, ...['onnx/model_int8.onnx', 'tokenizer.json', 'tokenizer_config.json'].map(f => base + f)]);
  vi.stubGlobal('caches', { open: async () => ({ match: async (url: string) => files.has(url) ? {} : undefined }) });
  Object.defineProperty(navigator, 'serviceWorker', { configurable: true, value: { controller: {} } });
  try {
    setBgeOptIn(true);
    expect(await searchRuntimeAvailable()).toBe(true);
    for (const file of [...files]) {
      files.delete(file);
      expect(await searchRuntimeAvailable()).toBe(false);
      files.add(file);
    }
    setBgeOptIn(false);
    expect(await searchRuntimeAvailable()).toBe(false);
  } finally {
    setBgeOptIn(false);
    Reflect.deleteProperty(navigator, 'serviceWorker');
    vi.unstubAllGlobals();
  }
});
