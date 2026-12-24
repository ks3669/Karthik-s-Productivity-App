import { useMemo } from 'react';
import { pressable } from '../../../core/ui/pressable';
import { SettlingList } from '../../../core/ui/SettlingList';
import { useHeldRows } from '../../../core/ui/useHeldRows';
import type { ReminderItem } from '../../../domain/reminders/types';
import { homeDays, type DayLine } from '../days';
import type { HomeReminders } from '../reminders';
import { Urgent } from './Urgent';

/** So long a ticked line stays where it is, so that the tick can be seen. */
const TICK_MS = 620;

interface DaysProps {
  reminders: Pick<HomeReminders, 'now' | 'all' | 'order' | 'canChange' | 'tick'>;
  /** The one on the start card. It is not listed again. */
  onCard: ReminderItem | null;
  /** Opens the Reminders page, at this one or from the top. */
  onOpen: (id?: string) => void;
  /** Somebody is about to press a line. */
  onNear: () => void;
}

/** Today and tomorrow: what is still open, to be ticked right here. */
export function Days({ reminders, onCard, onOpen, onNear }: DaysProps) {
  const { now, all, order, canChange } = reminders;
  const { placed, held, hold, letGo } = useHeldRows(all);
  const { today, tomorrow, said } = useMemo(
    () => homeDays(placed, now, { onCard, order }),
    [placed, now, onCard, order]
  );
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
  const listOf = (name: string, lines: DayLine[], hasCircles: boolean) => (
    <SettlingList
      order={lines.map(({ key }) => key).join()}
      className={hasCircles ? undefined : 'is-plain'}
      role="list"
      aria-label={name}
    >
      {lines.map((line) => lineOf(line, hasCircles))}
    </SettlingList>
  );

  return (
    <section className="days on-right" aria-label="Today and Tomorrow Summary">
      <div className="day is-today">
        <div className="day-head">
          <h2>Today</h2>
          {said && today.length > 0 && <p className="day-said">{said}</p>}
        </div>
        {listOf('Today', today, canChange)}
        {said && today.length === 0 && <p className="day-said fade-in">{said}</p>}
      </div>
      <div className="day is-tomorrow">
        <div className="day-head">
          <h2>Tomorrow</h2>
        </div>
        {listOf('Tomorrow', tomorrow, false)}
      </div>
    </section>
  );
}
