import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';
import type { Day } from '../../../domain/finance/types';

/** The last place for which something is true, or -1. Not every browser has `findLastIndex`. */
export function lastPlace<T>(all: readonly T[], isWanted: (one: T) => boolean): number {
  let index = all.length - 1;
  while (index >= 0 && !isWanted(all[index] as T)) index -= 1;
  return index;
}

interface AlongOptions {
  /** The day every place of the chart begins with, oldest first. What was chosen is kept by its day, also when the lines change. */
  days: readonly Day[];
  /** Where it stands before anybody has chosen. */
  start: number;
  /** Which place a point belongs to. It gets how far to the right it is, from 0 to 1. */
  placeAt: (part: number) => number;
  /** How many places Page up and Page down go. */
  far: number;
  /** Enter leads on from where it stands. */
  onEnter: (at: number) => void;
}

/**
 * Goes along the places of a chart. A finger, a press of the mouse and the arrow keys choose one. A mouse that only moves
 * shows what it points at. Once something was pressed, that comes back when the mouse leaves, so that nobody loses it on
 * the way to the button that leads on.
 */
export function useAlong({ days, start, placeAt, far, onEnter }: AlongOptions) {
  const [chosen, setChosen] = useState<Day | null>(null);
  const [seen, setSeen] = useState<Day | null>(null);
  const beforeFinger = useRef<Day | null>(null);
  const last = days.length - 1;
  const indexOf = (day: Day | null) => (day === null ? -1 : days.indexOf(day));
  const at = [indexOf(seen), indexOf(chosen), start].find((one) => one >= 0) ?? 0;

  const dayAt = (place: number): Day | null => days[Math.min(last, Math.max(0, place))] ?? null;
  const dayBelow = (event: PointerEvent<HTMLElement>): Day | null => {
    const box = event.currentTarget.getBoundingClientRect();
    return box.width ? dayAt(placeAt(Math.min(1, Math.max(0, (event.clientX - box.left) / box.width)))) : null;
  };
  const choose = (day: Day | null) => {
    setSeen(null);
    setChosen(day);
  };

  const places: Record<string, number> = {
    ArrowLeft: at - 1, ArrowDown: at - 1, ArrowRight: at + 1, ArrowUp: at + 1, PageDown: at - far, PageUp: at + far, Home: 0, End: last
  };
  return {
    at,
    plot: {
      role: 'slider',
      tabIndex: 0,
      'aria-valuemin': 1,
      'aria-valuemax': days.length,
      'aria-valuenow': at + 1,
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        if (event.button > 0) return;
        beforeFinger.current = chosen;
        choose(dayBelow(event));
      },
      onPointerMove: (event: PointerEvent<HTMLElement>) => {
        if (event.buttons & 1) choose(dayBelow(event));
        else setSeen(dayBelow(event));
      },
      // The finger moves the page and not the chart, so nothing was chosen.
      onPointerCancel: () => choose(beforeFinger.current),
      onPointerLeave: () => {
        if (chosen !== null) setSeen(null);
      },
      onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
        const to = places[event.key];
        if (event.altKey || event.ctrlKey || event.metaKey || (to === undefined && event.key !== 'Enter')) return;
        event.preventDefault();
        if (to === undefined) onEnter(at);
        else choose(dayAt(to));
      }
    }
  } as const;
}
