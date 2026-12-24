import { useMemo, useState, type ReactNode } from 'react';
import { Drawer } from '../../../core/ui/Drawer';
import { pressable } from '../../../core/ui/pressable';
import { dayTitle, onDay, type SaidAbove } from '../../../domain/reminders/inWords';
import {
  foldLater,
  groupByCategory,
  groupByDay,
  inOneList,
  type ListedReminder
} from '../../../domain/reminders/listGroups';
import { toIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderCategory, ReminderItem } from '../../../domain/reminders/types';
import { SettlingList } from './SettlingList';
import { categoryLabel } from './SortMenu';
import { WeekAgendaView } from './WeekAgendaView';

export type ReminderDisplayMode = 'list' | 'agenda';
export type CardMode = 'active' | 'agenda' | 'completed';

/** Draws one row. `place` says where an open one stands, `above` what its heading says already. */
export type RenderRow = (
  reminder: ReminderItem,
  mode: CardMode,
  place?: ListedReminder,
  above?: SaidAbove | 'category'
) => ReactNode;

/**
 * How the list is put together: by day, by category, or one line after the other, as for a search
 * and for most filters. Such a list can have a heading of its own.
 */
export type ListLayout = 'days' | 'categories' | 'flat';

interface ReminderResultsProps {
  displayMode: ReminderDisplayMode;
  weekOffset: number;
  onChangeWeekOffset: (offset: number) => void;
  onSelectReminder: (id: string) => void;
  now: Date;
  active: ReminderItem[];
  completed: ReminderItem[];
  layout: ListLayout;
  /** Stands above a flat list and says what it shows. */
  heading?: ReactNode;
  onShowCategory: (category: ReminderCategory | null) => void;
  /** Says "Today" also on a day without anything to do. */
  alwaysToday: boolean;
  /** What is typed in the search. */
  query: string;
  /** Makes a reminder of the words nothing was found for. */
  onAddQuery: () => void;
  /** All open ones, also those that are not shown: a short list breathes, a long one is closer together. */
  openCount: number;
  /** These are not folded away. */
  keep: ReadonlySet<string>;
  completedOpen: boolean;
  onToggleCompleted: () => void;
  renderRow: RenderRow;
}

/** What the page shows below its filters: the list in groups or the calendar, and what is done. */
export function ReminderResults({
  displayMode,
  weekOffset,
  onChangeWeekOffset,
  onSelectReminder,
  now,
  active,
  completed,
  layout,
  heading,
  onShowCategory,
  alwaysToday,
  query,
  onAddQuery,
  openCount,
  keep,
  completedOpen,
  onToggleCompleted,
  renderRow
}: ReminderResultsProps) {
  const groups = useMemo(() => groupByDay(active, now), [active, now]);
  const much = openCount <= 6 ? 'few' : openCount > 24 ? 'many' : undefined;

  return (
    <>
      {displayMode === 'agenda' ? (
        <WeekAgendaView
          reminders={active}
          weekOffset={weekOffset}
          onChangeWeekOffset={onChangeWeekOffset}
          onSelectReminder={onSelectReminder}
          renderReminderCard={(reminder) => renderRow(reminder, 'agenda')}
        />
      ) : active.length === 0 && !(alwaysToday && openCount > 0) ? (
        <div className="empty rem-empty">
          <p>{query.trim() ? `No reminder with “${query.trim()}” yet.` : 'Nothing here. Enjoy the quiet.'}</p>
          {query.trim() && (
            <button type="button" className="btn" onClick={onAddQuery}>
              Add it
            </button>
          )}
        </div>
      ) : layout === 'flat' ? (
        <SettlingList order={orderOf(inOneList(groups))} much={much}>
          {heading && (
            <div className="grp" key="heading">
              {heading}
            </div>
          )}
          {inOneList(groups).map((place) => renderRow(place.reminder, 'active', place))}
        </SettlingList>
      ) : layout === 'categories' ? (
        <CategoryGroups groups={groups} much={much} onShowCategory={onShowCategory} renderRow={renderRow} />
      ) : (
        <DayGroups groups={groups} now={now} alwaysToday={alwaysToday} much={much} keep={keep} renderRow={renderRow} />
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

/** What moves the lines of a list: who is in it, in which order, and with how many steps. */
const orderOf = (items: ListedReminder[]) =>
  items.map(({ reminder }) => `${reminder.id}:${reminder.subReminders.length}`).join();

interface CategoryGroupsProps {
  groups: ReturnType<typeof groupByDay>;
  much?: 'few' | 'many';
  onShowCategory: (category: ReminderCategory | null) => void;
  renderRow: RenderRow;
}

/** One group for each category that has something in it. Its heading shows only this one. */
function CategoryGroups({ groups, much, onShowCategory, renderRow }: CategoryGroupsProps) {
  const filled = groupByCategory(inOneList(groups)).filter(({ items }) => items.length > 0);
  return (
    <SettlingList order={filled.map(({ category, items }) => `${category}:${orderOf(items)}`).join(';')} much={much}>
      {filled.flatMap(({ category, items }) => [
        <div className="grp" key={`category-${category}`}>
          <h2>
            <button type="button" title="Show only these" onClick={() => onShowCategory(category)}>
              {category && <i className="dot" data-kind={category} aria-hidden="true" />}
              {categoryLabel(category)}
            </button>
          </h2>
        </div>,
        ...items.map((place) => renderRow(place.reminder, 'active', place, 'category'))
      ])}
    </SettlingList>
  );
}

interface DayGroupsProps {
  groups: ReturnType<typeof groupByDay>;
  now: Date;
  alwaysToday: boolean;
  much?: 'few' | 'many';
  keep: ReadonlySet<string>;
  renderRow: RenderRow;
}

/** Today first, right behind it what has no day, so that it is never buried, and then all the rest. */
function DayGroups({ groups, now, alwaysToday, much, keep, renderRow }: DayGroupsProps) {
  const [unfolded, setUnfolded] = useState(false);
  const { today, anyDay, later } = groups;
  const { shown, folded } = unfolded ? { shown: later, folded: [] } : foldLater(later, now, { keep });
  const thisDay = toIsoDate(now);
  const rows = (items: ListedReminder[], above?: SaidAbove) =>
    items.map((place) => renderRow(place.reminder, 'active', place, above));

  return (
    <>
      <SettlingList order={`${orderOf(today)};${orderOf(anyDay)}`} much={much}>
        {(today.length > 0 || alwaysToday) && (
          <div className="grp" key="today">
            <h2>Today</h2>
            <span className="rem-long">{dayTitle(thisDay, now)}</span>
            <span className="rem-short">{dayTitle(thisDay, now, { short: true })}</span>
          </div>
        )}
        {rows(today, 'today')}
        {today.length === 0 && alwaysToday && (
          <p className="rem-quiet" key="quiet">
            Nothing for today. Enjoy the quiet.
          </p>
        )}
        {anyDay.length > 0 && (
          <div className="grp" key="any-day">
            <h2>Any day</h2>
            <span>No day set, so they wait here where you see them.</span>
          </div>
        )}
        {rows(anyDay, 'anyDay')}
      </SettlingList>

      {later.length > 0 && (
        <SettlingList order={`${orderOf(shown)};${folded.length > 0}`} much={much}>
          <div className="grp" key="later">
            <h2>You can forget these for now</h2>
            <span>They come back on their day.</span>
          </div>
          {rows(shown)}
          {folded.length > 0 && (
            <div className="row" key="folded">
              <div className="row-line hover-row">
                <span className="row-dash" aria-hidden="true" />
                <div className="row-words">
                  <span className="row-title" {...pressable(() => setUnfolded(true))}>
                    {folded.length} more, the next one {onDay(folded[0].day!, now)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </SettlingList>
      )}
    </>
  );
}
