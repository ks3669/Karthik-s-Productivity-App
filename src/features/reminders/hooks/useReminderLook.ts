import { useState, type RefObject } from 'react';
import { useTwoPages } from '../../../core/ui/useTwoPages';
import type { ReminderFilters } from './useReminderFilters';
import { useSplitScreen } from './useSplitScreen';

/** What stands on the page: the list, the list on two pages side by side, or the calendar. */
export type ReminderLook = 'list' | 'split' | 'agenda';

/** How the page shows its reminders, and whether the filters stand above them. */
export function useReminderLook(page: RefObject<HTMLElement | null>, filters: Pick<ReminderFilters, 'filter' | 'sort'>) {
  const [isCalendar, setCalendar] = useState(false);
  const canSplit = useTwoPages(page);
  const [wantsSplit, setWantsSplit] = useSplitScreen();
  const look: ReminderLook = isCalendar ? 'agenda' : canSplit && wantsSplit ? 'split' : 'list';

  // Above the plain list they only stand when somebody asks for them, or has chosen something in them.
  const [filtersOpen, setFiltersOpen] = useState(false);
  const hasToStand = look !== 'list' || filters.filter !== 'all' || filters.sort !== 'day';
  return {
    look,
    canSplit,
    show: (next: ReminderLook) => {
      setCalendar(next === 'agenda');
      if (next !== 'agenda') setWantsSplit(next === 'split');
    },
    /** Makes sure that rows can be seen and not only days. */
    showList: () => setCalendar(false),
    showsFilters: hasToStand || filtersOpen,
    /** For the menu. Left out where nothing can be changed about it. */
    filterChoice: hasToStand ? undefined : { isOpen: filtersOpen, open: setFiltersOpen }
  };
}
