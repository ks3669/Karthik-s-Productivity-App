import { record, safely } from '../../../core/diary/record';
import { useSeen } from '../../../core/diary/useSeen';
import type { DiaryDetails } from '../../../domain/diary/actions';

/** What a suggestion is about, by the key that it has in the line. */
function about(key: string): DiaryDetails {
  const id = key.slice(key.indexOf(':') + 1);
  if (key.startsWith('note:')) return { tip: 'related_note', note: id };
  if (key.startsWith('reminder:')) return { tip: 'related_task', other: id };
  return key.includes(' ') ? { tip: 'smart_model' } : { tip: 'category', category: key as DiaryDetails['category'] };
}

/** The offer to load the model comes up with every new task, until it is answered. Once in a visit is enough. */
let hasSeenModel = false;

/** Writes in the action diary which suggestion they had before them. `shown` is the key of it. */
export const useSuggestionDiary = (shown: string | undefined): void =>
  useSeen(shown, () => {
    const tip = about(shown!);
    if (tip.tip === 'smart_model') {
      if (hasSeenModel) return;
      hasSeenModel = true;
    }
    record('seen.tip', null, tip);
  });

/** They closed it. Taking one is written down where it is taken. */
export const recordSuggestionRefused = safely((key: string) => record('tip.refuse', null, about(key)));
