import { useEffect, useMemo, useState, type ReactNode, type RefObject } from 'react';
import { Drawer } from '../../../core/ui/Drawer';
import { SettlingList } from '../../../core/ui/SettlingList';
import { Shore } from '../../../core/ui/Shore';
import { groupByDay, inOneList, type ListedReminder } from '../../../domain/reminders/listGroups';
import { daysInOwnOrder, type OwnOrder } from '../../../domain/reminders/ownOrder';
import type { ReminderCategory, ReminderItem } from '../../../domain/reminders/types';
import { useCarryInList } from '../carry/useCarryInList';
import { useDayFolds } from '../hooks/useDayFolds';
import type { CalendarOnShow } from '../hooks/useCalendarOnShow';
import type { ReminderLook } from '../hooks/useReminderLook';
import { WeekAgendaView, type AddingAt } from './WeekAgendaView';
import { byCategory, byDay, byNow, byPartOfDay, inOneLine, nothing, type RenderRow } from './listLayouts';

/** By day, only today from morning to night, by category, or one line after the other. */
export type ListLayout = 'days' | 'parts' | 'categories' | 'flat';

interface ReminderResultsProps {
  /** The page around it. A row can be carried anywhere in it. */
  page: RefObject<HTMLElement | null>;
  carrying: Omit<Parameters<typeof useCarryInList>[1], 'items' | 'now'>;
  look: ReminderLook;
  /** For the calendar: what it shows, and where the line to add one is open. */
  calendar: CalendarOnShow;
  /** Begins a new reminder for a day (YYYY-MM-DD), or for no day. */
  onAddOn: (day: string | null, at?: AddingAt) => void;
  addingAt: AddingAt | null;
  addLine: ReactNode;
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
  /** These are not folded away, and for `revealed` the group they are in opens. */
  keep: ReadonlySet<string>;
  revealed: ReadonlySet<string>;
  completedOpen: boolean;
  onToggleCompleted: () => void;
  renderRow: RenderRow;
}

/** What the page shows below its filters: the list in groups or the calendar, and what is done. */
export function ReminderResults({
  page,
  carrying,
  look,
  calendar,
  onAddOn,
  addingAt,
  addLine,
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
  keep,
  revealed,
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
  const folds = useDayFolds(days, now, revealed);
  // What comes much later is folded away again once the list is put together in another way.
  const [isUnfolded, setUnfolded] = useState(false);
  useEffect(() => setUnfolded(false), [look, layout]);

  const drawList = () => {
    if (active.length === 0 && layout !== 'parts' && !(alwaysToday && openCount > 0)) {
      // One that is done is found too. It stands right below, and nothing has to be said about it.
      const isFound = words && completed.length > 0;
      return nothing({ ...list, words: !isFound && <NothingHere key="nothing" {...{ words, isElsewhere, onLookEverywhere, onAddQuery }} /> });
    }
    if (layout === 'flat') return inOneLine({ ...list, groups, heading });
    if (layout === 'parts') return byPartOfDay({ ...list, groups: days });
    if (layout === 'categories') return byCategory({ ...list, groups, ownOrder, onShowCategory });
    const inGroups = { ...list, groups: days, alwaysToday, needsDay, keep, isUnfolded, onUnfold: () => setUnfolded(true) };
    return look === 'split'
      ? byDay({ ...inGroups, onShowParts: alwaysToday ? onShowParts : undefined })
      : byNow({ ...inGroups, folds });
  };

  return (
    <>
      {look === 'agenda' ? (
        <div className="rem-calendar">
          {heading && <div className="grp">{heading}</div>}
          <WeekAgendaView
            reminders={active}
            finished={completed}
            now={now}
            calendar={calendar}
            onAddOn={onAddOn}
            addingAt={addingAt}
            addLine={addLine}
            carrying={carrying}
            ownOrder={ownOrder}
            query={query}
            nothingFound={<NothingHere {...{ words, isElsewhere, onLookEverywhere, onAddQuery }} />}
            renderReminderCard={(reminder, place, above) => renderRow(reminder, reminder.completed ? 'completed' : 'agenda', place, above)}
          />
        </div>
      ) : (
        drawList()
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
      {look === 'list' && <Shore isEmpty={layout !== 'days' || !folds.isAllOpen} />}
    </>
  );
}

/** What is said, and what can be done, where no reminder is. */
function NothingHere({ words, isElsewhere, onLookEverywhere, onAddQuery }: {
  words: string;
  isElsewhere: boolean;
  onLookEverywhere?: () => void;
  onAddQuery: () => void;
}) {
  return (
    <div className="empty rem-empty">
      <p>{emptyMessage(words, isElsewhere)}</p>
      {words && (
        <button type="button" className="btn" onClick={isElsewhere ? onLookEverywhere : onAddQuery}>
          {isElsewhere ? 'Look everywhere' : 'Add it'}
        </button>
      )}
    </div>
  );
}

function emptyMessage(words: string, isElsewhere: boolean) {
  if (!words) return 'Nothing here. Enjoy the quiet.';
  return isElsewhere ? `“${words}” is not in this part of your list.` : `No reminder with “${words}” yet.`;
}
