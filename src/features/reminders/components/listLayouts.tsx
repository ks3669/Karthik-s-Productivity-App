import { useState, type ReactNode } from 'react';
import { Sunrise } from 'lucide-react';
import { pressable } from '../../../core/ui/pressable';
import { partsOfToday, type DayPart } from '../../../domain/reminders/dayParts';
import { clockTime, dayTitle, onDay, type SaidAbove } from '../../../domain/reminders/inWords';
import {
  foldLater,
  groupByCategory,
  inOneList,
  onTwoPages,
  type ListedReminder,
  type ListGroups
} from '../../../domain/reminders/listGroups';
import { categoryKey, inOwnOrder, type OwnOrder } from '../../../domain/reminders/ownOrder';
import { toIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderCategory, ReminderItem } from '../../../domain/reminders/types';
import { SettlingList } from './SettlingList';
import { categoryLabel } from './SortMenu';

/* The ways the list can be put together. Each is one list, or two that stand on two pages where
   there is room for them and one after the other everywhere else. */

export type CardMode = 'active' | 'agenda' | 'completed';

/** Draws one row. `place` says where an open one stands, `above` what its heading says already. */
export type RenderRow = (
  reminder: ReminderItem,
  mode: CardMode,
  place?: ListedReminder,
  above?: SaidAbove | 'category'
) => ReactNode;

interface LayoutProps {
  groups: ListGroups;
  now: Date;
  /** A short list breathes, a long one is closer together. */
  much?: 'few' | 'many';
  renderRow: RenderRow;
}

/** What moves the lines of a list: who is in it, in which order, and with how many steps. */
const orderOf = (items: ListedReminder[]) =>
  items.map(({ reminder }) => `${reminder.id}:${reminder.subReminders.length}`).join();

/** Today first, right behind it what has no day, so that it is never buried, and then all the rest. */
export function ByDay({
  groups,
  now,
  much,
  renderRow,
  alwaysToday,
  roomy,
  keep,
  onShowParts
}: LayoutProps & {
  /** Says "Today" also on a day without anything to do. */
  alwaysToday: boolean;
  /** There is a whole page for what comes later. */
  roomy: boolean;
  /** These are not folded away. */
  keep: ReadonlySet<string>;
  /** Shows today from morning to night. Left out where that would show something else. */
  onShowParts?: () => void;
}) {
  const [unfolded, setUnfolded] = useState(false);
  const { today, anyDay, later } = groups;
  const { shown, folded } = unfolded ? { shown: later, folded: [] } : foldLater(later, now, { roomy, keep });
  const thisDay = toIsoDate(now);
  const rows = (items: ListedReminder[], above?: SaidAbove) =>
    items.map((place) => renderRow(place.reminder, 'active', place, above));

  return (
    <>
      <SettlingList order={`${orderOf(today)};${orderOf(anyDay)}`} className="rem-now" much={much}>
        {(today.length > 0 || alwaysToday) && (
          <div className="grp" key="today">
            <h2>Today</h2>
            <span className="rem-long">{dayTitle(thisDay, now)}</span>
            <span className="rem-short">{dayTitle(thisDay, now, { short: true })}</span>
            {onShowParts && today.length > 1 && (
              <button
                type="button"
                // In the morning the day still has to be planned, so then it is easier to see.
                className={`btn plain rem-day-parts${now.getHours() < 12 ? ' is-strong' : ''}`}
                title="See today from morning to night"
                onClick={onShowParts}
              >
                <Sunrise size={15} aria-hidden="true" />
                Morning to night
              </button>
            )}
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
        <SettlingList order={`${orderOf(shown)};${folded.length > 0}`} className="rem-rest on-right" much={much}>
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

/** Today from morning to night. What can be done now comes first, then the parts still to come. */
export function ByPartOfDay({ groups, now, much, renderRow }: LayoutProps) {
  const { parts, anyTime } = partsOfToday(groups.today, now);
  // Marked "Today" by hand but planned for another day: it is shown too, and it says its day.
  const others = [...groups.anyDay, ...groups.later];
  const filled = parts.filter(({ items }) => items.length > 0);
  const begun = filled.filter(({ ahead }) => !ahead);
  const ahead = filled.filter((part) => part.ahead);
  const next = ahead[0]?.items[0];
  const nothingNow = begun.length + anyTime.length + others.length === 0;

  const orderOfParts = (some: DayPart[]) => some.map(({ id, items }) => `${id}:${orderOf(items)}`).join(';');
  const linesOf = ({ id, name, items }: DayPart) => [
    <div className="grp" key={id}>
      <h2>{name}</h2>
    </div>,
    ...items.map((place) => renderRow(place.reminder, 'active', place, 'partOfToday'))
  ];

  return (
    <>
      <SettlingList
        order={`${orderOfParts(begun)};${orderOf(anyTime)};${orderOf(others)}`}
        className="rem-now"
        much={much}
      >
        {begun.flatMap(linesOf)}
        {anyTime.length + others.length > 0 && (
          <div className="grp" key="any-time">
            <h2>Do these anytime today</h2>
            <span>No time set. Begin with the one that feels easy.</span>
          </div>
        )}
        {anyTime.map((place) => renderRow(place.reminder, 'active', place, 'partOfToday'))}
        {others.map((place) => renderRow(place.reminder, 'active', place))}
        {nothingNow && (
          <p className="rem-quiet" key="quiet">
            {next && next.minutes !== null
              ? `Nothing you have to do right now. The next one is at ${clockTime(next.minutes, { short: true })}.`
              : 'Nothing for today. Enjoy the quiet.'}
          </p>
        )}
      </SettlingList>
      {ahead.length > 0 && (
        <SettlingList order={orderOfParts(ahead)} className="rem-rest on-right" much={much}>
          {ahead.flatMap(linesOf)}
        </SettlingList>
      )}
    </>
  );
}

/** One group for each category that has something in it. Its heading shows only this one. */
export function ByCategory({
  groups,
  much,
  renderRow,
  ownOrder,
  onShowCategory
}: LayoutProps & { ownOrder: OwnOrder; onShowCategory: (category: ReminderCategory | null) => void }) {
  const filled = groupByCategory(inOneList(groups))
    .filter(({ items }) => items.length > 0)
    .map(({ category, items }) => ({ category, items: inOwnOrder(items, ownOrder[categoryKey(category)]) }));
  return onTwoPages(filled).map(
    (half, page) =>
      half.length > 0 && (
        <SettlingList
          key={page}
          order={half.map(({ category, items }) => `${category}:${orderOf(items)}`).join(';')}
          className={page === 0 ? 'rem-now' : 'rem-rest on-right'}
          much={much}
        >
          {half.flatMap(({ category, items }) => [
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
      )
  );
}

/** One line after the other, for a search and for most filters. */
export function InOneLine({ groups, much, renderRow, heading }: LayoutProps & { heading?: ReactNode }) {
  const items = inOneList(groups);
  return (
    <SettlingList order={orderOf(items)} className="rem-now" much={much}>
      {heading && (
        <div className="grp" key="heading">
          {heading}
        </div>
      )}
      {items.map((place) => renderRow(place.reminder, 'active', place))}
    </SettlingList>
  );
}
