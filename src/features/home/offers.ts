import { planDay } from '../../domain/reminders/dayPlan';
import { suggestDoNow, type DoNowSuggestion } from '../../domain/reminders/doNow';
import { whenInFull } from '../../domain/reminders/inWords';
import { groupByDay, inOneList, type ListedReminder } from '../../domain/reminders/listGroups';
import type { ReminderItem } from '../../domain/reminders/types';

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

  return ofAnyDay(groups.anyDay);
}

const ofAnyDay = (items: readonly ListedReminder[]): Offer[] =>
  items
    .filter(({ reminder }) => reminder.title.trim())
    .map(({ reminder }) => ({
      key: `any:${reminder.id}`,
      kind: 'any',
      title: reminder.title,
      detail: 'Any day is fine, even today',
      ids: [reminder.id],
      missed: false
    }));

/**
 * How hard one is to begin with, as far as the list itself can tell: several at once are more than one, what was
 * moved again and again is hard for this person, and few words are mostly a small thing. It never guesses at more.
 */
function weightOf(offer: Offer, reminders: readonly ReminderItem[]): number {
  const moved = Math.max(0, ...offer.ids.map((id) => reminders.find((one) => one.id === id)?.postponeCount ?? 0));
  return (offer.ids.length - 1) * 20 + moved * 6 + offer.title.trim().split(/\s+/).length;
}

/**
 * For "Something easier": all there is to do today or on any day, the easiest first and several in a row last, without
 * what is up (`ids`). One whose time has passed is no way to begin, because it only asks whether it is done.
 */
export function easierOffers(reminders: readonly ReminderItem[], now: Date, ids: readonly string[]): Offer[] {
  const { today } = planDay(reminders, now);
  const pressing = calmOffers(reminders, now);
  const named = new Set(pressing.flatMap((offer) => (offer.kind === 'batch' ? [] : offer.ids)));
  const rest = today
    .filter(({ late, reminder }) => !late && reminder.title.trim() && !named.has(reminder.id))
    .map(({ reminder }): Offer => ({
      key: `next:${reminder.id}`, kind: 'next', title: reminder.title, detail: '', ids: [reminder.id], missed: false
    }));
  const any = pressing[0]?.kind === 'any' ? [] : ofAnyDay(groupByDay(reminders, now).anyDay);
  return [...pressing, ...rest, ...any]
    .filter((offer) => !offer.missed && String(offer.ids) !== String(ids))
    .map((offer) => ({ offer, weight: weightOf(offer, reminders) }))
    .sort((one, other) => one.weight - other.weight)
    .map(({ offer }) => offer);
}
