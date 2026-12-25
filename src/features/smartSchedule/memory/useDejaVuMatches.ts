import type { ReminderItem } from '../../../domain/reminders/types';
import { useSemanticSearch } from '../../../core/search/useSemanticMatches';

/** What is like the words, and whether the model has answered for exactly these words yet. */
export function useDejaVuMatches(query: string, reminders: ReminderItem[]) {
  const { matches, answered } = useSemanticSearch(query, reminders);
  return { matches, answered };
}
