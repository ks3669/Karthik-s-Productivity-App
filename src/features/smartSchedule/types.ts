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
  tod3: HeadPrediction<TimeOfDaySlot>;
  day: HeadPrediction<DayTypeSlot>;
  loc: HeadPrediction<LocationSlot>;
  /** True when at least one scheduling head (time-of-day or day-type) passes threshold. */
  isConfident: boolean;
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
