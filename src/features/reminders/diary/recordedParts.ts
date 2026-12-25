import { forgetQuiet, record, recordWhenQuiet, safely, withDetails } from '../../../core/diary/record';
import { factsNow } from '../../../core/diary/tasks';
import { withRecorders } from '../../../core/diary/useRecorded';
import { justNow, where } from '../../../core/diary/where';
import type { DiaryDetails } from '../../../domain/diary/actions';
import { countWords } from '../../../domain/diary/facts';
import { categoryOf, groupByDay, inOneList } from '../../../domain/reminders/listGroups';
import { categoryKey, dayKey, inOwnOrder, type OwnOrder } from '../../../domain/reminders/ownOrder';
import type { PutDown } from '../../../domain/reminders/putDown';
import type { ReminderCategory, ReminderItem } from '../../../domain/reminders/types';
import { page, takeDraft } from './page';

/*
 * The hooks of the Reminders page (hooks/) give the page its functions through these. Everything they
 * give stays the same. A press only gets its line in the diary first.
 */

interface Filters {
  filter: NonNullable<DiaryDetails['filter']> | 'batch';
  sort: 'day' | 'category';
  batches: readonly { id: string; count: number }[];
  showFilter: (next: 'all' | 'today' | 'urgent' | 'scheduled' | 'energy') => void;
  showCategory: (next: ReminderCategory | null) => void;
  sortBy: (next: 'day' | 'category') => void;
  showBatch: (id: string) => void;
  dismissBatches: () => void;
  setSearchQuery: (query: string) => void;
}

/** What is shown in the list, and in which order. */
export function recordedFilters<T extends Filters>(filters: T): T {
  const { filter, sort, batches } = filters;
  return {
    ...filters,
    ...withRecorders<Filters>(() => filters, {
      showFilter: (next) => {
        // A link to a task that is filtered out shows all of them by itself.
        if (next !== filter && !justNow(where.jumpedAt)) record('list.filter', null, { filter: next });
      },
      showCategory: (next) => record('list.filter', null, { filter: 'category', category: next ?? 'none' }),
      sortBy: (next) => { if (next !== sort || filter !== 'all') record('list.sort', null, { sort: next }); },
      showBatch: (id) => record('tip.take', null, { tip: 'batch', count: batches.find((one) => one.id === id)?.count }),
      dismissBatches: () => record('tip.refuse', null, { tip: 'batch', count: batches.length }),
      setSearchQuery: (query) => {
        if (!query.trim()) return forgetQuiet('task-search');
        recordWhenQuiet('task-search', () => {
          const { active, completed } = page.now?.filters ?? { active: [], completed: [] };
          record('search.run', null, { screen: 'reminder', words: countWords(query), results: active.length + completed.length });
        });
      }
    })
  };
}

interface Draft {
  category: ReminderCategory | null;
  sourceNote: { noteId: string } | null;
  duplicate: { existing: ReminderItem; isInLine: boolean } | null;
  submit: (elsewhere?: string) => void;
  takeCategory: (category: ReminderCategory) => void;
  clearCategory: () => void;
  setSourceNote: (note: { noteId: string; noteTitle: string } | null) => void;
  addAsStep: (parentId: string, parentTitle: string) => void;
  answerDuplicate: Record<'keepExisting' | 'takeNew' | 'keepBoth' | 'cancel', () => void>;
}

/** For words that a search found nothing for. What somebody has begun to write in the line stays there. */
function fromSearch(run: () => void): void {
  const { draft } = page;
  page.draft = null;
  withDetails({ from: 'search' }, run);
  page.draft = draft;
}

/** The line to add a task. The task itself gets its line in `useRecordedReminders`. */
export function recordedDraft<T extends Draft>(draft: T): T {
  const { duplicate, answerDuplicate } = draft;
  const answered = (keep: 'old' | 'back', answer: () => void) => () => {
    safely(() => {
      if (!duplicate) return;
      const { existing, isInLine } = duplicate;
      record('task.double', existing.id, { ...factsNow(existing.id, existing), keep });
      // The words are gone from the line now, but nobody gave them up.
      if (keep === 'old' && isInLine) page.draft = null;
    })();
    answer();
  };
  const inItsPlace = (answer: () => void) => (duplicate?.isInLine === false ? () => fromSearch(answer) : answer);

  return {
    ...draft,
    submit: (elsewhere?: string) =>
      elsewhere === undefined ? draft.submit() : fromSearch(() => draft.submit(elsewhere)),
    addAsStep: (parentId: string, parentTitle: string) =>
      withDetails({ from: 'related', ...takeDraft() }, () => draft.addAsStep(parentId, parentTitle)),
    ...withRecorders<Pick<Draft, 'takeCategory' | 'clearCategory' | 'setSourceNote'>>(() => draft, {
      takeCategory: (category) => record('tip.take', null, { tip: 'category', category }),
      clearCategory: () => record('tip.refuse', null, { tip: 'category', category: draft.category }),
      setSourceNote: (note) =>
        record(note ? 'tip.take' : 'tip.refuse', null, { tip: 'related_note', note: (note ?? draft.sourceNote)?.noteId })
    }),
    answerDuplicate: {
      ...answerDuplicate,
      keepExisting: answered('old', answerDuplicate.keepExisting),
      takeNew: inItsPlace(answerDuplicate.takeNew),
      keepBoth: inItsPlace(answerDuplicate.keepBoth),
      cancel: answered('back', answerDuplicate.cancel)
    }
  };
}

interface Changes {
  putDown: (id: string, becomes: PutDown, beside: { above: string | null; below: string | null }) => void;
  forgetOrder: () => void;
}
type List = { reminders: ReminderItem[]; ownOrder?: OwnOrder };

/** The places of a task in its group, before and after it was carried. They count from 1. */
function places(id: string, { key }: PutDown, above: string | null, below: string | null, list: List): DiaryDetails {
  const members = inOneList(groupByDay(list.reminders, new Date()))
    .filter((item) => dayKey(item) === key || categoryKey(categoryOf(item.reminder)) === key);
  const ids = inOwnOrder(members, list.ownOrder?.[key!]).map(({ reminder }) => reminder.id);
  const others = ids.filter((one) => one !== id);
  const place = above && others.includes(above) ? others.indexOf(above) + 2 : others.indexOf(below ?? '') + 1;
  return { place_was: ids.indexOf(id) + 1 || undefined, place: place || undefined };
}

/** Carrying a task to another place, and going back to the order of the clock. */
export function recordedChanges<T extends Changes>(changes: T, list: () => List): T {
  return {
    ...changes,
    putDown: (...[id, becomes, beside]: Parameters<Changes['putDown']>) =>
      withDetails({ how: 'carry', ...beside }, () => {
        safely(() => {
          // Another day or category has a line of its own.
          if (Object.keys(becomes.change).length || !becomes.key) return;
          record('task.order', id, { ...factsNow(id), ...places(id, becomes, beside.above, beside.below, list()) });
        })();
        changes.putDown(id, becomes, beside);
      }),
    forgetOrder: () => {
      record('list.sort', null, { sort: 'clock' });
      changes.forgetOrder();
    }
  };
}
