import { useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react';
import { Drawer } from '../../../core/ui/Drawer';
import { SettlingList } from '../../../core/ui/SettlingList';
import { groupByDay, inOneList, type ListedReminder } from '../../../domain/reminders/listGroups';
import { daysInOwnOrder, type OwnOrder } from '../../../domain/reminders/ownOrder';
import type { ReminderCategory, ReminderItem } from '../../../domain/reminders/types';
import { useCarryInList } from '../carry/useCarryInList';
import { WeekAgendaView } from './WeekAgendaView';
import { byCategory, byDay, byPartOfDay, inOneLine, nothing, type RenderRow } from './listLayouts';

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
  /** Begins a new reminder for a day (YYYY-MM-DD), or for no day. */
  onAddOn: (day: string | null) => void;
  now: Date;
  active: ReminderItem[];
  completed: ReminderItem[];
  layout: ListLayout;
  /** Wins over the clock in the groups by day and by category, but not in one long list. */
  ownOrder: OwnOrder;
  /** Says what a list shows that the app put together, and what can be done with it. */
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
  /** Something was found, but not among what is shown now. */
  isElsewhere?: boolean;
  onLookEverywhere?: () => void;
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
  onAddOn,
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
  isElsewhere = false,
  onLookEverywhere,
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
  const rowOnce = useMemo<RenderRow>(() => {
    const drawn = new WeakMap<ListedReminder, ReactNode>();
    return (reminder, mode, place, above, isInHand) => {
      if (!place || isInHand) return renderRow(reminder, mode, place, above, isInHand);
      if (!drawn.has(place)) drawn.set(place, renderRow(reminder, mode, place, above));
      return drawn.get(place);
    };
  }, [renderRow]);
  const list = { now, much, inHand, renderRow: rowOnce } as const;
  const words = query.trim();
  // What comes much later is folded away again once the list is put together in another way.
  const [isUnfolded, setUnfolded] = useState(false);
  useEffect(() => setUnfolded(false), [displayMode, layout]);

  return (
    <>
      {displayMode === 'agenda' ? (
        <div className="rem-calendar">
          {heading && <div className="grp">{heading}</div>}
          <WeekAgendaView
            reminders={active}
            now={now}
            weekOffset={weekOffset}
            onChangeWeekOffset={onChangeWeekOffset}
            onLight={carrying.show}
            onAddOn={onAddOn}
            carrying={carrying}
            ownOrder={ownOrder}
            renderReminderCard={(reminder, place) =>
              renderRow(reminder, 'agenda', place, place.day ? 'thisDay' : 'anyDay')
            }
          />
        </div>
      ) : active.length === 0 && layout !== 'parts' && !(alwaysToday && openCount > 0) ? (
        nothing({
          ...list,
          // One that is done is found too. It stands right below, and nothing has to be said about it.
          words: !(words && completed.length > 0) && (
            <div className="empty rem-empty" key="nothing">
              <p>
                {emptyMessage(words, isElsewhere)}
              </p>
              {words && (
                <button type="button" className="btn" onClick={isElsewhere ? onLookEverywhere : onAddQuery}>
                  {isElsewhere ? 'Look everywhere' : 'Add it'}
                </button>
              )}
            </div>
          )
        })
      ) : layout === 'flat' ? (
        inOneLine({ ...list, groups, heading })
      ) : layout === 'parts' ? (
        byPartOfDay({ ...list, groups: days })
      ) : layout === 'categories' ? (
        byCategory({ ...list, groups, ownOrder, onShowCategory })
      ) : (
        byDay({
          ...list,
          groups: days,
          alwaysToday,
          needsDay,
          roomy,
          keep,
          isUnfolded,
          onUnfold: () => setUnfolded(true),
          onShowParts: alwaysToday ? onShowParts : undefined
        })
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

function emptyMessage(words: string, isElsewhere: boolean) {
  if (!words) return 'Nothing here. Enjoy the quiet.';
  return isElsewhere ? `“${words}” is not in this part of your list.` : `No reminder with “${words}” yet.`;
}
