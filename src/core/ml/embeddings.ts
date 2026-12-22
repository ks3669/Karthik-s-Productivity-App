import { subscribeE2eeState } from '../crypto/e2eeSession';
import workerUrl from './bgeWebWorker?worker&url';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.jsep.wasm?url';
import { isBgeOptedIn, setBgeOptIn } from './optIn';

export { isBgeOptedIn, setBgeOptIn };

export function normalizeForBge(text: string): string {
  return (text || '')
    .toLowerCase()
    .trim()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/\b\d+\b/g, ' num ')
    .replace(/[^a-z0-9'\-\s&/]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const WORKER_IDLE_TTL_MS = 5 * 60 * 1000;

export type ModelLoadState =
  | { status: 'disabled' }
  | { status: 'downloading'; progress: number }
  | { status: 'ready' }
  | { status: 'error'; message: string };

type StateListener = (state: ModelLoadState) => void;

interface PendingRequest {
  resolve: (value: number[]) => void;
  reject: (reason: Error) => void;
}

let worker: Worker | null = null;
let idleTimerId: ReturnType<typeof setTimeout> | null = null;
let reqCounter = 0;
const pending = new Map<number, PendingRequest>();
let currentState: ModelLoadState = { status: 'disabled' };
const listeners = new Set<StateListener>();
// Tiny 1-entry RAM cache so personal category memory reuses the last embedding with 0 extra CPU.
let lastEmbedding: { norm: string; vector: Float32Array } | null = null;

let generation = 0;
const inProgress = new Map<string, Promise<Float32Array>>();

function clearCachedLocalEmbedding() {
  generation++;
  lastEmbedding = null;
  inProgress.clear();
}
subscribeE2eeState(clearCachedLocalEmbedding);
if (typeof window !== 'undefined') {
  window.addEventListener('playground:storage-scope-changed', clearCachedLocalEmbedding);
  window.addEventListener('playground:local-ml', clearCachedLocalEmbedding);
}

export function getCachedLocalEmbedding(text: string): Float32Array | null {
  const norm = normalizeForBge(text);
  if (!norm || !lastEmbedding || lastEmbedding.norm !== norm) return null;
  return lastEmbedding.vector;
}

function clearIdleTimer(): void {
  if (idleTimerId !== null) {
    clearTimeout(idleTimerId);
    idleTimerId = null;
  }
}

/**
 * Releases the WASM worker RAM after inactivity while leaving the model cached on
 * disk (CacheStorage). The next request transparently respawns it with zero re-download.
 */
export function terminateIdleBgeWorker(): boolean {
  clearIdleTimer();
  if (!worker || pending.size > 0) return false;
  worker.terminate();
  worker = null;
  return true;
}

function scheduleIdleTerminate(): void {
  clearIdleTimer();
  if (!worker || pending.size > 0) return;
  idleTimerId = setTimeout(() => {
    terminateIdleBgeWorker();
  }, WORKER_IDLE_TTL_MS);
}

function emitState(next: ModelLoadState): void {
  currentState = next;
  for (const fn of listeners) fn(next);
}

export function subscribeBgeState(listener: StateListener): () => void {
  listeners.add(listener);
  listener(currentState);
  return () => {
    listeners.delete(listener);
  };
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(workerUrl, { type: 'module' });
    worker.addEventListener('message', (event: MessageEvent) => {
      const msg = event.data as {
        id?: number;
        type?: string;
        pct?: number;
        embedding?: number[];
        message?: string;
      };
      if (msg.type === 'progress' && typeof msg.pct === 'number') {
        if (currentState.status !== 'ready') {
          emitState({ status: 'downloading', progress: msg.pct });
        }
        return;
      }
      if (typeof msg.id !== 'number') return;
      const entry = pending.get(msg.id);
      if (!entry) return;
      pending.delete(msg.id);

      if (msg.type === 'ready') {
        emitState({ status: 'ready' });
        entry.resolve([]);
      } else if (msg.type === 'embedding' && Array.isArray(msg.embedding)) {
        emitState({ status: 'ready' });
        entry.resolve(msg.embedding);
      } else if (msg.type === 'error') {
        const errMsg = msg.message || 'Smart category model failed to load.';
        emitState({ status: 'error', message: errMsg });
        entry.reject(new Error(errMsg));
      }
      if (pending.size === 0) scheduleIdleTerminate();
    });
    worker.addEventListener('error', () => {
      clearIdleTimer();
      const errMsg = 'Smart category worker failed to start.';
      emitState({ status: 'error', message: errMsg });
      for (const [, entry] of pending) {
        entry.reject(new Error(errMsg));
      }
      pending.clear();
      worker = null;
    });
  }
  return worker;
}

function callWorker(payload: { type: 'warmup' } | { type: 'embed'; text: string }): Promise<number[]> {
  clearIdleTimer();
  return new Promise((resolve, reject) => {
    const id = ++reqCounter;
    pending.set(id, { resolve, reject });
    try {
      getWorker().postMessage({ id, ...payload });
    } catch (err) {
      pending.delete(id);
      if (pending.size === 0) scheduleIdleTerminate();
      const message = err instanceof Error ? err.message : 'Unable to start smart category worker.';
      emitState({ status: 'error', message });
      reject(new Error(message));
    }
  });
}

export async function warmupBgeModel(): Promise<void> {
  emitState({ status: 'downloading', progress: 0 });
  try {
    await callWorker({ type: 'warmup' });
    // Persist opt-in ONLY after the model successfully downloads and initializes.
    setBgeOptIn(true);
  } catch (err) {
    setBgeOptIn(false);
    throw err;
  }
}

/**
 * Computes an L2-normalized 384-dim embedding using the already-loaded BGE-small
 * WebWorker (reused for private local semantic search / Déjà Vu memory).
 */
export async function embedLocalText(text: string): Promise<number[] | null> {
  if (!isBgeOptedIn()) return null;
  const norm = normalizeForBge(text);
  if (!norm) return null;
  return Array.from(await encodeText(norm));
}

// Category prediction and search can request the same text concurrently.
export function encodeText(norm: string): Promise<Float32Array> {
  if (lastEmbedding?.norm === norm) return Promise.resolve(lastEmbedding.vector);
  const pendingVector = inProgress.get(norm);
  if (pendingVector) return pendingVector;
  const epoch = generation;
  const request = callWorker({ type: 'embed', text: norm }).then(values => {
    const vector = Float32Array.from(values);
    if (epoch === generation) lastEmbedding = { norm, vector };
    return vector;
  }).finally(() => {
    if (epoch === generation) inProgress.delete(norm);
  });
  inProgress.set(norm, request);
  return request;
}

// A cold Home search must never initiate the large runtime/model downloads.
export async function searchRuntimeAvailable(): Promise<boolean> {
  if (!isBgeOptedIn()) return false;
  if (worker && currentState.status === 'ready') return true;
  if (!navigator.serviceWorker?.controller || typeof caches === 'undefined') return false;
  try {
    const runtime = await caches.open('local-inference-v1');
    const model = await caches.open('smart-schedule-bge-v1');
    const base = 'https://huggingface.co/Xenova/bge-small-en-v1.5/resolve/main/';
    // The small worker script (~125 KB) is renamed by app updates and simply loads
    // again. Only the large files decide whether search would start a big download.
    const assets = await Promise.all([
      runtime.match(wasmUrl),
      ...['onnx/model_int8.onnx', 'tokenizer.json', 'tokenizer_config.json']
        .map(file => model.match(base + file))
    ]);
    return assets.every(Boolean);
  } catch {
    return false;
  }
}
