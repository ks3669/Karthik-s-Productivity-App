import type { DiaryDetails } from '../../domain/diary/actions';
import { record } from './record';

/* Lines for single buttons that stand in several places of the app. */

/** They took a copy of their data out of the app, as a file or to paste it elsewhere. `note` when it was a single one. */
export const recordExport = (scope: DiaryDetails['scope'], format: DiaryDetails['format'], note?: string) =>
  record('export.run', note, { scope, format });

/** They let the app use a model, or they said "no". */
export const recordModelAnswer = (tip: 'smart_search' | 'smart_model', isAllowed: boolean) =>
  record(isAllowed ? 'tip.take' : 'tip.refuse', null, { tip });
