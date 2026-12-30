import { useEffect, useMemo, useRef, type ReactNode } from 'react';
import { ChevronRight, Plus, X } from 'lucide-react';
import { InLeaf } from '../../../core/ui/LeafPlaces';
import { leafKey, openLeaf } from '../../../core/ui/leaves';
import { SettlingList } from '../../../core/ui/SettlingList';
import { clockTime, inSentence, dayName, type SaidAbove } from '../../../domain/reminders/inWords';
import type { ListedReminder } from '../../../domain/reminders/listGroups';
import type { ReminderItem } from '../../../domain/reminders/types';
import { ANY_DAY, partsOfDay, type DayOnShow } from './calendarModel';
import { dayNames, dayTitle, howMany } from './calendarWords';
import { bringIntoSight } from './when/opened';

/** Draws one reminder with all that can be done with it, as the list does. `above` is what the heading says already. */
export type RenderReminder = (reminder: ReminderItem, place: ListedReminder, above?: SaidAbove) => ReactNode;

/** How it is called, and in one line what is in it: "Tomorrow" and "Thursday, 4 tasks". */
function wordsFor({ date, items, before, done }: DayOnShow, now: Date) {
  const count = items.length + before.length;
  if (!date) return { name: 'Any day', about: count > 0 ? `${howMany(count)} without a day` : 'Everything has its day', said: '' };
  const { name, about } = dayNames(date, now);
  const said = count > 0 ? howMany(count) : done.length > 0 ? `${done.length} done` : '';
  return { name, about: [about, said].filter(Boolean).join(', '), said };
}

/** The rows of a day. Where the day has several parts, they stand under small headings from morning to night. */
function Rows({ day, renderReminder }: { day: DayOnShow; renderReminder: RenderReminder }) {
  const { date, items, before, done } = day;
  const parts = date ? partsOfDay(items) : [{ name: 'Any day', items: [...items] }];
  const groups = [
    ...(before.length > 0 ? [{ name: 'From before', items: before }] : []),
    ...parts,
    ...(done.length > 0 ? [{ name: 'Done', items: done }] : [])
  ];
  const above = date ? 'thisDay' : 'anyDay';
  return (
    <SettlingList order={groups.map((group) => group.items.map(({ reminder }) => `${reminder.id}:${reminder.subReminders.length}`).join()).join(';')}>
      {groups.flatMap(({ name, items }) => [
        (groups.length > 1 || items === done) && <h3 key={name} className="cal-part">{name}</h3>,
        ...items.map((place) => renderReminder(place.reminder, place, items === before ? undefined : above))
      ])}
      {groups.length === 0 && (
        <p className="rem-quiet" key="nothing">
          {day.isOver ? 'Nothing was planned here.' : 'Nothing planned yet.'}
        </p>
      )}
    </SettlingList>
  );
}

interface DayCardProps {
  day: DayOnShow;
  now: Date;
  /** Somebody has pressed this day. Otherwise it is today, which is always there. */
  isChosen: boolean;
  /** Begins a new one for this day. Left out where nothing can be planned any more. */
  onAdd?: () => void;
  onClose: () => void;
  renderReminder: RenderReminder;
}

/** One day beside the calendar, or below it where there is less room: today, or the one that was pressed. */
export function DayCard({ day, now, isChosen, onAdd, onClose, renderReminder }: DayCardProps) {
  const part = useRef<HTMLElement>(null);
  useEffect(() => {
    const card = part.current!;
    const calendar = card.parentElement?.querySelector('.cal-in');
    // Below the calendar it can be off the screen. Beside it, it is always seen.
    if (!isChosen || !calendar || card.getBoundingClientRect().top < calendar.getBoundingClientRect().bottom) return;
    return bringIntoSight(card);
  }, [isChosen, day.key]);

  const { name, about } = wordsFor(day, now);
  return (
    <section ref={part} className="cal-card" aria-label={`Reminders for ${day.date ? dayTitle(day.date, now) : 'any day'}`}>
      <div key={day.key} className="fade-in">
        <header className="cal-card-head">
          <h2>{name}</h2>
          {isChosen && (
            <span className="cal-card-ends">
              {onAdd && (
                <button type="button" className="icon-btn" aria-label="Add something" title="Add something" onClick={onAdd}>
                  <Plus size={17} aria-hidden="true" />
                </button>
              )}
              <button type="button" className="icon-btn" aria-label="Close day reminders" title="Close" onClick={onClose}>
                <X size={16} aria-hidden="true" />
              </button>
            </span>
          )}
          <p>{about}</p>
        </header>
        <Rows day={day} renderReminder={renderReminder} />
      </div>
    </section>
  );
}

interface DayPageProps extends Pick<DayCardProps, 'day' | 'now' | 'onAdd' | 'renderReminder'> {
  /** The line to add one, while it is open here. */
  addLine: ReactNode;
}

/** One day on a phone. It grows out of its place in the calendar, and its number becomes the title. */
export function DayPage({ day, now, onAdd, addLine, renderReminder }: DayPageProps) {
  const { name, about, said } = wordsFor(day, now);
  const { date } = day;
  const weekday = date?.toLocaleDateString(undefined, { weekday: 'long' });
  const isNear = name === 'Today' || name === 'Tomorrow' || name === 'Yesterday';
  const month = date?.toLocaleDateString(undefined, { month: 'long' });
  return (
    <InLeaf
      at={leafKey('day', day.key)}
      name={name === 'Today' ? name : weekday ?? name}
      ends={onAdd && (
        <button type="button" className="icon-btn cal-add" aria-expanded={Boolean(addLine)} aria-label="Add something" title="Add something" onClick={onAdd}>
          <Plus size={22} aria-hidden="true" />
        </button>
      )}
    >
      <section className="cal-page reminders" aria-label={`Reminders for ${date ? dayTitle(date, now) : 'any day'}`}>
        <header className="cal-page-head">
          {date ? (
            <h1>
              <span className="cal-page-number" data-leaf-title>{date.getDate()}</span>{' '}
              <span>{weekday}</span>
            </h1>
          ) : (
            <h1><span data-leaf-title>{name}</span></h1>
          )}
          <p>{date ? [isNear ? name : month, said].filter(Boolean).join(', ') : about}</p>
        </header>
        {addLine}
        <Rows day={day} renderReminder={renderReminder} />
      </section>
    </InLeaf>
  );
}

interface DayLinesProps {
  day: DayOnShow;
  now: Date;
  /** One of them that somebody looks for. */
  found?: { id: string } | null;
  onOpen: (from: HTMLElement) => void;
}

/** A day below the month on a phone: one short line for each, and the whole day behind its name. */
export function DayLines({ day, now, found, onOpen }: DayLinesProps) {
  const { name } = wordsFor(day, now);
  const all = useMemo(() => [...day.before, ...day.items], [day]);
  return (
    <section className="cal-below" aria-label={name}>
      <h2>
        <button type="button" data-opens={leafKey('day', day.key)} onClick={(event) => onOpen(event.currentTarget)}>
          <span>{name}</span>{' '}
          <span className="cal-count">{all.length > 0 ? howMany(all.length) : 'Nothing planned'}</span>
        </button>
      </h2>
      <Lines items={all} now={now} litId={found?.id} />
    </section>
  );
}

/** Short lines that lead to their reminder: its dot, its words and when. */
export function Lines({ items, now, saysDay = false, litId }: {
  items: readonly ListedReminder[];
  now: Date;
  saysDay?: boolean;
  /** For a moment a shade says that this is the one. */
  litId?: string;
}) {
  return (
    <ul className="cal-lines">
      {items.map((item) => {
        const { id, title, category, tag } = item.reminder;
        return (
          <li key={id}>
            <button
              type="button"
              className={`cal-line${id === litId ? ' cal-lit' : ''}`}
              data-reminder-id={id}
              data-opens={leafKey('reminder', id)}
              onClick={(event) => openLeaf('reminder', id, event.currentTarget)}
            >
              <i className="dot" data-kind={category ?? tag} aria-hidden="true" />
              <span data-leaf-words>{title}</span>
              <span className={`cal-line-when${item.late ? ' is-late' : ''}`}>{whenOf(item, now, saysDay)}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

function whenOf({ day, minutes, late }: ListedReminder, now: Date, saysDay: boolean): string {
  const time = minutes === null ? '' : clockTime(minutes);
  const name = day ? dayName(day, now) : 'Any day';
  if (late && name !== 'Today') return `since ${inSentence(name)}`;
  return saysDay && name !== 'Today' ? name : time || 'any time';
}

/** What has no day waits behind one line on a phone. */
export function AnyDayLine({ count, onOpen }: { count: number; onOpen: (from: HTMLElement) => void }) {
  if (count === 0) return null;
  return (
    <button type="button" className="cal-any-line" data-opens={leafKey('day', ANY_DAY)} onClick={(event) => onOpen(event.currentTarget)}>
      <span>{count} for any day</span>
      <ChevronRight size={17} aria-hidden="true" />
    </button>
  );
}
