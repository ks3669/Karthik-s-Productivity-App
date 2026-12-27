import type { ReactNode } from 'react';
import { ChevronRight, Sunrise } from 'lucide-react';
import { SettlingList } from '../../../core/ui/SettlingList';
import { pressable } from '../../../core/ui/pressable';
import { nowAndAhead, partsOfToday, timeInPart, type DayPart } from '../../../domain/reminders/dayParts';
import { clockTime, dayName, dayTitle, inSentence, onDay, type SaidAbove } from '../../../domain/reminders/inWords';
import {
  foldLater,
  groupByCategory,
  inOneList,
  onTwoPages,
  type CategoryGroup,
  type ListedReminder,
  type ListGroups
} from '../../../domain/reminders/listGroups';
import { categoryKey, inOwnOrder, type OwnOrder } from '../../../domain/reminders/ownOrder';
import type { PlaceGroup } from '../../../domain/reminders/putDown';
import type { FoldId } from '../../../domain/reminders/roomForDay';
import { toIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderCategory, ReminderItem } from '../../../domain/reminders/types';
import type { InListHand } from '../carry/useCarryInList';
import type { DayFolds } from '../hooks/useDayFolds';
import { categoryLabel } from './SortMenu';

/* The ways the list can be put together. Each fills one page, or two that stand side by side where
   there is room for them and one after the other everywhere else. While something is in the hand,
   each group that could take it is there with its heading, also an empty one. */

export type CardMode = 'active' | 'agenda' | 'completed';

/**
 * Draws one row. `place` says where an open one stands, `above` what its heading says already. The row
 * of the one in the hand stays where it was and is hidden: a finger must not lose what it has pressed.
 */
export type RenderRow = (
  reminder: ReminderItem,
  mode: CardMode,
  place?: ListedReminder,
  above?: SaidAbove | 'category',
  isInHand?: boolean
) => ReactNode;

interface LayoutProps {
  groups: ListGroups;
  now: Date;
  /** A short list breathes, a long one is closer together. */
  much?: 'few' | 'many';
  inHand: InListHand;
  renderRow: RenderRow;
}

/** What moves the lines of a list: who is in it, in which order, and with how many steps. */
const orderOf = (items: ListedReminder[]) =>
  items.map(({ reminder }) => `${reminder.id}:${reminder.subReminders.length}`).join();

/** What stands on one page from top to bottom, and `order`: when that changes, the lines move. */
interface ListPage {
  order: string;
  lines: ReactNode[];
}

/**
 * The two pages stay the same two lists, whichever way they are filled. So a reminder that stands
 * elsewhere now, also on the other page, leaves softly and arrives softly. The right one can be empty.
 */
function Pages({ left, right, much, inHand }: { left: ListPage; right?: ListPage } & Pick<LayoutProps, 'much' | 'inHand'>) {
  return (
    <>
      <SettlingList order={left.order} className="rem-now" much={much} inHand={inHand}>
        {left.lines}
      </SettlingList>
      <SettlingList order={right?.order ?? ''} className="rem-rest on-right" much={much} inHand={inHand}>
        {right?.lines}
      </SettlingList>
    </>
  );
}

/** No row at all, and what is said about that. The rows that stood here leave as softly as from any other list. */
export function nothing({ much, inHand, words }: Pick<LayoutProps, 'much' | 'inHand'> & { words: ReactNode }) {
  return <Pages left={{ order: words ? 'nothing' : '', lines: [words] }} much={much} inHand={inHand} />;
}

/** The rows of one group. Where the one in the hand would land, they make room. */
function rowsOf(
  group: PlaceGroup,
  items: ListedReminder[],
  { inHand, renderRow }: LayoutProps,
  above?: SaidAbove | 'category'
): ReactNode[] {
  const rows = items.map((item) => {
    // Marked "Today" by hand but planned for another day: it is shown too, and it says its day.
    const said = above === 'partOfToday' && item.group !== 'today' ? undefined : above;
    return renderRow(item.reminder, 'active', item, said, item.reminder.id === inHand?.id);
  });
  const place = inHand?.place;
  if (place?.group !== group || place.refuses) return rows;
  const at = items.findIndex(({ reminder }) => reminder.id === place.above) + 1;
  return [...rows.slice(0, at), <div className="rem-gap" key="gap" aria-hidden="true" />, ...rows.slice(at)];
}

/** The split screen: today with what has no day on the left page, and all the rest on the right one. */
export function byDay({
  alwaysToday,
  needsDay,
  keep,
  isUnfolded,
  onUnfold,
  onShowParts,
  ...list
}: LayoutProps & {
  /** Says "Today" also on a day without anything to do. */
  alwaysToday: boolean;
  /** Only what has a day is shown here, so nothing can be put under "Any day". */
  needsDay: boolean;
  /** These are not folded away. */
  keep: ReadonlySet<string>;
  /** All that comes later is shown, however far off it is. */
  isUnfolded: boolean;
  onUnfold: () => void;
  /** Shows today from morning to night. Left out where that would show something else. */
  onShowParts?: () => void;
}) {
  const { groups, now, much, inHand } = list;
  const { today, anyDay, later } = groups;
  const { shown, folded } = isUnfolded ? { shown: later, folded: [] } : foldLater(later, now, { roomy: true, keep });
  const thisDay = toIsoDate(now);

  const left = [
    (today.length > 0 || alwaysToday || inHand) && (
      <div className="grp" key="today" data-group="today">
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
    ),
    ...rowsOf('today', today, list, 'today'),
    today.length === 0 && alwaysToday && inHand?.place?.group !== 'today' && (
      <p className="rem-quiet" key="quiet">
        Nothing for today. Enjoy the quiet.
      </p>
    ),
    (anyDay.length > 0 || (inHand && !needsDay)) && (
      <div className="grp" key="any-day" data-group="anyDay">
        <h2>Any day</h2>
        <span>No day set, so they wait here where you see them.</span>
      </div>
    ),
    ...rowsOf('anyDay', anyDay, list, 'anyDay')
  ];
  const right = (later.length > 0 || inHand) && [
    <div className="grp" key="later" data-group="later">
      <h2>You can forget these for now</h2>
      <span>They come back on their day.</span>
    </div>,
    ...rowsOf('later', shown, list),
    foldedRow(folded, now, onUnfold)
  ];
  return (
    <Pages
      left={{ order: `${orderOf(today)};${orderOf(anyDay)}`, lines: left }}
      right={{ order: `${orderOf(shown)};${folded.length > 0}`, lines: right || [] }}
      much={much}
      inHand={inHand}
    />
  );
}

/** How many titles a folded line names. There is never room for more. */
const NAMED = 6;

/** The heading of a group that can be one line: its name, how many there are, and what they are. */
function FoldedHeading({ id, name, items, isOpen, onPress, now }: {
  id: FoldId;
  name: string;
  items: readonly ListedReminder[];
  isOpen: boolean;
  onPress: () => void;
  now: Date;
}) {
  const wordsOf = ({ reminder, minutes, day }: ListedReminder) =>
    `${reminder.title}, ${id === 'later' ? inSentence(dayName(day!, now)) : clockTime(minutes ?? 0)}`;
  return (
    <div className={`grp rem-fold${isOpen ? ' is-open' : ''}`} data-group={groupOf(id)}>
      <h2>
        <button type="button" aria-expanded={isOpen} onClick={onPress}>
          {name}
        </button>
      </h2>
      <span className="rem-fold-count">{items.length}</span>
      <span className="rem-fold-words">{!isOpen && items.slice(0, NAMED).map(wordsOf).join('\u2002·\u2002')}</span>
      <ChevronRight size={16} aria-hidden="true" />
    </div>
  );
}

const groupOf = (id: FoldId): PlaceGroup => (id === 'later' ? 'later' : `part:${id}`);

/**
 * The list: what can be done now, the parts of today that are still to come, what has no day, and what comes
 * later. All of it stands open where it fits. Where there is a lot, what can wait is one line that opens.
 */
export function byNow({
  alwaysToday,
  needsDay,
  keep,
  folds,
  isUnfolded,
  onUnfold,
  ...list
}: LayoutProps & {
  /** Says what part of the day it is also when nothing has to be done. */
  alwaysToday: boolean;
  /** Only what has a day is shown here, so nothing can be put under "Any day". */
  needsDay: boolean;
  /** These are not folded away. */
  keep: ReadonlySet<string>;
  folds: DayFolds;
  /** All that comes later is shown, however far off it is. */
  isUnfolded: boolean;
  onUnfold: () => void;
}) {
  const { groups, now, much, inHand } = list;
  const { name, here, ahead } = nowAndAhead(groups.today, now);
  const thisDay = toIsoDate(now);
  const next = ahead.find(({ items }) => items.length > 0)?.items[0];

  /** A heading with its rows, or one line for all of them. */
  const foldable = (id: FoldId, name: string, items: ListedReminder[], rows: () => ReactNode[], says?: string) => {
    const isOpen = folds.isOpen(id, items);
    const heading = folds.fits(id) || items.length === 0 ? (
      <div className="grp" key={id} data-group={groupOf(id)}>
        <h2>{name}</h2>
        {says && <span>{says}</span>}
      </div>
    ) : (
      <FoldedHeading key={id} {...{ id, name, items, isOpen, now }} onPress={() => folds.toggle(id, isOpen)} />
    );
    // Folded, it still makes room for what somebody carries to it.
    return [heading, ...(isOpen ? rows() : rowsOf(groupOf(id), [], list))];
  };

  const parts = ahead.filter(({ id, items }) => items.length > 0 || (inHand !== null && timeInPart(id, now) !== null));
  const anyDay = folds.anyDay(groups.anyDay, keep);
  const left = [
    (here.length > 0 || alwaysToday || inHand) && (
      <div className="grp" key="now" data-group="now">
        <h2>{name}</h2>
        <span className="rem-long">{dayTitle(thisDay, now)}</span>
        <span className="rem-short">{dayTitle(thisDay, now, { short: true })}</span>
      </div>
    ),
    ...rowsOf('now', here, list, 'today'),
    here.length === 0 && alwaysToday && inHand?.place?.group !== 'now' && (
      <p className="rem-quiet" key="quiet">
        {nothingNow(next)}
      </p>
    ),
    ...parts.flatMap(({ id, name, items }) =>
      foldable(id, name, items, () => rowsOf(`part:${id}`, items, list, 'partOfToday'))
    ),
    (groups.anyDay.length > 0 || (inHand && !needsDay)) && (
      <div className="grp" key="any-day" data-group="anyDay">
        <h2>Any day</h2>
      </div>
    ),
    ...rowsOf('anyDay', anyDay.shown, list, 'anyDay'),
    anyDay.more > 0 && moreRow('more-any-day', `${anyDay.more} more without a day`, () => folds.toggle('anyDay', false))
  ];

  const { shown, folded } = isUnfolded ? { shown: groups.later, folded: [] } : foldLater(groups.later, now, { keep });
  const right = groups.later.length > 0 || inHand
    ? foldable(
        'later',
        'You can forget these for now',
        groups.later,
        () => [...rowsOf('later', shown, list), foldedRow(folded, now, onUnfold)],
        'They come back on their day.'
      )
    : [];
  const orderOfFold = (id: FoldId, items: ListedReminder[]) => `${id}:${folds.isOpen(id, items) ? orderOf(items) : items.length}`;
  return (
    <Pages
      left={{
        order: [orderOf(here), ...parts.map(({ id, items }) => orderOfFold(id, items)), orderOf(anyDay.shown), anyDay.more > 0].join(';'),
        lines: left
      }}
      right={{ order: groups.later.length > 0 ? `${orderOfFold('later', shown)};${folded.length > 0}` : '', lines: right }}
      much={much}
      inHand={inHand}
    />
  );
}

/** What is said where nothing has to be done now. */
const nothingNow = (next: ListedReminder | undefined) =>
  next && next.minutes !== null
    ? `Nothing you have to do right now. The next one is at ${clockTime(next.minutes, { short: true })}.`
    : 'Nothing for today. Enjoy the quiet.';

/** Stands for some that are folded away. One press brings them. */
const moreRow = (key: string, words: string, onPress: () => void) => (
  <div className="row" key={key}>
    <div className="row-line hover-row">
      <span className="row-dash" aria-hidden="true" />
      <div className="row-words">
        <span className="row-title rem-more" {...pressable(onPress)}>
          {words}
        </span>
      </div>
    </div>
  </div>
);

function foldedRow(folded: ListedReminder[], now: Date, onUnfold: () => void) {
  const day = folded[0]?.day;
  return day ? moreRow('folded', `${folded.length} more, the next one ${onDay(day, now)}`, onUnfold) : null;
}

/** Today from morning to night. What can be done now comes first, then the parts still to come. */
export function byPartOfDay(list: LayoutProps) {
  const { groups, now, much, inHand } = list;
  const { parts, anyTime } = partsOfToday(groups.today, now);
  const others = [...groups.anyDay, ...groups.later];
  const isShown = ({ id, items }: DayPart) => items.length > 0 || (inHand !== null && timeInPart(id, now) !== null);
  const begun = parts.filter((part) => !part.ahead && isShown(part));
  const ahead = parts.filter((part) => part.ahead && isShown(part));
  const next = ahead[0]?.items[0];
  const hasAnyTime = anyTime.length + others.length > 0 || inHand !== null;

  const orderOfParts = (some: DayPart[]) => some.map(({ id, items }) => `${id}:${orderOf(items)}`).join(';');
  const linesOf = ({ id, name, items }: DayPart) => [
    <div className="grp" key={id} data-group={`part:${id}`}>
      <h2>{name}</h2>
    </div>,
    ...rowsOf(`part:${id}`, items, list, 'partOfToday')
  ];

  const left = [
    ...begun.flatMap(linesOf),
    hasAnyTime && (
      <div className="grp" key="any-time" data-group="part:anyTime">
        <h2>Do these anytime today</h2>
        <span>No time set. Begin with the one that feels easy.</span>
      </div>
    ),
    ...rowsOf('part:anyTime', [...anyTime, ...others], list, 'partOfToday'),
    begun.length === 0 && !hasAnyTime && (
      <p className="rem-quiet" key="quiet">
        {nothingNow(next)}
      </p>
    )
  ];
  return (
    <Pages
      left={{ order: `${orderOfParts(begun)};${orderOf(anyTime)};${orderOf(others)}`, lines: left }}
      right={{ order: orderOfParts(ahead), lines: ahead.flatMap(linesOf) }}
      much={much}
      inHand={inHand}
    />
  );
}

/** One group for each category that has something in it. Its heading shows only this one. */
export function byCategory({
  ownOrder,
  onShowCategory,
  ...list
}: LayoutProps & { ownOrder: OwnOrder; onShowCategory: (category: ReminderCategory | null) => void }) {
  const { groups, much, inHand } = list;
  const all = groupByCategory(inOneList(groups)).map(({ category, items }) => ({
    category,
    items: inOwnOrder(items, ownOrder[categoryKey(category)])
  }));
  const [first, second] = onTwoPages(all.filter(({ items }) => items.length > 0));
  // The empty ones come last, so that nothing moves away under the hand.
  const empty = inHand ? all.filter(({ items }) => items.length === 0) : [];
  const pageOf = (some: CategoryGroup[]): ListPage => ({
    order: some.map(({ category, items }) => `${category}:${orderOf(items)}`).join(';'),
    lines: some.flatMap(({ category, items }) => [
      <div className="grp" key={`category-${category}`} data-group={categoryKey(category)}>
        <h2>
          <button type="button" title="Show only these" onClick={() => onShowCategory(category)}>
            {category && <i className="dot" data-kind={category} aria-hidden="true" />}
            {categoryLabel(category)}
          </button>
        </h2>
      </div>,
      ...rowsOf(`category:${category ?? 'none'}`, items, list, 'category')
    ])
  });
  return <Pages left={pageOf(first)} right={pageOf([...second, ...empty])} much={much} inHand={inHand} />;
}

/** One line after the other, for a search and for most filters. */
export function inOneLine({ groups, much, inHand, renderRow, heading }: LayoutProps & { heading?: ReactNode }) {
  const items = inOneList(groups);
  const lines = [
    heading && (
      <div className="grp" key="heading">
        {heading}
      </div>
    ),
    ...items.map((place) => renderRow(place.reminder, 'active', place))
  ];
  // The same rows can stand below a heading and without one. Then they move too.
  return <Pages left={{ order: `${Boolean(heading)};${orderOf(items)}`, lines }} much={much} inHand={inHand} />;
}
