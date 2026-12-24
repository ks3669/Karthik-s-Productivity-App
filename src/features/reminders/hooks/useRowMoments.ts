import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { ReminderItem } from '../../../domain/reminders/types';

/** As long as the light of a found row takes to come and go. */
const LIT_MS = 2900;

const NONE: ReadonlySet<string> = new Set();

/**
 * Keeps a row where it is although it belongs somewhere else by now: for a moment after its tick, so
 * that the tick can be seen, and as long as its calendar is open. `placed` are the reminders as the
 * list should sort them. What a row shows is always the real one.
 */
export function useHeldRows(reminders: ReminderItem[]) {
  const [held, setHeld] = useState<ReadonlyMap<string, ReminderItem>>(new Map());
  const timers = useRef(new Map<string, number>());

  useEffect(() => {
    const running = timers.current;
    return () => running.forEach((timer) => window.clearTimeout(timer));
  }, []);

  const letGo = useCallback((id: string) => {
    window.clearTimeout(timers.current.get(id));
    timers.current.delete(id);
    setHeld((all) => {
      if (!all.has(id)) return all;
      const rest = new Map(all);
      rest.delete(id);
      return rest;
    });
  }, []);

  /** `asItWas` is the reminder before the change. Without `ms` it is held until `letGo`. */
  const hold = useCallback(
    (asItWas: ReminderItem, ms?: number) => {
      window.clearTimeout(timers.current.get(asItWas.id));
      setHeld((all) => new Map(all).set(asItWas.id, asItWas));
      if (ms !== undefined) timers.current.set(asItWas.id, window.setTimeout(() => letGo(asItWas.id), ms));
    },
    [letGo]
  );

  const placed = useMemo(
    () => (held.size ? reminders.map((reminder) => held.get(reminder.id) ?? reminder) : reminders),
    [reminders, held]
  );
  return { placed, held, hold, letGo };
}

/**
 * Lights up rows that stand somewhere else now, so that the eye finds them again. `unfolded` are all
 * that were lit or looked for since the page was opened: they are never folded away.
 */
export function useLitRows() {
  const [lit, setLit] = useState(NONE);
  const [unfolded, setUnfolded] = useState(NONE);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);

  const unfold = useCallback((ids: string[]) => setUnfolded((before) => new Set([...before, ...ids])), []);
  const light = useCallback(
    (ids: string[]) => {
      window.clearTimeout(timer.current);
      setLit(new Set(ids));
      unfold(ids);
      timer.current = window.setTimeout(() => setLit(NONE), LIT_MS);
    },
    [unfold]
  );

  return { lit, light, unfolded, unfold };
}
