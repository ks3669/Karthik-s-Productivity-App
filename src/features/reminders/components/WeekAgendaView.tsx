import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { consumeAskedDay } from '../../../core/bridge/playgroundBridge';
import { leafKey, openLeaf, openLeaves, useDrawnLeaves } from '../../../core/ui/leaves';
import { groupByDay, inOneList } from '../../../domain/reminders/listGroups';
import type { OwnOrder } from '../../../domain/reminders/ownOrder';
import { toIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderItem } from '../../../domain/reminders/types';
import { useCarryInCalendar, type CalendarCarrying } from '../carry/useCarryInCalendar';
import type { CalendarOnShow } from '../hooks/useCalendarOnShow';
import { useNarrow } from '../../../core/ui/useNarrow';
import { useSwipe } from '../hooks/useSwipe';
import { AnyDayLine, DayCard, DayLines, DayPage, Lines, type RenderReminder } from './CalendarDay';
import { CalendarDays, CalendarEntries } from './CalendarDays';
import { SettlingCalendar } from './SettlingCalendar';
import { ANY_DAY, MOST_ANY_DAY, dayOnShow, daysOnShow, doneByDay, fillDays, monthOnShow, withoutDay } from './calendarModel';
import { howMany } from './calendarWords';
import { isStill } from '../../../core/ui/isStill';
import './calendar.css';

/** Where the line to add one is open: on the page, or on the day that lies on it (the key of its leaf). */
export type AddingAt = 'page' | string;

interface WeekAgendaViewProps {
  reminders: readonly ReminderItem[];
  /** What was done. It stays on its day, so somebody can look back. */
  finished?: readonly ReminderItem[];
  now: Date;
  /** What it shows. The page has it, because its top line changes it. */
  calendar: CalendarOnShow;
  /** Begins a new reminder for a day (YYYY-MM-DD), or for no day. */
  onAddOn?: (day: string | null, at?: AddingAt) => void;
  addingAt?: AddingAt | null;
  /** The line to add one, for a day that is open on its own. */
  addLine?: ReactNode;
  /** What happens when a reminder is carried to another day. Left out where nothing can be moved. */
  carrying?: CalendarCarrying;
  /** The order somebody gave what has no time. */
  ownOrder?: OwnOrder;
  /** What somebody looks for. Then only what was found is here, and it stands in one list as well. */
  query?: string;
  /** What is said when nothing was found, and what can be done about it. */
  nothingFound?: ReactNode;
  renderReminderCard: RenderReminder;
}

/** Beside the days. A press turns the calendar, and so does something in the hand that is held there. */
const SIDES = [[-1, 'is-left', 'Previous', ChevronLeft], [1, 'is-right', 'Next', ChevronRight]] as const;
const NO_ORDER: OwnOrder = {};
const NONE: readonly ReminderItem[] = [];

/**
 * All reminders in a week or a month, and one day in full: beside the days on a computer, on a page of its own on a
 * phone. A reminder that is pressed opens on its own.
 */
export function WeekAgendaView({
  reminders,
  finished = NONE,
  now,
  calendar,
  onAddOn,
  addingAt = null,
  addLine,
  carrying,
  ownOrder = NO_ORDER,
  query = '',
  nothingFound,
  renderReminderCard
}: WeekAgendaViewProps) {
  const isNarrow = useNarrow();
  const { view, offset, turn, chosen, choose, goTo, found: soughtFor } = calendar;
  const isMonth = view === 'month';
  const today = toIsoDate(now);

  const days = useMemo(
    () => fillDays(daysOnShow(view, offset, now), reminders, now, ownOrder),
    [view, offset, reminders, now, ownOrder]
  );
  const anyDay = useMemo(() => withoutDay(reminders, ownOrder), [reminders, ownOrder]);
  const done = useMemo(() => doneByDay(finished), [finished]);
  const shown = useMemo(
    () => dayOnShow(chosen ?? today, reminders, now, ownOrder, done),
    [chosen, today, reminders, now, ownOrder, done]
  );
  const isSearching = query.trim() !== '';
  const found = useMemo(() => (isSearching ? inOneList(groupByDay(reminders, now)) : []), [isSearching, reminders, now]);

  const shell = useRef<HTMLDivElement>(null);
  const grid = useRef<HTMLDivElement>(null);
  const carry = useCarryInCalendar(shell, { reminders, ownOrder, now, carrying, onTurn: turn, found: soughtFor });
  useSwipe(grid, isNarrow && !carry.inHand, turn);

  /** On a phone a day gets the whole page. On a computer there is room for it beside the others. */
  const press = (key: string, from: HTMLElement) => {
    if (isNarrow) openLeaf('day', key, from);
    else choose(chosen === key ? null : key);
  };

  // Another page can ask for a day, to plan it. And a day that lies open already belongs to its month.
  const arrive = useRef(() => {
    const asked = consumeAskedDay();
    const lying = openLeaves().find(({ kind, id }) => kind === 'day' && id !== ANY_DAY);
    if (lying) goTo(lying.id);
    if (!asked) return;
    goTo(asked);
    if (isNarrow) openLeaf('day', asked);
    onAddOn?.(asked, isNarrow ? leafKey('day', asked) : 'page');
  });
  useEffect(() => arrive.current(), []);
  useEffect(() => {
    if (!soughtFor) return;
    // On a phone it stands below the month, and that can be below the screen.
    const lit = shell.current?.querySelector('.cal-line.cal-lit, .cal-week .cal-lit');
    lit?.scrollIntoView?.({ block: 'nearest', behavior: isStill() ? 'auto' : 'smooth' });
  }, [soughtFor]);

  const close = () => {
    // The keyboard goes back to the day, and not to what happened to be in front of the open part.
    shell.current?.querySelector<HTMLElement>('.cal-any-name[aria-pressed="true"], .cal-num[aria-pressed="true"]')?.focus({ preventScroll: true });
    choose(null);
  };
  const adding = (key: string, isOver: boolean, at: AddingAt) =>
    onAddOn && !isOver ? () => onAddOn(key === ANY_DAY ? null : key, at) : undefined;

  const pages = useDrawnLeaves().filter(({ kind }) => kind === 'day');

  return (
    <div
      ref={shell}
      className={`cal-shell cal-view${carry.inHand ? ' cal-carrying' : ''}`}
      role="group"
      aria-label={isMonth ? 'Month Calendar' : 'Current Week Calendar'}
    >
      <SettlingCalendar calendar={shell} view={view} offset={offset} days={days} anyDay={anyDay} inHand={carry.inHand}>
        <div className="cal-main">
          {!(isNarrow && isMonth) && (
            <section className={`cal-any${anyDay.length === 0 ? ' is-empty' : ''}`} aria-label="Unscheduled reminders">
              <button
                type="button"
                className="cal-any-name"
                aria-pressed={isNarrow ? undefined : chosen === ANY_DAY}
                aria-label={`Any day, ${anyDay.length} without a date`}
                data-opens={isNarrow ? leafKey('day', ANY_DAY) : undefined}
                onClick={(event) => press(ANY_DAY, event.currentTarget)}
              >
                Any day
              </button>
              <CalendarEntries
                {...carry}
                day={null}
                slot={-1}
                items={anyDay}
                most={isNarrow ? MOST_ANY_DAY.narrow : MOST_ANY_DAY[view]}
                now={now}
                onMore={(from) => press(ANY_DAY, from)}
              />
            </section>
          )}

          <div ref={grid} className="cal-in">
            <div key={view} className={`cal-${view}`} data-weeks={days.length / 7}>
              <CalendarDays
                {...carry}
                view={view}
                days={days}
                done={done}
                month={monthOnShow(offset, now)}
                now={now}
                isNarrow={isNarrow}
                openDay={isNarrow ? null : chosen}
                onDay={press}
              />
            </div>
            {SIDES.map(([way, place, word, Sign]) => (
              // Only for the mouse. The keyboard and a screen reader have the same two at the top.
              <button
                key={place}
                type="button"
                tabIndex={-1}
                aria-hidden="true"
                title={`${word} ${view}`}
                className={`cal-edge ${place}${carry.side === way ? ' is-on' : ''}`}
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => turn(way)}
              >
                <Sign size={18} />
              </button>
            ))}
          </div>
        </div>
      </SettlingCalendar>

      {isSearching ? (
        <section className="cal-card cal-found" aria-label="Found reminders">
          <h2>{found.length > 0 ? `${howMany(found.length)} found` : 'Nothing found'}</h2>
          {found.length > 0 ? <Lines items={found} now={now} saysDay /> : nothingFound}
        </section>
      ) : isNarrow ? (
        isMonth && (
          <>
            <DayLines day={shown} now={now} found={soughtFor} onOpen={(from) => openLeaf('day', shown.key, from)} />
            <AnyDayLine count={anyDay.length} onOpen={(from) => openLeaf('day', ANY_DAY, from)} />
          </>
        )
      ) : (
        <DayCard
          day={shown}
          now={now}
          isChosen={chosen !== null}
          onAdd={adding(shown.key, shown.isOver, 'page')}
          onClose={close}
          renderReminder={renderReminderCard}
        />
      )}

      {pages.map(({ key, id }) => {
        const day = dayOnShow(id, reminders, now, ownOrder, done);
        return (
          <DayPage
            key={key}
            day={day}
            now={now}
            onAdd={adding(id, day.isOver, key)}
            addLine={addingAt === key && addLine}
            renderReminder={renderReminderCard}
          />
        );
      })}
    </div>
  );
}
