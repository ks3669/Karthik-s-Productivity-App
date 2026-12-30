import { useMemo, useState } from 'react';
import { FileText } from 'lucide-react';
import { leafKey, openLeaf } from '../../../core/ui/leaves';
import { pressable } from '../../../core/ui/pressable';
import { SettlingList } from '../../../core/ui/SettlingList';
import { useHeldRows } from '../../../core/ui/useHeldRows';
import { dayName, dayTitle } from '../../../domain/reminders/inWords';
import { SHORT_WEEKDAYS, parseIsoDate } from '../../../domain/reminders/schedule';
import type { ReminderItem } from '../../../domain/reminders/types';
import { homeDays, inParts, type DayAhead, type DayLine } from '../days';
import type { HomeReminders } from '../reminders';
import { Urgent } from './Urgent';

/** So long a ticked line stays where it is, so that the tick can be seen. */
const TICK_MS = 620;
/** So many dots stand below a day at most. They say "some" or "much", nobody counts them. */
const DOTS = 4;

interface DaysProps {
  reminders: Pick<HomeReminders, 'now' | 'all' | 'order' | 'tick'>;
  /** To the Reminders page, for the lines that only count what else there is. */
  onOpenAll: () => void;
  /** Somebody is about to press a line. */
  onNear: () => void;
}

/** Today: what is still open, to be ticked right here. Below it the next days, and a press on one shows what is due then. */
export function Days({ reminders, onOpenAll, onNear }: DaysProps) {
  const { now, all, order } = reminders;
  const { placed, held, hold, letGo } = useHeldRows(all);
  const { today, ahead } = useMemo(() => homeDays(placed, now, order), [placed, now, order]);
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

  const lineOf = (line: DayLine, hasCircles: boolean) => (
    <Line
      key={line.key}
      line={line}
      reminder={line.reminder && asItIs(line.reminder)}
      hasCircles={hasCircles}
      onTick={tick}
      onOpenAll={onOpenAll}
      onNear={onNear}
    />
  );
  const orderOf = (lines: DayLine[]) => lines.map(({ key }) => key).join();
  const isTomorrow = (day: string) => day === ahead[0]?.day;
  const titleOf = ({ day }: DayAhead) => (isTomorrow(day) ? 'Tomorrow' : dayTitle(day, now));

  return (
    <section className="days" aria-label="Today and the next days">
      {/* Today keeps its room while another day is looked at. So the row below stays where it was pressed. */}
      <div className="day-room">
        {today.length > 0 && (
          <div className={`day${other ? ' is-away' : ''}`}>
            <SettlingList order={orderOf(today)} role="group" aria-label="Today">
              {inParts(today).flatMap(({ name, lines }) => [
                <h2 key={name} className="day-part">{name}</h2>,
                ...lines.map((line) => lineOf(line, true))
              ])}
            </SettlingList>
          </div>
        )}
        {other && (
          <div className="day fade-in">
            <div className="day-head">
              <h2>{titleOf(other)}</h2>
              <button type="button" className="btn plain" onClick={() => setChosen(null)}>
                Back to today
              </button>
            </div>
            <SettlingList order={orderOf(other.lines)} className="is-plain" role="group" aria-label={titleOf(other)}>
              {other.lines.map((line) => lineOf(line, false))}
            </SettlingList>
          </div>
        )}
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

interface LineProps extends Pick<DaysProps, 'onOpenAll' | 'onNear'> {
  line: DayLine;
  /** As it is by now. Without one the line only counts how many more there are. */
  reminder?: ReminderItem;
  hasCircles: boolean;
  onTick: (reminder: ReminderItem) => void;
}

function Line({ line, reminder, hasCircles, onTick, onOpenAll, onNear }: LineProps) {
  const isDone = Boolean(reminder?.completed);
  const open = () => (reminder ? openLeaf('reminder', reminder.id) : onOpenAll());
  return (
    <div
      data-opens={reminder && leafKey('reminder', reminder.id)}
      className={`row${isDone ? ' is-ticking' : ''}${reminder ? '' : ' is-more'}`}
    >
      <div className="row-line hover-row">
        {hasCircles && !reminder && <span className="day-dash" aria-hidden="true" />}
        {hasCircles && reminder && (
          <input
            type="checkbox"
            className={`tick${isDone ? ' just-done' : ''}`}
            checked={isDone}
            aria-label={`Toggle reminder: ${line.words}`}
            onChange={() => onTick(reminder)}
          />
        )}
        <div className="row-words" onMouseEnter={onNear} onFocus={onNear} onClick={open}>
          <span className="row-title" {...pressable((event) => { event.stopPropagation(); open(); })}>{line.words}</span>{' '}
          <LineInfo line={line} reminder={reminder} />
        </div>
      </div>
    </div>
  );
}

/** Below the words: its category as a dot, when, and the note it came from. */
function LineInfo({ line: { when, isLate }, reminder }: Pick<LineProps, 'line' | 'reminder'>) {
  const isUrgent = reminder?.tag === 'Urgent';
  const note = reminder?.sourceNoteId;
  if (!when && !isUrgent && !note) return null;
  return (
    <span className="row-info">
      {reminder?.category && <i className="dot" data-kind={reminder.category} aria-hidden="true" />}
      {when && <span className={`row-when${isLate ? ' is-late' : ''}`}>{when}</span>}
      {isUrgent && <Urgent />}
      {note && (
        <button
          type="button"
          className="tag day-note"
          data-opens={leafKey('note', note)}
          // The row around it leads to the reminder.
          onClick={(event) => {
            event.stopPropagation();
            openLeaf('note', note);
          }}
        >
          <FileText size={12} aria-hidden="true" />
          <span className="truncate" data-leaf-words>{reminder.sourceNoteTitle || 'Linked note'}</span>
        </button>
      )}
    </span>
  );
}
