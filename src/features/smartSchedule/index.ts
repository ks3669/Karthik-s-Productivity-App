export { SmartScheduleChip } from './SmartScheduleChip';
export {
  getActiveModelId,
  loadActivePredictor,
  predictLocalSchedule,
  resetActivePredictorCache,
  setActivePredictorOverride
} from './registry';
export {
  compileModel,
  createTfidfLogregPredictor,
  normalizeTaskTitle,
  predictWithCompiledModel,
  validateTfidfModel
} from './engines/tfidfLogregEngine';
export { buildSuggestedSchedule, resolveSuggestedDate } from './scheduleMapper';
export type {
  DayTypeSlot,
  LocalSchedulePrediction,
  LocationSlot,
  SchedulePredictor,
  ScheduleSuggestion,
  SmartScheduleModel,
  TimeOfDaySlot
} from './types';
