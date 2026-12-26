import { useEffectEvent, useId, useLayoutEffect, useRef } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { pressable } from '../../../core/ui/pressable';
import { Unfold } from '../../../core/ui/Unfold';
import { inSentence, whenInFull, whenInLine } from '../../../domain/reminders/inWords';
import { groupByDay, inOneList } from '../../../domain/reminders/listGroups';
import type { ReminderItem } from '../../../domain/reminders/types';

/** Steps shown when a card is open. The line below them says how many more there are. */
const MAX_STEPS = 3;

export type Later = '15m' | '1h' | 'tomorrow';
const LATER: readonly Later[] = ['15m', '1h', 'tomorrow'];

interface AlertLineProps {
  reminder: ReminderItem;
  now: Date;
  /** Its steps and the times to be reminded again are open below the line. */
  isOpen: boolean;
  /** It was just ticked and is still there for a moment, so that the tick can be seen. */
  isTicked: boolean;
  onOpen: () => void;
  onTick: () => void;
  onSeen: () => void;
  onView: () => void;
  onLater: (when: Later) => void;
  /** It goes now, and this is how high it was. */
  onGone: (height: number) => void;
}

/**
 * One reminder that is due, as one line: a circle, the words, when, and what can be done with it.
 * With little room, or a finger instead of a mouse, some of that waits behind ⋯ and opens in place.
 */
export function AlertLine({
  reminder,
  now,
  isOpen,
  isTicked,
  onOpen,
  onTick,
  onSeen,
  onView,
  onLater,
  onGone
}: AlertLineProps) {
  const card = useRef<HTMLDivElement>(null);
  const reportHeight = useEffectEvent(onGone);
  useLayoutEffect(() => {
    const line = card.current!;
    // Right before it is taken off the page, so it still has its height.
    return () => reportHeight(line.getBoundingClientRect().height);
  }, []);
  const moreId = useId();
  const { title } = reminder;
  const place = inOneList(groupByDay([reminder], now))[0];
  const above = place?.group === 'today' ? 'today' : undefined;
  const when = place && (isOpen ? inSentence(whenInFull(place, now)) : whenInLine(place, now, above));
  const steps = (reminder.subReminders ?? []).filter((step) => !step.completed);
  const opens = { 'aria-expanded': isOpen, 'aria-controls': moreId };

  const view = (
    <button type="button" className="btn plain alert-toast-view" aria-label={`View: ${title}`} onClick={onView}>
      View
    </button>
  );
  const seen = (
    <button type="button" className="btn plain is-strong alert-toast-seen" aria-label={`Got it: ${title}`} onClick={onSeen}>
      Got it
    </button>
  );

  return (
    <div
      ref={card}
      role="listitem"
      className={`row alert-toast-card${isOpen ? ' is-open' : ''}${isTicked ? ' is-ticking' : ''}`}
    >
      <div className="row-line hover-row alert-toast-line">
        <input
          type="checkbox"
          className={`tick${isTicked ? ' just-done' : ''}`}
          checked={isTicked}
          aria-label={`Mark as done: ${title}`}
          onChange={onTick}
        />
        <div className="alert-toast-words">
          <span className="row-title alert-toast-title" {...pressable(onOpen)} {...opens}>
            {title}
          </span>
          {when && <span className={`alert-toast-when${place.late ? ' is-late' : ''}`}>{when}</span>}
          {steps.length > 0 && !isOpen && (
            <span className="alert-toast-when alert-toast-count">{steps.length === 1 ? '1 step' : `${steps.length} steps`}</span>
          )}
          <div className="alert-toast-does">
            <button
              type="button"
              className="btn plain alert-toast-later"
              aria-label={`Later: ${title}`}
              onClick={onOpen}
              {...opens}
            >
              Later
            </button>
            {view}
            {seen}
            <button
              type="button"
              className="icon-btn alert-toast-dots"
              aria-label={`Later and more: ${title}`}
              onClick={onOpen}
              {...opens}
            >
              <MoreHorizontal size={18} aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
      <Unfold open={isOpen} id={moreId}>
        <div className="alert-toast-more">
          {steps.length > 0 && (
            <ul className="alert-toast-steps">
              {steps.slice(0, MAX_STEPS).map((step) => (
                <li key={step.id}>{step.title}</li>
              ))}
              {steps.length > MAX_STEPS && <li>+{steps.length - MAX_STEPS} more</li>}
            </ul>
          )}
          <div className="words alert-toast-again" role="group" aria-label="Remind me again in">
            <span aria-hidden="true">Remind me again</span>
            {LATER.map((mode) => (
              <button
                key={mode}
                type="button"
                onClick={() => onLater(mode)}
                className="word alert-snooze-chip"
                title={`Remind me again ${mode === 'tomorrow' ? 'tomorrow' : `in ${mode}`}`}
              >
                {mode === 'tomorrow' ? 'Tomorrow' : mode}
              </button>
            ))}
          </div>
          {/* Only where the line has no room for them. */}
          <div className="words alert-toast-also">
            {view}
            {seen}
          </div>
        </div>
      </Unfold>
    </div>
  );
}
