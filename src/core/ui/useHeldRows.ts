import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

/**
 * Keeps a row where it is although it belongs somewhere else by now: for a moment after its tick, so
 * that the tick can be seen, and as long as its calendar is open. `placed` are the rows as the list
 * should sort them. What a row shows is always the real one.
 */
export function useHeldRows<Row extends { id: string }>(rows: Row[]) {
  const [held, setHeld] = useState<ReadonlyMap<string, Row>>(new Map());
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

  /** `asItWas` is the row before the change. Without `ms` it is held until `letGo`. */
  const hold = useCallback(
    (asItWas: Row, ms?: number) => {
      window.clearTimeout(timers.current.get(asItWas.id));
      setHeld((all) => new Map(all).set(asItWas.id, asItWas));
      if (ms !== undefined) timers.current.set(asItWas.id, window.setTimeout(() => letGo(asItWas.id), ms));
    },
    [letGo]
  );

  const placed = useMemo(() => (held.size ? rows.map((row) => held.get(row.id) ?? row) : rows), [rows, held]);
  return { placed, held, hold, letGo };
}
