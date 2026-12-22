import type { ReminderItem } from '../../../domain/reminders/types';
import { useSemanticMatches } from '../../../core/search/useSemanticMatches';

export function useDejaVuMatches(query: string, reminders: ReminderItem[], enabled = true) {
  return useSemanticMatches(query, reminders, undefined, enabled);
}
