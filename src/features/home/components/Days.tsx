import { useMemo, useState } from 'react';
import { pressable } from '../../../core/ui/pressable';
import { SettlingList } from '../../../core/ui/SettlingList';
import { useHeldRows } from '../../../core/ui/useHeldRows';
import { dayName, dayTitle } from '../../../domain/reminders/inWords';
import { SHORT_WEEKDAYS, parseIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderItem } from '../../../domain/reminders/types';
import { homeDays, type DayAhead, type DayLine } from '../days';
import type { HomeReminders } from '../reminders';
import { Urgent } from './Urgent';

/** So long a ticked line stays where it is, so that the tick can be seen. */
const TICK_MS = 620;
/** So many dots stand below a day at most. They say "some" or "much", nobody counts them. */
const DOTS = 4;

interface DaysProps {
  reminders: Pick<HomeReminders, 'now' | 'all' | 'order' | 'tick'>;
  /** The one on the start card. It is not listed again. */
  onCard: ReminderItem | null;
  /** Opens the Reminders page, at this one or from the top. */
  onOpen: (id?: string) => void;
  /** Somebody is about to press a line. */
  onNear: () => void;
}

/** Today: what is still open, to be ticked right here. Below it the next days, and a press on one shows what is due then. */
export function Days({ reminders, onCard, onOpen, onNear }: DaysProps) {
  const { now, all, order } = reminders;
  const { placed, held, hold, letGo } = useHeldRows(all);
  const { today, ahead } = useMemo(
    () => homeDays(placed, now, { onCard, order }),
    [placed, now, onCard, order]
  );
  /** Which of the next days is looked at. After midnight it may not be one of them any more. */
  const [chosen, setChosen] = useState<string | null>(null);
  const other = ahead.find(({ day }) => day === chosen);
  // One that was just ticked stands where it was. What it says is what it is by now.
  const asItIs = (reminder: ReminderItem) =>
    (held.has(reminder.id) && all.find(({ id }) => id === reminder.id)) || reminder;

  const tick = (reminder: ReminderItem) => {
    const isStill = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? true;
    if (reminder.completed || isStill) letGo(reminder.id);
    else hold(reminder, TICK_MS);
    reminders.tick(reminder);
  };

  const lineOf = (line: DayLine, hasCircles: boolean) => {
    const reminder = line.reminder && asItIs(line.reminder);
    const isDone = Boolean(reminder?.completed);
    return (
      <div key={line.key} role="listitem" className={`row${isDone ? ' is-ticking' : ''}${reminder ? '' : ' is-more'}`}>
        <div className="row-line hover-row">
          {hasCircles && !reminder && <span className="day-dash" aria-hidden="true" />}
          {hasCircles && reminder && (
            <input
              type="checkbox"
              className={`tick${isDone ? ' just-done' : ''}`}
              checked={isDone}
              aria-label={`Toggle reminder: ${line.words}`}
              onChange={() => tick(reminder)}
            />
          )}
          <div className="row-words" onMouseEnter={onNear} onFocus={onNear} {...pressable(() => onOpen(reminder?.id))}>
            <span className="row-title">{line.words}</span>{' '}
            {(line.when || reminder?.tag === 'Urgent') && (
              <span className="row-info">
                {line.when && <span className={`row-when${line.isLate ? ' is-late' : ''}`}>{line.when}</span>}
                {reminder?.tag === 'Urgent' && <Urgent />}
              </span>
            )}
          </div>
        </div>
      </div>
    );
  };
  const list = (name: string, title: string, lines: DayLine[], hasCircles: boolean) => (
    <div key={name} className={`day fade-in${other && hasCircles ? ' is-away' : ''}`}>
      <div className="day-head">
        <h2>{title}</h2>
        {!hasCircles && (
          <button type="button" className="btn plain" onClick={() => setChosen(null)}>
            Back to today
          </button>
        )}
      </div>
      <SettlingList
        order={lines.map(({ key }) => key).join()}
        className={hasCircles ? undefined : 'is-plain'}
        role="list"
        aria-label={name}
      >
        {lines.map((line) => lineOf(line, hasCircles))}
      </SettlingList>
    </div>
  );
  const isTomorrow = (day: string) => day === ahead[0]?.day;
  const titleOf = ({ day }: DayAhead) => (isTomorrow(day) ? 'Tomorrow' : dayTitle(day, now));

  return (
    <section className="days" aria-label="Today and the next days">
      {/* Today keeps its room while another day is looked at. So the row below stays where it was pressed. */}
      <div className="day-room">
        {today.length > 0 && list('Today', onCard ? 'Also today' : 'Today', today, true)}
        {other && list(titleOf(other), titleOf(other), other.lines, false)}
      </div>
      <div className="next-days" role="group" aria-label="The next days">
        {ahead.map(({ day, kinds }) => {
          const date = parseIsoDate(day);
          return (
            <button
              key={day}
              type="button"
              className="next-day"
              aria-pressed={day === other?.day}
              aria-label={`${isTomorrow(day) ? 'Tomorrow' : `${dayName(day, now)} ${date.getDate()}`}, ${kinds.length || 'nothing'} planned`}
              onClick={() => setChosen(day === other?.day ? null : day)}
            >
              <span>{isTomorrow(day) ? 'Tomorrow' : SHORT_WEEKDAYS[date.getDay()]}</span>
              <b>{date.getDate()}</b>
              <span className="next-dots">
                {kinds.slice(0, DOTS).map((kind, at) => (
                  <i key={at} className="dot" data-kind={kind ?? undefined} />
                ))}
              </span>
            </button>
          );
        })}
      </div>
    </section>
  );
}
