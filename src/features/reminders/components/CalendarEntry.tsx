import { Again } from '../../../core/ui/Again';
import { leafKey, openLeaf } from '../../../core/ui/leaves';
import { repeats } from '../../../domain/reminders/choosing';
import type { ListedReminder } from '../../../domain/reminders/listGroups';
import { hintFor, timeInDay } from './calendarWords';

interface CalendarEntryProps {
  item: ListedReminder;
  now: Date;
  /** There is only room for the beginning of its words, so the hint says all of them. */
  isCut: boolean;
}

/** Its dot and its words. `isReal` when it stands here, and not only the room for it. */
function EntryWords({ item, isReal = false }: { item: ListedReminder; isReal?: boolean }) {
  const { id, title, category, tag, schedule } = item.reminder;
  const time = timeInDay(item);
  const isRhythm = repeats(schedule);
  return (
    <>
      <i className="dot" data-kind={category ?? tag} aria-hidden="true" />
      <span className="cal-words" data-reminder-id={isReal ? id : undefined}>
        {(time || isRhythm) && (
          <span className={`cal-when${item.late ? ' is-late' : ''}`}>
            {time && <span className="cal-time">{time}</span>}
            {isRhythm && <Again />}
          </span>
        )}{' '}
        <span className="cal-title" data-leaf-words>{title}</span>
        {item.day === null && tag && tag !== 'General' && <span className="cal-tag"> {tag}</span>}
      </span>
    </>
  );
}

/**
 * One reminder in the calendar. A press opens it on its own. It is for the mouse and the finger. With the keyboard one
 * goes from day to day, or it would take a press for every reminder of a month to get past it, and the card of the day
 * has the same reminders.
 */
export function CalendarEntry({ item, now, isCut }: CalendarEntryProps) {
  const hint = hintFor(item, now, { isCut });
  const { id } = item.reminder;
  return (
    <button
      type="button"
      className="cal-ev"
      tabIndex={-1}
      data-tooltip={hint}
      aria-description={hint}
      data-opens={leafKey('reminder', id)}
      onClick={(event) => openLeaf('reminder', id, event.currentTarget)}
    >
      <EntryWords item={item} isReal />
    </button>
  );
}

/** The room the others make for what is in the hand. It is as large as the entry will be, so nothing moves then. */
export function CalendarGap({ item }: { item: ListedReminder }) {
  return (
    <div className="cal-ev">
      <EntryWords item={item} />
    </div>
  );
}
