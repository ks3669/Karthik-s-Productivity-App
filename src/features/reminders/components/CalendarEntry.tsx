import { Again } from '../../../core/ui/Again';
import { repeats } from '../../../domain/reminders/choosing';
import type { ListedReminder } from '../../../domain/reminders/listGroups';
import { hintFor, timeInDay } from './calendarWords';

interface CalendarEntryProps {
  item: ListedReminder;
  now: Date;
  /** There is only room for the beginning of its words, so the hint says all of them. */
  isCut: boolean;
  onPress: () => void;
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
        <span className="cal-title">{title}</span>
        {item.day === null && tag && tag !== 'General' && <span className="cal-tag"> {tag}</span>}
      </span>
    </>
  );
}

/**
 * One reminder in the calendar. It is for the mouse and the finger. With the keyboard one goes from day
 * to day, or it would take a press for every reminder of a month to get past it.
 */
export function CalendarEntry({ item, now, isCut, onPress }: CalendarEntryProps) {
  // Not a `title`: that one is taken over by the hint, which would not notice when there is none any more.
  const hint = hintFor(item, now, { isCut });
  return (
    <button
      type="button"
      className="cal-ev"
      tabIndex={-1}
      data-tooltip={hint}
      aria-description={hint}
      // The second press of a double click would close again what the first one has opened.
      onClick={(event) => event.detail < 2 && onPress()}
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
