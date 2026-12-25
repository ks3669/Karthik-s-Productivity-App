import { useEffect, useRef } from 'react';
import { record, recordWhenQuiet, safely } from '../../../core/diary/record';
import type { ReminderItem } from '../../../domain/reminders/types';
import { factsById, page, placeOf, taskById } from './page';

/*
 * Lines for parts of the Reminders page that remember by themselves what is open in them. Each of these
 * is one line in such a part.
 */

/** Runs when a value changed because of a press, with what it was before. Never for the first one. */
function useChanged<Value>(value: Value, changed: (was: Value) => void): void {
  const last = useRef(value);
  useEffect(() => {
    const was = last.current;
    last.current = value;
    if (was !== value) safely(changed)(was);
  }, [value]);
}

/** The calendar: a week or a month, which one, and the day that is open below it. */
export function useCalendarDiary({ view, offset, opened, isDay }: {
  view: 'week' | 'month';
  offset: number;
  opened: { key: string; by: string | null } | null;
  /** What is open can also be the tasks without a day. */
  isDay: boolean;
}): void {
  useChanged(view, () => record('list.layout', null, { layout: view }));
  const at = `${view} ${offset}`;
  useChanged(at, (was) => {
    if (!was.startsWith(`${view} `)) return;
    recordWhenQuiet('calendar', () => record('list.turn', null, { layout: view, place: offset }));
  });
  useChanged(opened, () => {
    if (!opened) return;
    const task = opened.by ? factsById(opened.by) : {};
    record('list.day', opened.by, { ...task, due: isDay ? opened.key : undefined, layout: view });
  });
}

/** The two minutes were paused, or went on. They also stop by themselves when they are over. */
export const usePauseDiary = (id: string, isRunning: boolean, isOver: boolean): void =>
  useChanged(isRunning, () => {
    if (!isOver) record('ignite.pause', id, { to: isRunning ? 'off' : 'on', from: page.now?.sprint ? 'sprint' : undefined });
  });

/** They looked at what can be done with all late tasks at once. */
export const useLateDiary = (isOpen: boolean, count: number): void =>
  useChanged(isOpen, () => { if (isOpen) record('list.late', null, { count }); });

/** They look at the tasks that are folded away, because it is long until then. */
export const recordedFar = (count: number, unfold: () => void) => () => {
  record('list.far', null, { count });
  unfold();
};

/** A task that was put off often comes with an offer to begin with a small step of it. */
const recordSmaller = ({ id }: ReminderItem, isWanted: boolean) =>
  record(isWanted ? 'tip.take' : 'tip.refuse', id, { ...factsById(id), tip: 'smaller', from: placeOf(taskById(id)) });
/** They want to, and were asked for the step. */
export const useSmallerDiary = (task: ReminderItem, isAsking: boolean): void =>
  useChanged(isAsking, () => { if (isAsking) recordSmaller(task, true); });
/** They closed the offer. */
export const recordNotSmaller = safely((task: ReminderItem) => recordSmaller(task, false));
