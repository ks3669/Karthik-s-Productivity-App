import type { Day } from '../types';

/** The first and the last day of some lines. Empty strings when there are none. */
export function span(lines: ReadonlyArray<{ date: Day }>): { from: Day; to: Day } {
  let from = '';
  let to = '';
  for (const line of lines) {
    if (!from || line.date < from) from = line.date;
    if (!to || line.date > to) to = line.date;
  }
  return { from, to };
}

export const daysBetween = (a: Day, b: Day) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
