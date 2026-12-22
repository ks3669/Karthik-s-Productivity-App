import { subscribeE2eeState } from '../../../core/crypto/e2eeSession';
import type { BgeHeadsArtifact, SchedulePredictor } from '../types';
import { normalizeForBge, scoreEmbedding, validateBgeHeads } from './bgeHeads';

const OPT_IN_STORAGE_KEY = 'karthik_pg_smart_categories_enabled_v1';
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

let enabledInMemory = false;
let worker: Worker | null = null;
let idleTimerId: ReturnType<typeof setTimeout> | null = null;
let reqCounter = 0;
const pending = new Map<number, PendingRequest>();
let cachedHeads: BgeHeadsArtifact | null = null;
let currentState: ModelLoadState = { status: 'disabled' };
const listeners = new Set<StateListener>();
// Tiny 1-entry RAM cache so personal category memory reuses the last embedding with 0 extra CPU.
let lastEmbedding: { norm: string; vector: Float32Array } | null = null;

subscribeE2eeState(() => {
  lastEmbedding = null;
});

export function clearCachedLocalEmbedding(): void {
  lastEmbedding = null;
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

export function isBgeOptedIn(): boolean {
  try {
    return enabledInMemory || (typeof window !== 'undefined' && window.localStorage.getItem(OPT_IN_STORAGE_KEY) === '1');
  } catch {
    return false;
  }
}

export function setBgeOptIn(enabled: boolean): void {
  enabledInMemory = enabled;
  try {
    if (typeof window !== 'undefined') {
      if (enabled) window.localStorage.setItem(OPT_IN_STORAGE_KEY, '1');
      else {
        window.localStorage.removeItem(OPT_IN_STORAGE_KEY);
        clearCachedLocalEmbedding();
      }
    }
  } catch {
    // Ignore storage errors (private mode).
  }
}

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL('./bgeWebWorker.ts', import.meta.url), { type: 'module' });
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
  if (lastEmbedding && lastEmbedding.norm === norm) {
    return Array.from(lastEmbedding.vector);
  }
  const vec = await callWorker({ type: 'embed', text: norm });
  lastEmbedding = { norm, vector: Float32Array.from(vec) };
  return vec;
}

export function createBgePredictor(id: string, rawHeads: unknown): SchedulePredictor {
  validateBgeHeads(rawHeads);
  cachedHeads = rawHeads;
  return {
    id,
    engine: 'bge-small-int8-onnx-worker',
    async predict(title: string) {
      const heads = cachedHeads;
      if (!heads) {
        throw new Error('BGE heads not initialized.');
      }
      const norm = normalizeForBge(title);
      if (!norm) {
        return scoreEmbedding(heads, new Float32Array(heads.dim), id);
      }
      const embedding =
        lastEmbedding && lastEmbedding.norm === norm
          ? lastEmbedding.vector
          : Float32Array.from(await callWorker({ type: 'embed', text: norm }));
      lastEmbedding = { norm, vector: embedding };
      return scoreEmbedding(heads, embedding, id);
    }
  };
}
