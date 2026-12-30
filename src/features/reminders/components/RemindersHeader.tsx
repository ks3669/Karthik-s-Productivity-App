import { CalendarDays, Columns2, List } from 'lucide-react';
import { FindBox } from '../../../core/ui/FindBox';
import { PageHeader } from '../../../core/ui/PageHeader';
import type { ReminderFilters } from '../hooks/useReminderFilters';
import type { useReminderLook } from '../hooks/useReminderLook';
import { PageMenu, type PageMenuProps } from './PageMenu';

const LOOKS = [
  { id: 'list', label: 'List', Icon: List },
  { id: 'split', label: 'Split screen', Icon: Columns2 },
  { id: 'agenda', label: 'Calendar', Icon: CalendarDays }
] as const;

interface RemindersHeaderProps extends Omit<PageMenuProps, 'filterChoice'> {
  filters: ReminderFilters;
  view: Pick<ReturnType<typeof useReminderLook>, 'look' | 'canSplit' | 'show' | 'filterChoice'>;
  activeCount: number;
  doneCount: number;
}

/** The top line of the list: the title, how many there are, finding, how it is shown, and the menu of the page. */
export function RemindersHeader({
  filters,
  view: { look, canSplit, show, filterChoice },
  activeCount,
  doneCount,
  ...menu
}: RemindersHeaderProps) {
  return (
    <PageHeader title="Reminders">
      {activeCount + doneCount > 0 && (
        <span className={`rem-numbers${activeCount > 99 ? ' is-long' : ''}`}>
          {activeCount} active{doneCount > 0 && <span className="rem-long"> · {doneCount} done</span>}
        </span>
      )}
      {filters.canSearch && (
        <FindBox value={filters.searchQuery} onChange={filters.setSearchQuery} label="Search reminders" />
      )}
      <div className="seg is-icons" role="group" aria-label="Reminders layout">
        {LOOKS.filter(({ id }) => id !== 'split' || canSplit).map(({ id, label, Icon }) => (
          <button
            key={id}
            type="button"
            aria-pressed={look === id}
            aria-label={label}
            title={label}
            onClick={() => show(id)}
          >
            <Icon size={16} aria-hidden="true" />
          </button>
        ))}
      </div>
      <PageMenu filterChoice={filterChoice} {...menu} />
    </PageHeader>
  );
}
