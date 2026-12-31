import { useEffect, useState } from 'react';
import { nowAndAhead } from '../../../domain/reminders/dayParts';
import { foldLater, type ListedReminder, type ListGroups } from '../../../domain/reminders/listGroups';
import { anyDayInSight, fitDay, type FoldId } from '../../../domain/reminders/roomForDay';
import { toIsoDate } from '../../../domain/reminders/schedule';
import { useNarrow } from '../../../core/ui/useNarrow';

/** What the bar, the white line and the edge below the list take, and how high a row is. On a phone most have two lines. */
const ROOM = { wide: { taken: 145, row: 50 }, narrow: { taken: 200, row: 66 } };

type Pressable = FoldId | 'anyDay';

export interface DayFolds {
  /** Nothing is folded, so below the list there can be room. */
  isAllOpen: boolean;
  isOpen: (id: FoldId, items: readonly ListedReminder[]) => boolean;
  /** Fits by itself, so there is nothing to press. */
  fits: (id: FoldId) => boolean;
  toggle: (id: Pressable, isOpen: boolean) => void;
  /** Splits what has no day into what is in sight and what is only counted. */
  anyDay: (items: readonly ListedReminder[], keep: ReadonlySet<string>) => { shown: ListedReminder[]; more: number };
}

/** How many rows the window has room for. It only ever grows: the letters of a phone must not fold the list. */
function useRowsInWindow(): number {
  const isNarrow = useNarrow();
  const [height, setHeight] = useState(() => window.innerHeight);
  useEffect(() => {
    const look = () => setHeight((before) => Math.max(before, window.innerHeight));
    window.addEventListener('resize', look);
    return () => window.removeEventListener('resize', look);
  }, []);
  const { taken, row } = isNarrow ? ROOM.narrow : ROOM.wide;
  // Whoever has bigger letters has higher rows.
  const letters = parseFloat(getComputedStyle(document.documentElement).fontSize) / 16 || 1;
  return (height - taken) / (row * letters);
}

const howMuch = (count: number) => (count <= 6 ? 'few' : count > 24 ? 'many' : 'some');

/**
 * What stands open in the list and what is one line. That is decided once, and again when another part of the day
 * begins, when the window gets larger or when there is much more or much less to show. In between nothing opens or
 * closes by itself, because a list that folds while somebody ticks it off is restless.
 */
export function useDayFolds(groups: ListGroups, now: Date, revealed: ReadonlySet<string>): DayFolds {
  const room = useRowsInWindow();
  const { id, here, ahead } = nowAndAhead(groups.today, now);
  const all = groups.today.length + groups.anyDay.length + groups.later.length;

  const decide = () => {
    const { shown, folded } = foldLater(groups.later, now);
    const later = shown.length + Number(folded.length > 0);
    const { open, anyDay } = fitDay({ here: here.length, ahead, anyDay: groups.anyDay.length, later }, room);
    // Where all of them fit, one more that comes later stands with them.
    const hasAllDays = anyDay === groups.anyDay.length;
    const isAllOpen = hasAllDays && folded.length === 0 && open.has('later') && ahead.every((part) => open.has(part.id));
    return { open, isAllOpen, anyDay: hasAllDays ? Infinity : anyDay };
  };
  const key = [toIsoDate(now), id, room, howMuch(all)].join();
  const [made, setMade] = useState(() => ({ key, ...decide() }));
  if (made.key !== key) setMade({ key, ...decide() });

  const [pressed, setPressed] = useState<ReadonlyMap<Pressable, boolean>>(new Map());
  // One that is asked for by name is shown, also where somebody has folded its group.
  const [seen, setSeen] = useState(revealed);
  if (seen !== revealed) {
    setSeen(revealed);
    setPressed(new Map([...pressed].filter(([, isOpen]) => isOpen)));
  }
  const isRevealed = ({ reminder }: ListedReminder) => revealed.has(reminder.id);

  return {
    isAllOpen: made.isAllOpen,
    isOpen: (id, items) => made.open.has(id) || (pressed.get(id) ?? items.some(isRevealed)),
    fits: (id) => made.open.has(id),
    toggle: (id, isOpen) => setPressed(new Map([...pressed, [id, !isOpen]])),
    anyDay: (items, keep) => {
      const most = pressed.get('anyDay') ? items.length : anyDayInSight(items.length, made.anyDay);
      const shown = items.filter(({ reminder }, index) => index < most || keep.has(reminder.id));
      return { shown, more: items.length - shown.length };
    }
  };
}
