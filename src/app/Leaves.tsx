import { lazy, Suspense, useEffect } from 'react';
import { askForPlace, askToOpenNote, setPendingHighlightTarget } from '../core/bridge/playgroundBridge';
import type { AppView } from '../core/theme/ThemeContext';
import { ErrorBoundary } from '../core/ui/ErrorBoundary';
import {
  closeLeaf, closeLeaves, isOpenLeaf, leafIsGone, openLeaf, openLeaves, useDrawnLeaves, useLeaves, type Leaf
} from '../core/ui/leaves';
import { useSay } from '../core/ui/useSay';
import { useHomeLine } from './KeepsHomeLine';
import { LEAVES, prefetchService } from './prefetch';
import { useSharedReminders } from './SharedReminders';

const FILES = {
  today: () => lazy(() => LEAVES.today().then((m) => ({ default: m.TodayPage }))),
  start: () => lazy(() => LEAVES.start().then((m) => ({ default: m.StartPage }))),
  reminder: () => lazy(() => LEAVES.reminder().then((m) => ({ default: m.OpenedReminder }))),
  note: () => lazy(() => LEAVES.note().then((m) => ({ default: m.OpenedNote })))
};
const parts = { today: FILES.today(), start: FILES.start(), reminder: FILES.reminder(), note: FILES.note() };

/** Its file got lost on the way. So it goes back to where it came from, and the next press asks for it again. */
function Lost({ leaf }: { leaf: Leaf }) {
  const { key, kind } = leaf;
  const say = useSay();
  useEffect(() => {
    if (kind === 'day' || !isOpenLeaf(key)) return;
    // One that was lost stays lost for React, so it needs a new one.
    Object.assign(parts, { [kind]: FILES[kind]() });
    if (openLeaves().at(-1)?.key === key) closeLeaf();
    else closeLeaves();
    // This one draws its own sheet, and that never came.
    if (kind === 'start') leafIsGone(key);
    say('That did not open. Check your connection and try again.');
  }, [key, kind, say]);
  return null;
}

interface LeavesProps {
  focusMinutes: number;
  onNavigate: (view: AppView) => void;
}

/**
 * The words of everything that lies open on a page. They belong to different features, so the app puts them side by
 * side. Where they stand and how they come and go is decided in `LeafPlaces`. One day of the calendar is not here:
 * its page draws that itself, with its own rows.
 */
export function Leaves({ focusMinutes, onNavigate }: LeavesProps) {
  const drawn = useDrawnLeaves();
  const stack = useLeaves();
  const { reminders, card } = useSharedReminders();
  const typed = useHomeLine();
  const near = (view: AppView) => void prefetchService(view);
  const { today: TodayPage, start: StartPage, reminder: OpenedReminder, note: OpenedNote } = parts;

  return drawn.map((leaf) => {
    const { key, kind, id } = leaf;
    const isLeaving = !stack.some((one) => one.key === key);
    return (
      <ErrorBoundary key={key} instead={<Lost leaf={leaf} />}>
        <Suspense fallback={null}>
          {kind === 'today' && (
            <TodayPage at={key} reminders={reminders} focusMinutes={focusMinutes} prefetchService={near} onNavigate={onNavigate} typed={typed} />
          )}
          {kind === 'start' && (
            <StartPage
              leaf={leaf} isLeaving={isLeaving} card={card} reminders={reminders} focusMinutes={focusMinutes}
              prefetchService={near} onNavigate={onNavigate}
            />
          )}
          {kind === 'reminder' && (
            <OpenedReminder
              at={key}
              id={id}
              isLeaving={isLeaving}
              reminders={reminders}
              onStart={(one) => {
                card.start([one]);
                openLeaf('start');
              }}
              onOpenInList={(one) => {
                setPendingHighlightTarget('reminder', one);
                onNavigate('reminder');
              }}
              onShowInCalendar={(one, day) => {
                askForPlace(one, day);
                onNavigate('calendar');
              }}
              onOpenTimer={() => onNavigate('pomodoro')}
            />
          )}
          {kind === 'note' && (
            <OpenedNote
              at={key}
              id={id}
              title={reminders.all.find((one) => one.sourceNoteId === id)?.sourceNoteTitle}
              onOpenInNotes={(note) => {
                askToOpenNote(note);
                onNavigate('notes');
              }}
            />
          )}
        </Suspense>
      </ErrorBoundary>
    );
  });
}
