import { lazy, Suspense } from 'react';
import { setPendingHighlightTarget } from '../core/bridge/playgroundBridge';
import type { AppView } from '../core/theme/ThemeContext';
import { openLeaf, useDrawnLeaves, useLeaves } from '../core/ui/leaves';
import { useHomeLine } from './KeepsHomeLine';
import { LEAVES, prefetchService } from './prefetch';
import { useSharedReminders } from './SharedReminders';

const TodayPage = lazy(() => LEAVES.today().then((m) => ({ default: m.TodayPage })));
const StartPage = lazy(() => LEAVES.start().then((m) => ({ default: m.StartPage })));
const OpenedReminder = lazy(() => LEAVES.reminder().then((m) => ({ default: m.OpenedReminder })));
const OpenedNote = lazy(() => LEAVES.note().then((m) => ({ default: m.OpenedNote })));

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

  return drawn.map((leaf) => {
    const { key, kind, id } = leaf;
    const isLeaving = !stack.some((one) => one.key === key);
    return (
      <Suspense key={key} fallback={null}>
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
            onOpenTimer={() => onNavigate('pomodoro')}
          />
        )}
        {kind === 'note' && (
          <OpenedNote
            at={key}
            id={id}
            title={reminders.all.find((one) => one.sourceNoteId === id)?.sourceNoteTitle}
            onOpenInNotes={(note) => {
              setPendingHighlightTarget('notes', note);
              onNavigate('notes');
            }}
          />
        )}
      </Suspense>
    );
  });
}
