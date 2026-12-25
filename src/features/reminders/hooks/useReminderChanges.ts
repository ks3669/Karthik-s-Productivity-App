import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { pickHigherTag, schedulesEqual } from '../../../domain/reminders/dedupe';
import { groupByDay } from '../../../domain/reminders/listGroups';
import {
  applyPostponeToReminder,
  resolveOverdueTargetDate,
  type OverdueTarget,
  type RescheduleSnapshotEntry
} from '../../../domain/reminders/overdue';
import { afterMove, wayBack, type OwnOrder } from '../../../domain/reminders/ownOrder';
import type { PutDown } from '../../../domain/reminders/putDown';
import {
  addedWords,
  comesBackWords,
  moveOthersWords,
  movedTogetherWords,
  movedWords
} from '../../../domain/reminders/saidWords';
import {
  REMINDER_CATEGORY_LABELS,
  type CategoryFeedbackAction,
  type ReminderCategory,
  type ReminderItem,
  type ReminderSchedule,
  type SubReminder
} from '../../../domain/reminders/types';
import { usePutBack } from './usePutBack';
import type { useReminders } from './useReminders';

/** What the quiet line offers next to its words: the way back, and one more thing. */
interface Offers {
  undo?: () => void;
  also?: { label: string; run: () => void };
}

/** Only `say` has to be given. What a page leaves out just does not happen there. */
interface ChangeOptions {
  /** Says it in the quiet line at the bottom. This is what `useSay()` gives. */
  say: (words: string, offers?: Offers) => void;
  /** Lights up the rows that stand somewhere else now, so that the eye finds them again. */
  light?: (ids: string[]) => void;
  /** Goes to one reminder, wherever it stands. "Show it" is only offered with this. */
  show?: (id: string) => void;
  /** Whether a reminder can be seen right now. With this, a new one that cannot gets "Show it" too. */
  inSight?: (id: string) => boolean;
  /** The order somebody gave the groups by hand, and how to give them another one. */
  ownOrder?: OwnOrder;
  giveOrder?: (next: OwnOrder) => void;
  /** Remembers on this device which category somebody chose or refused for these words. */
  learnCategory?: (input: {
    title: string;
    category: ReminderCategory;
    action: CategoryFeedbackAction;
    updatedAt?: number;
  }) => Promise<void>;
}

export type ReminderChanges = ReturnType<typeof useReminderChanges>['changes'];

/** What a new reminder says that is the same as one in the list. */
type News = Parameters<ReturnType<typeof useReminders>['mergeDuplicateReminder']>[1];

/** What `undoReschedule` needs to put one reminder back to the time it had. */
const timeOf = (reminder: ReminderItem): RescheduleSnapshotEntry => ({
  id: reminder.id,
  schedule: reminder.schedule ?? null,
  postponeCount: reminder.postponeCount,
  lastPostponedAt: reminder.lastPostponedAt,
  updatedAt: reminder.updatedAt
});

/**
 * Every change on the Reminders page, done at once, said in the quiet line and with a way back.
 * Whoever changes something from the list, the calendar or by dragging uses these, so that the
 * same change always says the same. It only uses what `useReminders` offers.
 */
export function useReminderChanges(saved: ReturnType<typeof useReminders>, options: ChangeOptions) {
  const { putBack, shown, onItsWay } = usePutBack(saved);
  // "Undo" is pressed later than the change, so it must not work with the list of that time.
  const latest = useRef({ ...saved, ...options, putBack });
  useLayoutEffect(() => {
    latest.current = { ...saved, ...options, putBack };
  });
  /** Waits until the page is drawn with the change in it, and still comes before anybody sees it. */
  const [onceDrawn, setOnceDrawn] = useState<{ run: () => void } | null>(null);
  useLayoutEffect(() => onceDrawn?.run(), [onceDrawn]);

  const changes = useMemo(() => {
    const at = () => latest.current;
    const find = (id: string) => at().reminders.find((reminder) => reminder.id === id);
    const idsNow = () => at().reminders.map(({ id }) => id);

    /** For one that can stand anywhere in the list. Once it was shown, the rest is still offered. */
    const sayWithWay = (id: string, words: string, rest: Offers = {}) => {
      const run = () => {
        at().show?.(id);
        if (rest.undo || rest.also) at().say(words, rest);
      };
      at().say(words, at().show ? { undo: rest.undo, also: { label: 'Show it', run } } : rest);
    };

    /** For one that just got its place. Only where that cannot be seen there has to be a way to it. */
    const sayInPlace = (id: string, words: string, rest: Offers = {}) => {
      at().light?.([id]);
      if (!at().inSight) return at().say(words, rest);
      setOnceDrawn({ run: () => (at().inSight?.(id) ? at().say(words, rest) : sayWithWay(id, words, rest)) });
    };

    /** Moves several to one day, in one go where that is possible. Returns the way back. */
    const moveTo = (reminders: ReminderItem[], day: string, now: Date) => {
      const target = (['today', 'tomorrow', 'weekend'] as OverdueTarget[]).find(
        (one) => resolveOverdueTargetDate(one, now) === day
      );
      if (target) return at().rescheduleReminders(reminders.map(({ id }) => id), target);
      for (const reminder of reminders) {
        at().updateReminderSchedule(reminder.id, applyPostponeToReminder(reminder, day, now).schedule ?? null);
      }
      return reminders.map(timeOf);
    };

    /** `undoMore` brings back what else was changed along with the day. */
    const sayMoved = (before: ReminderItem, after: ReminderItem, undoMore?: () => void) => {
      const now = new Date();
      const words = movedWords(before, after, now);
      if (!words) return false;
      const day = after.schedule?.date;
      const isLate = (reminder: ReminderItem) => groupByDay([reminder], now).today.some((item) => item.late);
      const others = day && isLate(before) && !isLate(after)
        ? at().activeReminders.filter((other) => other.id !== before.id && isLate(other))
        : [];
      const undo = (all: RescheduleSnapshotEntry[]) => {
        at().undoReschedule(all);
        undoMore?.();
      };
      /** The other late ones follow the first to its day. Undo then brings all of them back. */
      const moveAlong = (to: string) => {
        const then = new Date();
        const all = [timeOf(before), ...moveTo(others, to, then)];
        const moved = [after, ...others.map((other) => applyPostponeToReminder(other, to, then))];
        at().say(movedTogetherWords(moved, then), { undo: () => undo(all) });
        at().light?.(moved.map(({ id }) => id));
      };
      at().say(words, {
        undo: () => undo([timeOf(before)]),
        also: day && others.length > 0
          ? { label: moveOthersWords(others.length), run: () => moveAlong(day) }
          : undefined
      });
      return true;
    };

    /** Gives it a category that somebody chose by hand, or null for none. Returns the way back. */
    const giveCategory = (reminder: ReminderItem, category: ReminderCategory | null) => {
      const { id, title, category: was = null, categoryFeedback = null } = reminder;
      const learn = (about: ReminderCategory | null, action: CategoryFeedbackAction) => {
        if (!about) return null;
        const feedback = { s: action, c: about, t: Date.now() };
        void at().learnCategory?.({ title, category: about, action, updatedAt: feedback.t });
        return feedback;
      };
      at().updateReminderCategory(id, category, category ? learn(category, 'corrected') : learn(was, 'removed'));
      return () => {
        at().updateReminderCategory(id, was, categoryFeedback);
        // What was just learned was wrong, so the device learns the opposite.
        if (was) learn(was, 'applied');
        else learn(category, 'dismissed');
      };
    };
    const categoryWords = (category: ReminderCategory | null) =>
      category ? `Now in ${REMINDER_CATEGORY_LABELS[category]}` : 'No category now';

    /** A repeating one that is done stands on its next day again. */
    const bringBack = (id: string) => {
      const before = find(id);
      const doneAt = before?.completedAt ?? Date.now();
      const back = before && comesBackWords(before, doneAt, new Date());
      if (!before || !back) return;
      at().advanceRecurringReminder(id);
      at().light?.([id]);
      at().say(`It comes back ${back}`, {
        undo: () => {
          const now = find(id);
          if (!now || now.completed) return;
          at().undoReschedule([timeOf(before)]);
          at().toggleReminder(id);
          for (const step of before.subReminders) {
            const same = now.subReminders.find((one) => one.id === step.id);
            if (same && same.completed !== step.completed) at().toggleSubReminder(id, step.id);
          }
        }
      });
    };

    return {
      /** Says that a new one is there and where. `also` is one more offer, for example the first words again. */
      added(reminder: ReminderItem, also?: Offers['also'], words = addedWords(reminder, new Date())) {
        sayInPlace(reminder.id, words, { undo: () => at().moveReminderToTrash(reminder.id), also });
      },

      /** Puts the words back as they were typed, with the day and the time still in them. */
      keepWords(id: string, words: string) {
        at().restoreOriginalReminder(id, words);
        sayInPlace(id, 'Kept the way you typed it');
      },

      /** Says something about one that is there already, and leads to it. */
      pointTo(id: string, words: string) {
        sayWithWay(id, words);
        at().light?.([id]);
      },

      /**
       * A new one that is the same as this one: this one takes over what is new about it. There is no
       * way to make it less urgent again or to take a linked note away. So then "Undo" is not offered.
       */
      merge(reminder: ReminderItem, news: News, words: string) {
        const { id, tag, category, categoryFeedback, sourceNoteId } = reminder;
        const staysChanged =
          pickHigherTag(tag, news.tag ?? tag) !== tag || (!sourceNoteId && Boolean(news.sourceNote?.noteId));
        const isMoved = !schedulesEqual(reminder.schedule, news.schedule);
        const isSorted = (!category && news.category) || (!categoryFeedback && news.categoryFeedback);
        const undo = () => {
          at().undoReschedule([timeOf(reminder)]);
          if (isSorted) at().updateReminderCategory(id, category ?? null, categoryFeedback ?? null);
        };
        at().mergeDuplicateReminder(id, news);
        sayWithWay(id, words, { undo: isMoved && !staysChanged ? undo : undefined });
        at().light?.([id]);
      },

      /** Ticks it, or takes the tick away again. `undoMore` takes back what else was changed along with it. */
      tick(reminder: ReminderItem, undoMore?: () => void) {
        const { id, title, completed } = reminder;
        const now = new Date();
        const back = completed ? null : comesBackWords(reminder, now.getTime(), now);
        at().toggleReminder(id);
        at().say(completed ? `Back in the list: ${title}` : `Done: ${title}`, {
          undo: () => {
            at().toggleReminder(id);
            undoMore?.();
          },
          also: back ? { label: `Bring it back ${back}`, run: () => bringBack(id) } : undefined
        });
        if (completed) at().light?.([id]);
      },

      bringBack,

      remove(reminder: ReminderItem) {
        const order = idsNow();
        at().moveReminderToTrash(reminder.id);
        at().say(`Moved to the Recycle Bin: ${reminder.title}`, {
          undo: async () => {
            const back = await at().putBack(reminder, order);
            at().dismissTrashNotice();
            if (back) at().light?.([reminder.id]);
            else at().say('It was deleted for good on another device');
          }
        });
      },

      /** From the Recycle Bin. When it does not work, the bin itself says why. */
      async putBack(reminder: ReminderItem) {
        if (await at().putBack(reminder, [])) sayWithWay(reminder.id, `Put back: ${reminder.title}`);
      },

      /** Another day, time or rhythm, chosen with one press. */
      schedule(reminder: ReminderItem, schedule: ReminderSchedule | null) {
        at().updateReminderSchedule(reminder.id, schedule);
        if (sayMoved(reminder, { ...reminder, schedule })) at().light?.([reminder.id]);
      },

      /** For a calendar that stays open while every press counts at once: says it when it closes. */
      scheduledSince(before: ReminderItem) {
        const after = find(before.id);
        if (after && sayMoved(before, after)) at().light?.([before.id]);
      },

      /** All late ones at once. */
      moveTogether(reminders: ReminderItem[], target: OverdueTarget) {
        const now = new Date();
        const day = resolveOverdueTargetDate(target, now);
        const way = moveTo(reminders, day, now);
        if (way.length === 0) return;
        const moved = reminders.map((reminder) => applyPostponeToReminder(reminder, day, now));
        at().say(movedTogetherWords(moved, now), { undo: () => at().undoReschedule(way) });
        at().light?.(moved.map(({ id }) => id));
      },

      /** A category chosen by hand, or null for none. */
      setCategory(reminder: ReminderItem, category: ReminderCategory | null) {
        if (category === (reminder.category ?? null)) return;
        const undo = giveCategory(reminder, category);
        at().say(categoryWords(category), { undo });
      },

      /**
       * Puts down what was carried. From now on it is what that place has made of it, and it stands
       * exactly between those two, also where the clock would not put it.
       */
      putDown(id: string, { change, key }: PutDown, beside: { above: string | null; below: string | null }) {
        const before = find(id);
        if (!before || before.completed) return;
        const { ownOrder = {}, reminders } = at();
        const order = idsNow();
        const after = { ...before, ...change };
        const { schedule, category = null } = change;

        if (schedule !== undefined) at().updateReminderSchedule(id, schedule);
        const undoCategory = 'category' in change ? giveCategory(before, category) : null;
        if (key) {
          const then = reminders.map((one) => (one.id === id ? after : one));
          const { own, savedTarget } = afterMove(ownOrder, then, id, { key, ...beside }, new Date());
          at().giveOrder?.(own);
          if (savedTarget) at().reorderActiveReminders(id, savedTarget);
        }
        const undo = () => {
          undoCategory?.();
          at().giveOrder?.(ownOrder);
          const target = wayBack(id, order, idsNow());
          if (target) at().reorderActiveReminders(id, target);
        };
        if (!sayMoved(before, after, undo)) at().say(undoCategory ? categoryWords(category) : 'Order changed', { undo });
      },

      /** The clock decides again. What has no time keeps the order of the saved list. */
      forgetOrder() {
        const { ownOrder = {} } = at();
        at().giveOrder?.({});
        at().say('In the order of the clock again', { undo: () => at().giveOrder?.(ownOrder) });
      },

      addStep(id: string, title: string, step: string) {
        const known = new Set(find(id)?.subReminders.map((one) => one.id));
        at().addSubReminder(id, step);
        at().light?.([id]);
        at().say(`Added as a step to “${title}”`, {
          undo: () => {
            const added = find(id)?.subReminders.find((one) => !known.has(one.id) && one.title === step);
            if (added) at().deleteSubReminder(id, added.id);
          }
        });
      },

      removeStep(reminder: ReminderItem, step: SubReminder) {
        const stepsOf = () => find(reminder.id)?.subReminders ?? [];
        at().deleteSubReminder(reminder.id, step.id);
        at().say(`Step removed: ${step.title}`, {
          undo: () => {
            const known = new Set(stepsOf().map(({ id }) => id));
            // Its new id is only known once it is drawn, and a ticked one has to be ticked again.
            flushSync(() => at().addSubReminder(reminder.id, step.title));
            const again = stepsOf().find(({ id }) => !known.has(id));
            if (again && step.completed) at().toggleSubReminder(reminder.id, again.id);
          }
        });
      }
    };
  }, []);

  return { changes, shown, onItsWay };
}
