import { useMemo, type ReactNode, type RefObject } from 'react';
import { Drawer } from '../../../core/ui/Drawer';
import { SettlingList } from '../../../core/ui/SettlingList';
import { groupByDay, inOneList, type ListedReminder } from '../../../domain/reminders/listGroups';
import { daysInOwnOrder, type OwnOrder } from '../../../domain/reminders/ownOrder';
import type { ReminderCategory, ReminderItem } from '../../../domain/reminders/types';
import { useCarryInList } from '../carry/useCarryInList';
import { WeekAgendaView } from './WeekAgendaView';
import { ByCategory, ByDay, ByPartOfDay, InOneLine, type RenderRow } from './listLayouts';

export type ReminderDisplayMode = 'list' | 'agenda';

/** By day, today from morning to night, by category, or one line after the other. */
export type ListLayout = 'days' | 'parts' | 'categories' | 'flat';

interface ReminderResultsProps {
  /** The page around it. A row can be carried anywhere in it. */
  page: RefObject<HTMLElement | null>;
  carrying: Omit<Parameters<typeof useCarryInList>[1], 'items' | 'now'>;
  displayMode: ReminderDisplayMode;
  weekOffset: number;
  onChangeWeekOffset: (offset: number) => void;
  onSelectReminder: (id: string) => void;
  now: Date;
  active: ReminderItem[];
  completed: ReminderItem[];
  layout: ListLayout;
  /** Wins over the clock in the groups by day and by category, but not in one long list. */
  ownOrder: OwnOrder;
  /** Stands above a list that is one line after the other, and says what it shows. */
  heading?: ReactNode;
  onShowCategory: (category: ReminderCategory | null) => void;
  /** Says "Today" also on a day without anything to do, and offers to see it from morning to night. */
  alwaysToday: boolean;
  /** Only what has a day is shown. */
  needsDay: boolean;
  onShowParts: () => void;
  /** What is typed in the search. */
  query: string;
  /** Makes a reminder of the words nothing was found for. */
  onAddQuery: () => void;
  /** All open ones, also those that are not shown: a short list breathes, a long one is closer together. */
  openCount: number;
  /** There is room for two pages side by side. */
  roomy: boolean;
  /** These are not folded away. */
  keep: ReadonlySet<string>;
  completedOpen: boolean;
  onToggleCompleted: () => void;
  renderRow: RenderRow;
}

/** What the page shows below its filters: the list in groups or the calendar, and what is done. */
export function ReminderResults({
  page,
  carrying,
  displayMode,
  weekOffset,
  onChangeWeekOffset,
  onSelectReminder,
  now,
  active,
  completed,
  layout,
  ownOrder,
  heading,
  onShowCategory,
  alwaysToday,
  needsDay,
  onShowParts,
  query,
  onAddQuery,
  openCount,
  roomy,
  keep,
  completedOpen,
  onToggleCompleted,
  renderRow
}: ReminderResultsProps) {
  const groups = useMemo(() => groupByDay(active, now), [active, now]);
  const days = useMemo(() => daysInOwnOrder(groups, ownOrder), [groups, ownOrder]);
  const items = useMemo(() => inOneList(groups), [groups]);
  const inHand = useCarryInList(page, { items, now, ...carrying });
  const much = openCount <= 6 ? 'few' : openCount > 24 ? 'many' : undefined;

  // While something is carried only the gap moves. The rows are still the same, so they are not drawn again.
  const drawn = useMemo(() => new WeakMap<ListedReminder, ReactNode>(), [renderRow]);
  const rowOnce: RenderRow = (reminder, mode, place, above, isInHand) => {
    if (!place || isInHand) return renderRow(reminder, mode, place, above, isInHand);
    if (!drawn.has(place)) drawn.set(place, renderRow(reminder, mode, place, above));
    return drawn.get(place);
  };
  const list = { now, much, inHand, renderRow: rowOnce } as const;

  return (
    <>
      {displayMode === 'agenda' ? (
        <div className="rem-calendar">
          <WeekAgendaView
            reminders={active}
            weekOffset={weekOffset}
            onChangeWeekOffset={onChangeWeekOffset}
            onSelectReminder={onSelectReminder}
            renderReminderCard={(reminder) => renderRow(reminder, 'agenda')}
          />
        </div>
      ) : active.length === 0 && layout !== 'parts' && !(alwaysToday && openCount > 0) ? (
        <div className="empty rem-now rem-empty">
          <p>{query.trim() ? `No reminder with “${query.trim()}” yet.` : 'Nothing here. Enjoy the quiet.'}</p>
          {query.trim() && (
            <button type="button" className="btn" onClick={onAddQuery}>
              Add it
            </button>
          )}
        </div>
      ) : layout === 'flat' ? (
        <InOneLine {...list} groups={groups} heading={heading} />
      ) : layout === 'parts' ? (
        <ByPartOfDay {...list} groups={days} />
      ) : layout === 'categories' ? (
        <ByCategory {...list} groups={groups} ownOrder={ownOrder} onShowCategory={onShowCategory} />
      ) : (
        <ByDay
          {...list}
          groups={days}
          alwaysToday={alwaysToday}
          needsDay={needsDay}
          roomy={roomy}
          keep={keep}
          onShowParts={alwaysToday ? onShowParts : undefined}
        />
      )}

      {completed.length > 0 && (
        <div className="completed-drawer">
          <Drawer label="Completed" count={completed.length} open={completedOpen} onToggle={onToggleCompleted}>
            <SettlingList order={completed.map(({ id }) => id).join()} much={much}>
              {completed.map((reminder) => renderRow(reminder, 'completed'))}
            </SettlingList>
          </Drawer>
        </div>
      )}
    </>
  );
}
