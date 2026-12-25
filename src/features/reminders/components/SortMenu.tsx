import type { ReactNode } from 'react';
import { ArrowDownWideNarrow, Check } from 'lucide-react';
import { MoreMenu } from '../../../core/ui/MoreMenu';
import { CATEGORY_ORDER } from '../../../domain/reminders/listGroups';
import { REMINDER_CATEGORY_LABELS, type ReminderCategory } from '../../../domain/reminders/types';
import type { ReminderFilters } from '../hooks/useReminderFilters';

export const categoryLabel = (category: ReminderCategory | null) =>
  category ? REMINDER_CATEGORY_LABELS[category] : 'No category';

interface SortMenuProps {
  filters: ReminderFilters;
  /** Only there when something stands where somebody put it, and not where the clock has it. */
  onForgetOrder?: () => void;
}

/** Everything by day or by category, or one category alone. And the way back to the order of the clock. */
export function SortMenu({ filters, onForgetOrder }: SortMenuProps) {
  const { filter, sort, category, categoryCounts, openCount } = filters;
  const isOne = filter === 'category';
  const isByCategory = sort === 'category' && !isOne;

  return (
    <span className="rem-sort">
      <MoreMenu
        label={isByCategory ? 'Sort: By category' : 'Sort'}
        className={`chip${isByCategory ? ' is-active' : ''}`}
        icon={
          <>
            <ArrowDownWideNarrow size={16} aria-hidden="true" />
            <span>{isByCategory ? 'By category' : 'Sort'}</span>
          </>
        }
      >
        {(close) => {
          const line = (words: string, count: number, isChosen: boolean | undefined, choose: () => void, sign?: ReactNode) => (
            <button
              key={words}
              type="button"
              className="menu-item"
              aria-pressed={isChosen}
              onClick={() => {
                choose();
                close();
              }}
            >
              <span className="rem-sort-sign" aria-hidden="true">
                {sign ?? (isChosen && <Check size={14} />)}
              </span>
              <span>{words}</span>
              {count > 0 && <span className="count ms-auto">{count}</span>}
            </button>
          );
          return (
            <>
              {line('All, by day', openCount, !isByCategory && !isOne, () => filters.sortBy('day'))}
              {line('All, by category', 0, isByCategory, () => filters.sortBy('category'))}
              <div className="menu-line" />
              {[...CATEGORY_ORDER, null].map((one) =>
                line(
                  categoryLabel(one),
                  categoryCounts.get(one) ?? 0,
                  isOne && category === one,
                  () => filters.showCategory(one),
                  <i className={one ? 'dot' : 'dot is-none'} data-kind={one ?? undefined} />
                )
              )}
              {onForgetOrder && (
                <>
                  <div className="menu-line" />
                  {line('Forget my own order', 0, undefined, onForgetOrder)}
                </>
              )}
            </>
          );
        }}
      </MoreMenu>
    </span>
  );
}
