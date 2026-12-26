import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { DejaVuMatch } from '../../core/search/similarity';
import { Ai } from '../../core/ui/Ai';
import { Notice } from '../../core/ui/Notice';
import { Unfold } from '../../core/ui/Unfold';
import { hasActiveSchedule } from '../../domain/reminders/schedule';
import {
  REMINDER_CATEGORY_LABELS,
  type ReminderCategory,
  type ReminderItem,
  type ReminderSchedule
} from '../../domain/reminders/types';
import { useDejaVuMatches } from './memory/useDejaVuMatches';
import { useSmartSchedule, type SmartScheduleState } from './useSmartSchedule';

/**
 * From here on a similar one goes before the category. In searchAccuracy.json four of five such
 * reminders are right. Below it more than half are wrong, so those wait behind the category.
 */
const CLOSE_MATCH = 0.72;
/** The category is known a moment before the similar ones. It waits for them, but never longer. */
const WAIT_MS = 800;
/** The next one stands where the last one stood, so a double click must not answer both. */
const SETTLE_MS = 350;
/** Enough to know which one is meant. All of it shows near the mouse. */
const LONGEST = 80;

interface Suggestion {
  key: string;
  words: ReactNode;
  answers?: ReactNode;
  onClose?: () => void;
  /** A category would be more helpful than this one. */
  isLesser?: boolean;
}

interface SuggestionLineProps {
  title: string;
  reminders: ReminderItem[];
  schedule: ReminderSchedule | null;
  category: ReminderCategory | null;
  linkedNoteId?: string | null;
  getCategoryHint?: (category: ReminderCategory) => string | null;
  onTakeCategory: (category: ReminderCategory) => void;
  onDismissCategory?: (category: ReminderCategory) => void;
  /** Which category can be seen right now. One that was passed over teaches the model something. */
  onShowCategory?: (category: ReminderCategory | null) => void;
  onOpenNote?: (noteId: string) => void;
  onLinkNote?: (note: { noteId: string; noteTitle: string }) => void;
  onAddAsStep?: (parentId: string, parentTitle: string) => void;
}

const answer = (label: ReactNode, onClick: () => void, isMain = true) => (
  <button type="button" className={`btn plain${isMain ? ' is-strong' : ''}`} onClick={onClick}>
    {label}
  </button>
);

function modelSuggestion(
  smart: SmartScheduleState,
  category: ReminderCategory | null,
  once: (run: () => void) => () => void
): Suggestion {
  const canTurnOn = smart.status === 'needs-opt-in' || (smart.status === 'ready' && smart.canEnable && !category);
  const turningOn: Suggestion = { key: 'smart categories', words: null };
  if (canTurnOn) {
    turningOn.words = (
      <>
        <Ai>Smart categories</Ai> run privately on your device
      </>
    );
    turningOn.answers = answer(
      <span>
        Enable<span className="sr-only"> smart categories</span> (26 MB)
      </span>,
      once(smart.enableModel)
    );
  } else if (smart.status === 'downloading') {
    turningOn.words =
      smart.downloadProgress >= 99 ? 'Almost ready…' : `Downloading smart categories… ${smart.downloadProgress}%`;
  } else if (smart.status === 'model-error') {
    turningOn.words = 'Smart categories couldn’t load.';
    turningOn.answers = answer('Retry', once(smart.enableModel));
  }
  return turningOn;
}

function rankSuggestions(
  matches: readonly DejaVuMatch[],
  linkedNoteId: string | null | undefined,
  similar: (match: DejaVuMatch) => Suggestion,
  category: Suggestion | null,
  turningOn: Suggestion,
  closed: readonly string[]
): Suggestion[] {
  const alike = matches.filter((match) => match.kind !== 'note' || match.itemId !== linkedNoteId);
  const isClose = (match: DejaVuMatch) => match.score >= CLOSE_MATCH && !match.meta?.completed;
  return [
    ...alike.filter(isClose).map(similar),
    ...(category ? [category] : []),
    ...alike.filter((match) => !isClose(match)).map((match) => ({ ...similar(match), isLesser: true })),
    ...(turningOn.words ? [turningOn] : [])
  ].filter(({ key }) => !closed.includes(key));
}

function useVisibleSuggestion(
  words: string, suggestions: Suggestion[], isBetterOnItsWay: boolean, answeredFor: string
) {
  const [isOpen, setOpen] = useState(false);
  const [held, setHeld] = useState({ words: '', key: '' });
  const [hasWaited, setHasWaited] = useState(false);
  useEffect(() => {
    setHasWaited(false);
    const timerId = window.setTimeout(() => setHasWaited(true), WAIT_MS);
    return () => window.clearTimeout(timerId);
  }, [words]);

  // What somebody is reading is not taken away for something better.
  const isLooking = isBetterOnItsWay && !hasWaited;
  const reading = held.words === words ? suggestions.find(({ key }) => key === held.key) : undefined;
  const shown = reading ?? (isLooking ? undefined : suggestions[0]);
  if (shown && shown !== reading) setHeld({ words, key: shown.key });

  // The place opens once and stays while somebody writes, or the page would go up and down with every
  // pause. It closes after the last answer, and when the line is empty.
  if (shown && !isOpen) setOpen(true);
  if (!shown && isOpen && (!words || answeredFor === words)) setOpen(false);

  // Nothing is known about new words for a moment. Until then the place stays as high as it was.
  const place = useRef<HTMLDivElement>(null);
  const lastHeight = useRef(0);
  const isEmpty = !shown;
  useLayoutEffect(() => {
    if (!place.current) return;
    place.current.style.minHeight = isEmpty ? `${lastHeight.current}px` : '';
    if (!isEmpty) lastHeight.current = place.current.offsetHeight;
  }, [isEmpty, held]);

  return { shown, isOpen, place };
}

/**
 * One quiet line under the line to add, with what the models on this device make of the words: a
 * similar task or note, or a category. Only one thing at a time, the most helpful first, and the
 * next one after that one was answered or closed. The day is not said here, the line itself says it.
 */
export function SuggestionLine({
  title,
  reminders,
  schedule,
  category,
  linkedNoteId,
  getCategoryHint,
  onTakeCategory,
  onDismissCategory,
  onShowCategory,
  onOpenNote,
  onLinkNote,
  onAddAsStep
}: SuggestionLineProps) {
  const words = title.trim();
  const smart = useSmartSchedule(title, !hasActiveSchedule(schedule) || !category);
  const related = useDejaVuMatches(title, reminders);
  const [closed, setClosed] = useState<string[]>([]);
  const [answeredFor, setAnsweredFor] = useState('');
  const answeredAt = useRef(0);

  /** Does nothing for the second half of a double click. */
  const once = (run: () => void) => () => {
    if (Date.now() - answeredAt.current < SETTLE_MS) return;
    answeredAt.current = Date.now();
    run();
  };
  /** An answer after which this one is done. */
  const done = (run: () => void) => once(() => {
    setAnsweredFor(words);
    run();
  });
  const similar = (match: DejaVuMatch): Suggestion => {
    const { itemId, title: name } = match;
    const isNote = match.kind === 'note';
    const isDone = !isNote && Boolean(match.meta?.completed);
    const isOftenMoved = !isNote && (match.meta?.postponeCount ?? 0) >= 2;
    return {
      key: `${match.kind}:${itemId}`,
      words: (
        <>
          <Ai>{isNote ? 'Related note:' : isDone ? 'Done before:' : 'Similar task:'}</Ai>{' '}
          <span title={name}>{name.length > LONGEST ? `${name.slice(0, LONGEST).trimEnd()}…` : name}</span>
          {isOftenMoved && <span className="count"> · moved a few times</span>}
        </>
      ),
      answers: isNote ? (
        <>
          {onLinkNote && answer('Link', done(() => onLinkNote({ noteId: itemId, noteTitle: name })))}
          {onOpenNote && answer('Open', once(() => onOpenNote(itemId)), !onLinkNote)}
        </>
      ) : (
        !isDone && onAddAsStep && answer('Add as a step', done(() => onAddAsStep(itemId, name)))
      )
    };
  };

  const guess = smart.status === 'ready' ? smart.suggestion?.category : null;
  const offered = guess && guess !== category ? guess : null;
  const fitting = (guessed: ReminderCategory): Suggestion => {
    const hint = smart.suggestion?.reason ?? getCategoryHint?.(guessed);
    return {
      key: guessed,
      words: (
        <>
          <Ai>{REMINDER_CATEGORY_LABELS[guessed]}</Ai>
          {smart.suggestion?.personalized ? ', as you chose before' : ' might fit'}
          {hint && <span className="count" title={hint}> · {hint}</span>}
        </>
      ),
      answers: answer('Apply', done(() => onTakeCategory(guessed))),
      onClose: () => onDismissCategory?.(guessed)
    };
  };

  const turningOn = modelSuggestion(smart, category, once);
  const suggestions = words
    ? rankSuggestions(related.matches, linkedNoteId, similar, offered ? fitting(offered) : null, turningOn, closed)
    : [];

  // Both models are asked at once. Whichever answers first must not take the place of something better.
  const isBetterOnItsWay = offered ? !related.answered : smart.isGuessing && Boolean(suggestions[0]?.isLesser);
  const { shown, isOpen, place } = useVisibleSuggestion(words, suggestions, isBetterOnItsWay, answeredFor);
  // What was closed stays closed until this reminder is added.
  if (!words && closed.length) setClosed([]);

  const visibleCategory = shown && shown.key === offered ? offered : null;
  useEffect(() => {
    onShowCategory?.(visibleCategory);
  }, [visibleCategory, onShowCategory]);

  return (
    <div className="suggestion" role="status" aria-label="Suggestion">
      <Unfold open={isOpen}>
        <div ref={place}>
          {shown && (
            <Notice
              // Not with the typed words: it would be put up anew, and read out, with every letter.
              key={shown.key}
              bare
              role="note"
              className="fade-in ai-near"
              closeLabel="Dismiss suggestion"
              actions={shown.answers}
              onClose={done(() => {
                setClosed([...closed, shown.key]);
                shown.onClose?.();
              })}
            >
              {shown.words}
            </Notice>
          )}
        </div>
      </Unfold>
    </div>
  );
}
