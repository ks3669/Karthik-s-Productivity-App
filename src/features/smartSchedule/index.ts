export { SuggestionLine } from './SuggestionLine';
export {
  findUncategorizedForSweep,
  getSweepStorageKey,
  hasCompletedCategorySweep,
  markCategorySweepCompleted,
  runLocalCategorySweep
} from './categorySweep';
export { clearScopeDejaVuVectors, listDejaVuVectors } from '../../core/search/dejaVuStore';
export {
  FEEDBACK_ACTION_WEIGHTS,
  clearScopePersonalMemory,
  recordPersonalCategoryFeedback,
  resolvePersonalCategoryMatch,
  syncPersonalMemoriesFromReminders
} from './memory/personalMemory';
export {
  cosineSimilarity,
  findDejaVuMatches,
  hashEmbeddingText
} from '../../core/search/similarity';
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
