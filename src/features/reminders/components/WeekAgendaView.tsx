import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Unfold } from '../../../core/ui/Unfold';
import type { ReminderItem } from '../../../domain/reminders/types';
import { useNarrow } from '../hooks/useNarrow';
import { useNow } from '../hooks/useNow';
import { CalendarDays, CalendarEntries } from './CalendarDays';
import { OpenedDay, type RenderReminder } from './OpenedDay';
import { ANY_DAY, daysOnShow, fillDays, monthOnShow, withoutDay, type CalendarView } from './calendarModel';
import { monthTitle, weekTitle } from './calendarWords';
import { isStill } from './when/opened';
import './calendar.css';

interface WeekAgendaViewProps {
  reminders: readonly ReminderItem[];
  /** The clock of the page. Without it the calendar has one of its own. */
  now?: Date;
  /** 0 is the week of today. The page keeps it, so it is still there after a look at the list. */
  weekOffset: number;
  onChangeWeekOffset: (next: number) => void;
  /** Lights a row, so that the eye finds the one that was pressed. */
  onLight?: (id: string) => void;
  /** Begins a new reminder for a day (YYYY-MM-DD), or for no day. */
  onAddOn?: (day: string | null) => void;
  renderReminderCard: RenderReminder;
  /** Not used any more: what has no day opens right here, as every day does. */
  onSelectReminder?: (id: string) => void;
}

/** What is open below the calendar: a day or `ANY_DAY`, and the reminder that was pressed for it. */
interface Opened {
  key: string;
  by: string | null;
}

const VIEWS: Array<[CalendarView, string]> = [['week', 'Week'], ['month', 'Month']];

/** All reminders in a week or a month. A day opens below it, with everything that can be done in the list. */
export function WeekAgendaView({
  reminders,
  now: clock,
  weekOffset,
  onChangeWeekOffset,
  onLight,
  onAddOn,
  renderReminderCard
}: WeekAgendaViewProps) {
  const ownClock = useNow();
  const now = clock ?? ownClock;
  const isNarrow = useNarrow();
  const [view, setView] = useState<CalendarView>('week');
  const [monthOffset, setMonthOffset] = useState(0);
  const [opened, setOpened] = useState<Opened | null>(null);
  const offset = view === 'week' ? weekOffset : monthOffset;

  const days = useMemo(
    () => fillDays(daysOnShow(view, offset, now), reminders, now),
    [view, offset, reminders, now]
  );
  const anyDay = useMemo(() => withoutDay(reminders), [reminders]);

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

  const shell = useRef<HTMLDivElement>(null);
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

  const turnTo = view === 'week' ? onChangeWeekOffset : setMonthOffset;
  const frame = useSoftTurn(view, offset);
  const [first, last] = [days[0].date, days[days.length - 1].date];

  return (
    <div
      ref={shell}
      className="cal-shell"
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
              onClick={() => turnTo(offset + by)}
            >
              <Sign size={16} aria-hidden="true" />
            </button>
          ))}
        </div>
      </div>

      {anyDay.length > 0 && (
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
            items={anyDay}
            most={isNarrow ? 8 : 16}
            now={now}
            onEntry={(id) => press(ANY_DAY, id)}
            onMore={() => press(ANY_DAY)}
          />
        </section>
      )}

      <div ref={frame} className="cal-in">
        <div key={view} className={`cal-${view}`}>
          <CalendarDays
            view={view}
            days={days}
            month={monthOnShow(offset, now)}
            now={now}
            openDay={opened?.key ?? null}
            onDay={(iso) => press(iso)}
            onEntry={press}
          />
        </div>
      </div>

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

/** Other days come softly from the side they are on, and what is below glides to its new place. */
function useSoftTurn(view: CalendarView, offset: number) {
  const frame = useRef<HTMLDivElement>(null);
  const before = useRef({ view, offset, height: 0 });
  useLayoutEffect(() => {
    const box = frame.current!;
    const was = before.current;
    const moving = box.getAnimations?.() ?? [];
    const isSameView = was.view === view;
    const isTurned = !isSameView || was.offset !== offset;
    if (!isTurned && moving.length > 0) return;
    // Turned again on the way, it goes on from where it is.
    const from = moving.length > 0 ? box.offsetHeight : was.height;
    for (const movement of moving) movement.cancel();
    const height = box.offsetHeight;
    before.current = { view, offset, height };
    if (!isTurned || !box.animate || isStill()) return;
    const soft = { duration: 260, easing: 'cubic-bezier(0.3, 0.6, 0.25, 1)' };
    const x = isSameView ? Math.sign(offset - was.offset) * 14 : 0;
    box.firstElementChild!.animate({ opacity: [0, 1], transform: [`translateX(${x}px)`, 'none'] }, soft);
    box.animate({ height: [`${from}px`, `${height}px`], overflow: ['clip', 'clip'] }, soft);
  });
  return frame;
}
