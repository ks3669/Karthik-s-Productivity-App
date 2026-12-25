import { record } from '../../../core/diary/record';
import { factsOf } from '../../../core/diary/tasks';
import { useRecorded, type Recorders } from '../../../core/diary/useRecorded';
import type { DiaryDetails } from '../../../domain/diary/actions';
import { countWords, planChange } from '../../../domain/diary/facts';
import { suggestStarterStep } from '../../../domain/reminders/avoidance';
import { computeNextOccurrence } from '../../../domain/reminders/occurrence';
import {
  applyPostponeToReminder, resolveOverdueTargetDate, type OverdueTarget, type RescheduleSnapshotEntry
} from '../../../domain/reminders/overdue';
import { hasActiveSchedule } from '../../../domain/reminders/schedule';
import type {
  ReminderCategory, ReminderCategoryFeedback, ReminderItem, ReminderSchedule, ReminderTag, TrashedReminderItem
} from '../../../domain/reminders/types';
import { page, placeOf, takeDraft } from './page';
import { wasNoLook } from './rowPart';

type SourceNote = { noteId: string; noteTitle: string } | null;
interface Merge {
  schedule: ReminderSchedule | null; tag?: ReminderTag; category?: ReminderCategory | null; sourceNote?: SourceNote;
  categoryFeedback?: ReminderCategoryFeedback | null;
}

/** The parts of `useReminders` that change something because someone pressed something. */
interface Tasks {
  reminders: ReminderItem[];
  trashedReminders: TrashedReminderItem[];
  addReminder: (title: string, tag: ReminderTag, schedule?: ReminderSchedule | null, category?: ReminderCategory | null,
    sourceNote?: SourceNote, categoryFeedback?: ReminderCategoryFeedback | null) => string | null;
  mergeDuplicateReminder: (id: string, updates: Merge) => void;
  restoreOriginalReminder: (id: string, title: string) => void;
  editReminderTitle: (id: string, title: string) => void;
  editSubReminderTitle: (id: string, stepId: string, title: string) => void;
  updateReminderSchedule: (id: string, schedule: ReminderSchedule | null) => void;
  updateReminderCategory: (id: string, category: ReminderCategory | null, feedback?: ReminderCategoryFeedback | null) => void;
  rescheduleReminders: (ids: string[], target: OverdueTarget) => RescheduleSnapshotEntry[];
  undoReschedule: (snapshot: RescheduleSnapshotEntry[]) => void;
  advanceRecurringReminder: (id: string) => void;
  toggleReminder: (id: string) => void;
  moveReminderToTrash: (id: string) => void;
  restoreFromTrash: (id: string) => Promise<void>;
  deletePermanently: (id: string, forcePurge?: boolean) => Promise<void>;
  addSubReminder: (id: string, title: string) => void;
  toggleSubReminder: (id: string, stepId: string) => void;
  deleteSubReminder: (id: string, stepId: string) => void;
}

/**
 * Writes a line in the action diary for each press that changes a task. Only the pages get these
 * functions, so what the app changes by itself (sync, sorting tasks into categories) stays out. The order
 * of the saved list has no line here: the app also changes it to put something back where it was.
 */
export const useRecordedReminders = <T extends Tasks>(tasks: T): T => useRecorded(tasks, recorders);

function recorders(tasks: () => Tasks, afterChange: (run: () => void) => void): Recorders<Tasks> {
  const find = (id: string) => tasks().reminders.find((one) => one.id === id);
  const inBin = (id: string) => tasks().trashedReminders.find((one) => one.id === id);
  const facts = (task: ReminderItem | undefined, all: readonly ReminderItem[] = tasks().reminders) =>
    (task ? factsOf(task, all) : {});
  const step = (task: ReminderItem | undefined, id: string) => task?.subReminders.find((one) => one.id === id);
  /** One line for a task that got another date. */
  const planned = (id: string, was: ReminderSchedule | null | undefined, next: ReminderSchedule | null | undefined,
    more: DiaryDetails) => {
    const change = planChange(was, next);
    if (change) record('task.plan', id, { ...facts(find(id)), ...change, ...more });
  };

  return {
    addReminder: (title, tag, schedule, category, sourceNote, feedback) => (id) => {
      if (!id) return;
      const twin = page.now?.draft.duplicate?.existing;
      if (twin) record('task.double', twin.id, { ...facts(find(twin.id)), keep: 'both' });
      if (feedback?.s === 'ignored') record('tip.ignore', id, { tip: 'category', category: feedback.c });
      const created: ReminderItem = {
        id, title, tag, category, completed: false, createdAt: Date.now(), subReminders: [],
        schedule: schedule && hasActiveSchedule(schedule) ? schedule : null, sourceNoteId: sourceNote?.noteId
      };
      const all = [created, ...tasks().reminders.filter((one) => one.id !== id)];
      // From the calendar when they have it before them, because that is where a free day can be seen.
      const from = page.now?.displayMode === 'agenda' ? 'calendar' : 'composer';
      record('task.add', id, { ...facts(created, all), from, ...takeDraft() });
    },

    mergeDuplicateReminder: (id, { schedule, categoryFeedback }) => {
      const was = find(id);
      const asked = Boolean(page.now?.draft.duplicate);
      if (categoryFeedback?.s === 'ignored') record('tip.ignore', id, { tip: 'category', category: categoryFeedback.c });
      record('task.double', id, {
        ...facts(was), ...planChange(was?.schedule, schedule), keep: asked ? 'new' : 'auto', ...takeDraft()
      });
    },

    // "Keep original": they do not want what the app read out of their words.
    restoreOriginalReminder: (id) => {
      const task = find(id);
      record('tip.refuse', id, { ...facts(task), ...planChange(task?.schedule, null), tip: 'schedule' });
    },

    editReminderTitle: (id, title) => {
      const task = find(id);
      if (!task || !title.trim() || title.trim() === task.title) return;
      wasNoLook();
      record('task.rename', id, {
        ...facts(task), words: countWords(title), words_was: countWords(task.title), from: placeOf(task)
      });
    },

    editSubReminderTitle: (id, stepId, title) => {
      const old = step(find(id), stepId);
      if (!old || !title.trim() || title.trim() === old.title) return;
      record('step.rename', id, {
        ...facts(find(id)), step: stepId, words: countWords(title), words_was: countWords(old.title),
        from: placeOf(find(id))
      });
    },

    // Each press in the calendar below a task comes here. There is one line for all when it closes.
    updateReminderSchedule: (id, schedule) => {
      const plan = schedule && hasActiveSchedule(schedule) ? schedule : null;
      const { part } = page;
      wasNoLook();
      if (part?.id === id && part.part === 'date') Object.assign(part, { count: part.count + 1, plan });
      else planned(id, find(id)?.schedule, plan, { from: placeOf(find(id)) });
    },

    updateReminderCategory: (id, category) => {
      const task = find(id);
      wasNoLook();
      if (!task || (task.category ?? null) === category) return;
      record('task.category', id, {
        ...facts(task), category: category ?? 'none', category_was: task.category ?? 'none',
        change: category ? 'set' : 'remove', from: placeOf(task)
      });
    },

    rescheduleReminders: (ids, target) => {
      const now = new Date();
      const day = resolveOverdueTargetDate(target, now);
      const moved = tasks().reminders.filter((one) => ids.includes(one.id));
      const from = page.now?.sprint ? 'sprint' : 'late_bar';
      if (moved.length > 1) record('tasks.move', null, { to: target, count: moved.length, from });
      for (const task of moved) {
        planned(task.id, task.schedule, applyPostponeToReminder(task, day, now).schedule, { to: target, from });
      }
    },

    undoReschedule: (snapshot) => {
      for (const { id, schedule } of snapshot) planned(id, find(id)?.schedule, schedule, { from: placeOf(find(id)) });
    },

    advanceRecurringReminder: (id) => {
      const task = find(id);
      const next = task?.schedule && computeNextOccurrence(task.schedule, new Date(), task.completedAt);
      if (!task || !next) return;
      record('task.next', id, {
        ...facts(task), ...planChange(task.schedule, next), change: undefined, done: task.completed, from: placeOf(task)
      });
    },

    toggleReminder: (id) => {
      const task = find(id);
      if (task) record(task.completed ? 'task.undone' : 'task.done', id, { ...facts(task), from: placeOf(task) });
      page.doneId = task && !task.completed ? id : null;
    },

    moveReminderToTrash: (id) => {
      const task = find(id);
      if (task) record('task.bin', id, { ...facts(task), done: task.completed || undefined, from: placeOf(task) });
    },
    restoreFromTrash: (id) => record('task.restore', id, facts(inBin(id))),
    deletePermanently: (id, forcePurge) => record('task.erase', id, { ...facts(inBin(id)), again: forcePurge || undefined }),

    addSubReminder: (id, title) => {
      const task = find(id);
      if (!task || !title.trim()) return;
      wasNoLook();
      if (page.part?.id === id) page.part.count++;
      const known = new Set(task.subReminders.map((one) => one.id));
      const how = title.trim() === suggestStarterStep(task) ? 'starter' : 'typed';
      const line: DiaryDetails = { ...facts(task), words: countWords(title), from: placeOf(task), how };
      // The step gets its id when it is saved.
      afterChange(() => record('step.add', id, {
        ...line, step: find(id)?.subReminders.find((one) => !known.has(one.id))?.id
      }));
    },
    toggleSubReminder: (id, stepId) => {
      const old = step(find(id), stepId);
      if (old) record(old.completed ? 'step.undone' : 'step.done', id, { ...facts(find(id)), step: stepId, from: placeOf(find(id)) });
    },
    deleteSubReminder: (id, stepId) => {
      const old = step(find(id), stepId);
      if (!old) return;
      record('step.remove', id, { ...facts(find(id)), step: stepId, done: old.completed || undefined, from: placeOf(find(id)) });
    }
  };
}
