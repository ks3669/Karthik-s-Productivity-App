import { createBgePredictor, isBgeOptedIn, subscribeBgeState, warmupBgeModel } from './engines/bgeEngine';
import type { LocalSchedulePrediction, SchedulePredictor } from './types';

/**
 * SINGLE SWITCHBOARD FOR THE ACTIVE LOCAL ML MODEL.
 *
 * To swap in newly trained BGE heads:
 *   1. Drop the new JSON in `./models/` (e.g. `./models/bge-small-heads-v4.json`).
 *   2. Update ACTIVE_MODEL below (1 object).
 *
 * To swap to a different model family:
 *   1. Implement `SchedulePredictor` in `./engines/<yourEngine>.ts`.
 *   2. Update `ACTIVE_MODEL.load` below.
 *
 * Nothing outside `src/features/smartSchedule/` needs to change.
 */
const ACTIVE_MODEL = {
  id: 'bge-small-v4',
  load: async (): Promise<SchedulePredictor> => {
    const mod = await import('./models/bge-small-heads-v4.json');
    return createBgePredictor(ACTIVE_MODEL.id, mod.default ?? mod);
  }
};

let cachedPredictorPromise: Promise<SchedulePredictor> | null = null;
let overridePredictor: SchedulePredictor | null = null;

export function setActivePredictorOverride(predictor: SchedulePredictor | null): void {
  overridePredictor = predictor;
}

export function resetActivePredictorCache(): void {
  cachedPredictorPromise = null;
}

export function getActiveModelId(): string {
  return overridePredictor?.id ?? ACTIVE_MODEL.id;
}

export function isLocalMlEnabled(): boolean {
  return Boolean(overridePredictor) || isBgeOptedIn();
}

export function enableLocalMl(): Promise<void> {
  return warmupBgeModel();
}

export { subscribeBgeState };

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
