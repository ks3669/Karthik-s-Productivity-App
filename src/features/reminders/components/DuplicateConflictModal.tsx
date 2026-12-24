import { useEffect, useId, useRef } from 'react';
import { Copy } from 'lucide-react';
import { Unfold } from '../../../core/ui/Unfold';
import { useCloseOutside } from '../../../core/ui/useCloseOutside';
import type { DuplicateConflictReason } from '../../../domain/reminders/dedupe';
import { inSentence, scheduleWords } from '../../../domain/reminders/inWords';
import { groupByDay, inOneList } from '../../../domain/reminders/listGroups';
import type { ReminderItem, ReminderSchedule, ReminderTag } from '../../../domain/reminders/types';
import './doubles.css';

export interface PendingDuplicateConflict {
  existing: ReminderItem;
  reason: DuplicateConflictReason;
  incoming: {
    title: string;
    rawTitle: string;
    tag: ReminderTag;
    schedule: ReminderSchedule | null;
  };
}

interface DuplicateQuestionProps {
  /** Null as long as there is nothing to ask. */
  conflict: PendingDuplicateConflict | null;
  /** What stands in the white line now. */
  line: string;
  now: Date;
  /** It opens. What lies over its place has to go. */
  onAsk: () => void;
  onKeepExisting: () => void;
  onUseIncoming: () => void;
  onKeepBoth: () => void;
  onCancel: () => void;
}

const REASONS: Record<DuplicateConflictReason, string> = {
  'conflicting-time': 'at another time',
  'conflicting-future-dates': 'on another day',
  'conflicting-repeat': 'but it repeats differently'
};

/**
 * Asked right below the white line when a new reminder has the same words as one in the list but
 * says something else. Until there is an answer nothing changes, and the words stay in the line.
 */
export function DuplicateQuestion({ conflict, line, now, onAsk, onCancel, ...answers }: DuplicateQuestionProps) {
  const isAsking = conflict !== null;
  const box = useRef<HTMLDivElement>(null);
  // It can still be read while it closes.
  const last = useRef(conflict);
  if (conflict) last.current = conflict;

  useEffect(() => {
    if (!isAsking) return;
    onAsk();
    box.current?.querySelector('button')?.focus({ preventScroll: true });
  }, [isAsking]);

  // An answer empties the line. Whoever has gone on writing in it must not lose that.
  const askedFor = useRef(line);
  useEffect(() => {
    if (!isAsking) askedFor.current = line;
    else if (line !== askedFor.current) onCancel();
  }, [isAsking, line]);

  // Another press on "Add" asks the same question again, so it stays.
  useCloseOutside(isAsking, (part) => part === box.current || part.matches('.go'), () => onCancel());

  return (
    <Unfold open={isAsking} className="doubles">
      <div
        ref={box}
        onKeyDown={(event) => {
          // The key that asked may still be held down. It must not answer as well.
          if (event.key === 'Enter' && event.repeat) event.preventDefault();
        }}
      >
        {last.current && <Question conflict={last.current} now={now} onCancel={onCancel} {...answers} />}
      </div>
    </Unfold>
  );
}

/** When it comes next, with its time and how often, as the list says it. */
function whenOf(reminder: ReminderItem, now: Date): string {
  const day = inOneList(groupByDay([reminder], now))[0]?.day ?? null;
  return inSentence(scheduleWords(reminder.schedule && { ...reminder.schedule, date: day }, now)) || 'any day';
}

type QuestionProps = Omit<DuplicateQuestionProps, 'conflict' | 'line' | 'onAsk'> & { conflict: PendingDuplicateConflict };

function Question({ conflict, now, onKeepExisting, onUseIncoming, onKeepBoth, onCancel }: QuestionProps) {
  const id = useId();
  const { existing, incoming, reason } = conflict;
  const steps = existing.subReminders.length;
  return (
    <div className="row-line" role="group" aria-labelledby={id}>
      <Copy className="doubles-sign" size={16} aria-hidden="true" />
      <div className="row-words">
        <p id={id}>
          “{existing.title}” is in your list already, {REASONS[reason]}. Which one do you want?
        </p>
        <button type="button" className="doubles-answer" onClick={onKeepExisting}>
          <span>Keep the one you have</span>{' '}
          <small>
            {whenOf(existing, now)}
            {steps > 0 && ` · ${steps} ${steps === 1 ? 'step' : 'steps'}`}
          </small>
        </button>
        <button type="button" className="doubles-answer" onClick={onUseIncoming}>
          <span>Use the new one</span>{' '}
          <small>
            {whenOf({ ...existing, schedule: incoming.schedule }, now)}
            {steps > 0 && ' · keeps the steps'}
          </small>
        </button>
        <div className="words">
          <button type="button" className="word" onClick={onKeepBoth}>
            Keep both
          </button>
          <button type="button" className="word" onClick={onCancel}>
            Cancel
          </button>
        </div>
      </div>
    </div>
  );
}
