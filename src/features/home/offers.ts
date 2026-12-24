import { suggestDoNow, type DoNowSuggestion } from '../../domain/reminders/doNow';
import { whenInFull } from '../../domain/reminders/inWords';
import { groupByDay, inOneList } from '../../domain/reminders/listGroups';

/** What the start card on Home offers, in calm words: late is "Since yesterday", never "Overdue". */
export interface Offer extends Omit<DoNowSuggestion, 'kind'> {
  /** `any` has no day of its own. It is only offered when nothing else is. */
  kind: DoNowSuggestion['kind'] | 'any';
}

/** The things to begin with, the most pressing first. */
export function calmOffers(reminders: unknown, now: Date): Offer[] {
  const groups = groupByDay(reminders, now);
  const listed = inOneList(groups);
  const pressing = suggestDoNow(reminders, now).map((offer): Offer => {
    if (offer.kind === 'batch') return offer;
    const item = listed.find(({ reminder }) => reminder.id === offer.ids[0]);
    const when = item ? whenInFull(item, now) : '';
    // "Today at 3:00 PM", and "Any time today" for one without a time.
    return { ...offer, detail: when.replace(/^Today(, (?=\d))?/, (_, time) => (time ? 'Today at ' : 'Any time today')) };
  });
  if (pressing.length > 0) return pressing;

  return groups.anyDay
    .filter(({ reminder }) => reminder.title.trim())
    .map(({ reminder }) => ({
      key: `any:${reminder.id}`,
      kind: 'any',
      title: reminder.title,
      detail: 'Any day is fine, even today',
      ids: [reminder.id],
      missed: false
    }));
}
