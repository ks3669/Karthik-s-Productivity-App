import type { ReminderCategory, ReminderSchedule } from '../../domain/reminders/types';

export type DayTypeSlot = 'weekday' | 'weekend';
export type TimeOfDaySlot = 'morning' | 'afternoon' | 'evening';

export interface DenseHeadArtifact<C extends string = string> {
  classes: C[];
  /** Shape: [numClasses][dim] */
  weights: number[][];
  bias: number[];
  threshold: number;
}

export interface BgeHeadsArtifact {
  version: number;
  encoder: string;
  encoderFile: string;
  dim: number;
  pooling: 'cls' | 'mean';
  normalize: boolean;
  heads: {
    category: DenseHeadArtifact<ReminderCategory>;
    day: DenseHeadArtifact<DayTypeSlot>;
  };
  paritySamples?: Array<{
    text: string;
    expectedCategory: ReminderCategory;
    expectedDay: DayTypeSlot;
  }>;
}

export interface HeadPrediction<C extends string> {
  label: C;
  confidence: number;
  probabilities: Record<C, number>;
  confident: boolean;
}

export interface LocalSchedulePrediction {
  modelId?: string;
  category: HeadPrediction<ReminderCategory>;
  day: HeadPrediction<DayTypeSlot>;
  /** True when at least one head (category or day) exceeds its confidence threshold. */
  isConfident: boolean;
}

/**
 * Plug-and-play contract for ANY local reminder intelligence model.
 * Swap models by implementing this interface in `engines/` and changing `registry.ts`.
 */
export interface SchedulePredictor {
  readonly id: string;
  readonly engine: string;
  predict(title: string): Promise<LocalSchedulePrediction>;
}

export interface ExplicitScheduleMatch {
  date: string | null;
  time: string | null;
  tag: 'General' | 'Today' | 'Urgent';
  schedule: ReminderSchedule;
  displayLabel: string;
  cleanedTitle?: string | null;
}

export interface ScheduleSuggestion {
  source: 'detected' | 'local-ml';
  schedule: ReminderSchedule | null;
  displayLabel: string | null;
  category: ReminderCategory | null;
  dayType: DayTypeSlot | null;
  confidence: number | null;
  cleanedTitle?: string | null;
  reason?: string;
  personalized?: boolean;
}
