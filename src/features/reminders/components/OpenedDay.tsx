import { useEffect, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';
import { SettlingList } from '../../../core/ui/SettlingList';
import type { ListedReminder } from '../../../domain/reminders/listGroups';
import type { ReminderItem } from '../../../domain/reminders/types';
import { dayTitle, howMany } from './calendarWords';
import { bringIntoSight } from './when/opened';

/** Draws one reminder with all that can be done with it, as the list does. */
export type RenderReminder = (reminder: ReminderItem, place: ListedReminder) => ReactNode;

interface OpenedDayProps {
  /** The day, or null for all that has no day. */
  date: Date | null;
  items: readonly ListedReminder[];
  now: Date;
  /** Begins a new one for this day. Left out where nothing can be planned any more. */
  onAdd?: () => void;
  onClose: () => void;
  renderReminder: RenderReminder;
}

/** What was pressed in the calendar, with full rows right below it. */
export function OpenedDay({ date, items, now, onAdd, onClose, renderReminder }: OpenedDayProps) {
  const part = useRef<HTMLElement>(null);
  // It opens below the calendar, and that can be off the screen. Another day can have more rows than
  // the one before, so this looks once more when the list has its new height.
  const day = date?.getTime();
  useEffect(() => {
    const opened = part.current!;
    bringIntoSight(opened);
    const moving = opened.firstElementChild?.getAnimations?.() ?? [];
    void Promise.allSettled(moving.map((movement) => movement.finished)).then(() => bringIntoSight(opened));
  }, [day]);

  const nothing = date ? 'Nothing scheduled on this day yet.' : 'Everything has its day.';
  return (
    <section ref={part} className="cal-picked" aria-label={`Reminders for ${date ? dayTitle(date, now) : 'any day'}`}>
      <SettlingList order={items.map(({ reminder }) => `${reminder.id}:${reminder.subReminders.length}`).join()}>
        <div className="grp" key="heading">
          {date ? (
            <h2>
              <span className="rem-long">{dayTitle(date, now)}</span>
              <span className="rem-short">{dayTitle(date, now, { short: true })}</span>
            </h2>
          ) : (
            <h2>Any day</h2>
          )}
          {items.length > 0 && (
            <span className="cal-count">
              {howMany(items.length)}
              {!date && ', no date set yet'}
            </span>
          )}
          {onAdd && (
            <button type="button" className="btn plain is-strong" onClick={onAdd}>
              <span>
                Add<span className="rem-long"> something</span>
              </span>
            </button>
          )}
          <button type="button" className="icon-btn" aria-label="Close day reminders" title="Close" onClick={onClose}>
            <X size={14} aria-hidden="true" />
          </button>
        </div>
        {items.map((place) => renderReminder(place.reminder, place))}
        {items.length === 0 && (
          <p className="rem-quiet" key="nothing">
            {nothing}
          </p>
        )}
      </SettlingList>
    </section>
  );
}
