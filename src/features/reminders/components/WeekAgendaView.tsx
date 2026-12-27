import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Unfold } from '../../../core/ui/Unfold';
import type { OwnOrder } from '../../../domain/reminders/ownOrder';
import type { ReminderItem } from '../../../domain/reminders/types';
import { useCarryInCalendar, type CalendarCarrying } from '../carry/useCarryInCalendar';
import { useNarrow } from '../hooks/useNarrow';
import { CalendarDays, CalendarEntries } from './CalendarDays';
import { OpenedDay, type RenderReminder } from './OpenedDay';
import { SettlingCalendar } from './SettlingCalendar';
import { ANY_DAY, daysOnShow, fillDays, monthOnShow, withoutDay, type CalendarView } from './calendarModel';
import { monthTitle, weekTitle } from './calendarWords';
import './calendar.css';

interface WeekAgendaViewProps {
  reminders: readonly ReminderItem[];
  now: Date;
  /** 0 is the week of today. The page keeps it, so it is still there after a look at the list. */
  weekOffset: number;
  onChangeWeekOffset: (next: number) => void;
  /** Lights a row, so that the eye finds the one that was pressed. */
  onLight?: (id: string) => void;
  /** Begins a new reminder for a day (YYYY-MM-DD), or for no day. */
  onAddOn?: (day: string | null) => void;
  /** What happens when a reminder is carried to another day. Left out where nothing can be moved. */
  carrying?: CalendarCarrying;
  /** The order somebody gave what has no time. */
  ownOrder?: OwnOrder;
  renderReminderCard: RenderReminder;
}

/** What is open below the calendar: a day or `ANY_DAY`, and the reminder that was pressed for it. */
interface Opened {
  key: string;
  by: string | null;
}

const VIEWS: Array<[CalendarView, string]> = [['week', 'Week'], ['month', 'Month']];
/** Beside the days. A press turns the calendar, and so does something in the hand that is held there. */
const SIDES = [[-1, 'is-left', 'Previous', ChevronLeft], [1, 'is-right', 'Next', ChevronRight]] as const;
const NO_ORDER: OwnOrder = {};

/** All reminders in a week or a month. A day opens below it, with everything that can be done in the list. */
export function WeekAgendaView({
  reminders,
  now,
  weekOffset,
  onChangeWeekOffset,
  onLight,
  onAddOn,
  carrying,
  ownOrder = NO_ORDER,
  renderReminderCard
}: WeekAgendaViewProps) {
  const isNarrow = useNarrow();
  const [view, setView] = useState<CalendarView>('week');
  const [monthOffset, setMonthOffset] = useState(0);
  const [opened, setOpened] = useState<Opened | null>(null);
  const offset = view === 'week' ? weekOffset : monthOffset;

  const days = useMemo(
    () => fillDays(daysOnShow(view, offset, now), reminders, now, ownOrder),
    [view, offset, reminders, now, ownOrder]
  );
  const anyDay = useMemo(() => withoutDay(reminders, ownOrder), [reminders, ownOrder]);

  const shell = useRef<HTMLDivElement>(null);
  const turnTo = view === 'week' ? onChangeWeekOffset : setMonthOffset;
  const onTurn = (way: number) => turnTo(offset + way);
  const carry = useCarryInCalendar(shell, { reminders, ownOrder, now, carrying, onTurn });

  const open = useMemo(() => {
    if (opened?.key === ANY_DAY) return { key: ANY_DAY, date: null, items: anyDay, isOver: false };
    const day = days.find(({ iso }) => iso === opened?.key);
    return day ? { ...day, key: day.iso } : null;
  }, [opened, days, anyDay]);
  // While it closes it still has to be there, or the page would jump.
  const [drawn, setDrawn] = useState(open);
  if (open && open !== drawn) setDrawn(open);

  // Turned to another week, the day is closed for good and does not come back with its week.
  useEffect(() => {
    if (opened && !open) setOpened(null);
  }, [opened, open]);

  const close = () => {
    // The keyboard goes back to the day, and not to what happened to be in front of the open part.
    shell.current?.querySelector<HTMLElement>('.cal-any-name[aria-pressed="true"], .cal-num[aria-pressed="true"]')?.focus({ preventScroll: true });
    setOpened(null);
  };
  const press = (key: string, by: string | null = null) => {
    const isAgain = opened?.key === key && (by === null || by === opened.by);
    setOpened(isAgain ? null : { key, by });
    if (by && !isAgain) onLight?.(by);
  };

  const first = days[0]?.date;
  const last = days.at(-1)?.date;
  if (!first || !last) return null;

  return (
    <div
      ref={shell}
      className={`cal-shell${carry.inHand ? ' cal-carrying' : ''}`}
      role="group"
      aria-label={view === 'week' ? 'Current Week Calendar' : 'Month Calendar'}
    >
      <div className="cal-head">
        {view === 'week' ? (
          <h2>
            {weekTitle(first, last)}
            <span className="cal-year">, {last.getFullYear()}</span>
          </h2>
        ) : (
          <h2>{monthTitle(monthOnShow(offset, now))}</h2>
        )}
        <div className="cal-ways">
          <div className="cal-range" role="group" aria-label="Calendar range">
            {VIEWS.map(([one, word]) => (
              <button
                key={one}
                type="button"
                className="word"
                aria-pressed={view === one}
                onClick={() => {
                  setView(one);
                  setOpened(null);
                }}
              >
                {word}
              </button>
            ))}
          </div>
          <button type="button" className="btn plain" disabled={offset === 0} onClick={() => turnTo(0)}>
            Today
          </button>
          {([['Previous', -1, ChevronLeft], ['Next', 1, ChevronRight]] as const).map(([word, by, Sign]) => (
            <button
              key={word}
              type="button"
              className="icon-btn"
              aria-label={`${word} ${view}`}
              title={`${word} ${view}`}
              onClick={() => onTurn(by)}
            >
              <Sign size={16} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>

      <SettlingCalendar calendar={shell} view={view} offset={offset} days={days} anyDay={anyDay} inHand={carry.inHand}>
        <section className="cal-any" aria-label="Unscheduled reminders">
          <button
            type="button"
            className="cal-any-name"
            aria-pressed={opened?.key === ANY_DAY}
            aria-label={`Any day, ${anyDay.length} without a date`}
            onClick={() => press(ANY_DAY)}
          >
            Any day
          </button>
          <CalendarEntries
            {...carry}
            day={null}
            slot={-1}
            items={anyDay}
            most={isNarrow ? 8 : 16}
            now={now}
            onEntry={(id) => press(ANY_DAY, id)}
            onMore={() => press(ANY_DAY)}
          />
        </section>

        <div className="cal-in">
          <div key={view} className={`cal-${view}`}>
            <CalendarDays
              {...carry}
              view={view}
              days={days}
              month={monthOnShow(offset, now)}
              now={now}
              openDay={opened?.key ?? null}
              onDay={(iso) => press(iso)}
              onEntry={press}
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
              onClick={() => onTurn(way)}
            >
              <Sign size={18} />
            </button>
          ))}
        </div>
      </SettlingCalendar>

      <Unfold open={open !== null} className="cal-opened">
        {drawn && (
          <OpenedDay
            date={drawn.date}
            items={drawn.items}
            now={now}
            onAdd={onAddOn && !drawn.isOver ? () => onAddOn(drawn.date ? drawn.key : null) : undefined}
            onClose={close}
            renderReminder={renderReminderCard}
          />
        )}
      </Unfold>
    </div>
  );
}
