import { createTfidfLogregPredictor } from './engines/tfidfLogregEngine';
import type { LocalSchedulePrediction, SchedulePredictor } from './types';

/**
 * SINGLE SWITCHBOARD FOR THE ACTIVE LOCAL ML MODEL.
 *
 * To swap in a newly trained TF-IDF model:
 *   1. Drop the new JSON file in `./models/` (e.g. `./models/ms-latte-v2.json`).
 *   2. Update ACTIVE_MODEL below (1 object).
 *
 * To swap to a different model family (e.g. MLP / tree / embeddings):
 *   1. Implement `SchedulePredictor` in `./engines/<yourEngine>.ts`.
 *   2. Replace `createPredictor` below.
 *
 * Nothing outside `src/features/smartSchedule/` needs to change.
 */
const ACTIVE_MODEL = {
  id: 'ms-latte-v1',
  load: async (): Promise<SchedulePredictor> => {
    const mod = await import('./models/ms-latte-v1.json');
    return createTfidfLogregPredictor('ms-latte-v1', mod.default ?? mod);
  }
};

let cachedPredictorPromise: Promise<SchedulePredictor> | null = null;
let overridePredictor: SchedulePredictor | null = null;

/** Allows tests or experiments to plug in a replacement predictor seamlessly. */
export function setActivePredictorOverride(predictor: SchedulePredictor | null): void {
  overridePredictor = predictor;
}

/** Clears the cached lazy-loaded predictor (useful in tests or hot swaps). */
export function resetActivePredictorCache(): void {
  cachedPredictorPromise = null;
}

export function getActiveModelId(): string {
  return overridePredictor?.id ?? ACTIVE_MODEL.id;
}

/**
 * Lazily loads, validates, and caches the active SchedulePredictor once per session.
 * If validation or chunk download fails, rejects cleanly so callers fall back to Ask AI.
 */
export function loadActivePredictor(): Promise<SchedulePredictor> {
  if (overridePredictor) {
    return Promise.resolve(overridePredictor);
  }
  if (!cachedPredictorPromise) {
    cachedPredictorPromise = ACTIVE_MODEL.load().catch((err) => {
      cachedPredictorPromise = null;
      throw err;
    });
  }
  return cachedPredictorPromise;
}

export async function predictLocalSchedule(title: string): Promise<LocalSchedulePrediction> {
  const predictor = await loadActivePredictor();
  return predictor.predict(title);
}
