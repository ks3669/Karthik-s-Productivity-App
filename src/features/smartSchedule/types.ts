export type TimeOfDaySlot = 'morning' | 'afternoon' | 'evening';
export type DayTypeSlot = 'weekday' | 'weekend';
export type LocationSlot = 'home' | 'work' | 'public';

export interface ModelHead<C extends string = string> {
  classes: C[];
  bias: number[];
  /** Sparse rows: [featureId, weightClass0, weightClass1, ...] */
  weights: number[][];
}

export interface SmartScheduleModel {
  version: number;
  source: string;
  method: string;
  normalization: string;
  /** [term, idf, featureId] */
  wordFeatures: [string, number, number][];
  /** [ngram, idf, featureId] */
  charFeatures: [string, number, number][];
  heads: {
    tod3: ModelHead<TimeOfDaySlot>;
    day: ModelHead<DayTypeSlot>;
    loc: ModelHead<LocationSlot>;
  };
  recommendedThresholds: {
    tod3_suggest?: number;
    day_suggest?: number;
    loc_suggest?: number;
  };
}

export interface HeadPrediction<C extends string> {
  label: C;
  confidence: number;
  probabilities: Record<C, number>;
  confident: boolean;
}

export interface LocalSchedulePrediction {
  /** Identifies which model produced this prediction (e.g. "ms-latte-v1"). */
  modelId?: string;
  tod3: HeadPrediction<TimeOfDaySlot>;
  day: HeadPrediction<DayTypeSlot>;
  loc: HeadPrediction<LocationSlot>;
  /** True when at least one scheduling head (time-of-day or day-type) passes threshold. */
  isConfident: boolean;
}

/**
 * Plug-and-play contract for ANY local reminder scheduling model.
 *
 * Swap in a new model family (e.g. TF-IDF v2, MLP, decision tree, embeddings)
 * by implementing this interface in `engines/` and switching one line in `registry.ts`.
 * UI, hooks, RemindersPage, and the Gemini fallback never need to change.
 */
export interface SchedulePredictor {
  readonly id: string;
  readonly engine: string;
  predict(title: string): LocalSchedulePrediction;
}

export interface ScheduleSuggestion {
  source: 'local-ml' | 'gemini' | 'openai' | 'ollama';
  timeOfDay: TimeOfDaySlot;
  dayType: DayTypeSlot;
  location: LocationSlot | null;
  confidence: number | null;
  reason?: string;
}

export interface AiFallbackResponse {
  ok?: boolean;
  available?: boolean;
  cached?: boolean;
  error?: string;
  suggestion?: {
    timeOfDay: TimeOfDaySlot;
    dayType: DayTypeSlot;
    location?: LocationSlot;
    reason?: string;
    source?: 'gemini' | 'openai' | 'ollama';
  };
}
