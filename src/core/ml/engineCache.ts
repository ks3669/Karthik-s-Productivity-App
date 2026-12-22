import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import { isBgeOptedIn } from './optIn';

/** Holds the program that runs the model, not the model. Keep in step with vite.config.ts. */
export const ENGINE_CACHE = 'local-inference-v2';
const OLD_ENGINE_CACHE = 'local-inference-v1';

export { wasmUrl };

/**
 * One-time cleanup per browser. Earlier versions saved a 30 MB engine with graphics
 * card support the app never used. Swap it for the 15 MB one, then delete it. The
 * model has its own cache and is not touched. Afterwards this is one quick lookup.
 */
export async function replaceOldEngine(): Promise<void> {
  try {
    if (typeof caches === 'undefined' || !await caches.has(OLD_ENGINE_CACHE)) return;
    if (isBgeOptedIn()) {
      // Whoever turned the feature on should not have to set it up again. If this
      // fails, for example offline, the old files stay and the next visit retries.
      const next = await caches.open(ENGINE_CACHE);
      if (!await next.match(wasmUrl)) await next.add(wasmUrl);
    }
    await caches.delete(OLD_ENGINE_CACHE);
    window.dispatchEvent(new Event('playground:local-ml'));
  } catch {
    // Storage can be blocked or full. Everything else keeps working.
  }
}
