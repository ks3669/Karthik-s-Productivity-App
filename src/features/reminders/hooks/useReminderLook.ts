import { useState, type RefObject } from 'react';
import { useTwoPages } from '../../../core/ui/useTwoPages';
import type { ReminderFilters } from './useReminderFilters';
import { useSplitScreen } from './useSplitScreen';

/** What stands on the page: the list, the list on two pages side by side, or the calendar. */
export type ReminderLook = 'list' | 'split' | 'agenda';

/** The calendar has its own place in the menu, but it is the same page with the same reminders. */
export interface ReminderPlace {
  isCalendar: boolean;
  /** Goes from one to the other. */
  onShow: (place: 'reminder' | 'calendar') => void;
}

/** How the page shows its reminders, and whether the filters stand above them. */
export function useReminderLook(
  page: RefObject<HTMLElement | null>,
  filters: Pick<ReminderFilters, 'filter' | 'sort'>,
  { isCalendar, onShow }: ReminderPlace
) {
  const canSplit = useTwoPages(page);
  const [wantsSplit, setWantsSplit] = useSplitScreen();
  const look: ReminderLook = isCalendar ? 'agenda' : canSplit && wantsSplit ? 'split' : 'list';

  // Above the plain list and the calendar they only stand when somebody asks for them, or has chosen something in them.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const hasToStand = look === 'split' || filters.filter !== 'all' || filters.sort !== 'day';
  return {
    look,
    canSplit,
    show: (next: ReminderLook) => {
      if (next === 'agenda') return onShow('calendar');
      setWantsSplit(next === 'split');
      if (isCalendar) onShow('reminder');
    },
    /** Makes sure that rows can be seen and not only days. */
    showList: () => {
      if (isCalendar) onShow('reminder');
    },
    showsFilters: hasToStand || filtersOpen,
    /** For the menu. Left out where nothing can be changed about it. */
    filterChoice: hasToStand ? undefined : { isOpen: filtersOpen, open: setFiltersOpen }
  };
}
