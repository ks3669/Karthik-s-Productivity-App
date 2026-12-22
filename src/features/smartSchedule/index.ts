export { SmartScheduleChip } from './SmartScheduleChip';
export {
  enableLocalMl,
  getActiveModelId,
  isLocalMlEnabled,
  loadActivePredictor,
  predictLocalSchedule,
  resetActivePredictorCache,
  setActivePredictorOverride,
  subscribeBgeState
} from './registry';
export {
  l2Normalize,
  normalizeForBge,
  scoreEmbedding,
  validateBgeHeads
} from './engines/bgeHeads';
export {
  buildSuggestedSchedule,
  extractExplicitSchedule,
  resolveSuggestedDate
} from './scheduleMapper';
export type {
  BgeHeadsArtifact,
  DayTypeSlot,
  LocalSchedulePrediction,
  SchedulePredictor,
  ScheduleSuggestion,
  TimeOfDaySlot
} from './types';
