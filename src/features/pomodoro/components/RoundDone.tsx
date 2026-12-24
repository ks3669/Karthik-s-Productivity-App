import { useRef } from 'react';
import { appendFocusLogToNotes } from '../../../core/bridge/playgroundBridge';
import { Notice } from '../../../core/ui/Notice';
import { useSay } from '../../../core/ui/useSay';
import { usePomodoroContext } from '../PomodoroContext';

interface RoundDoneProps {
  onOpenNotes: () => void;
  /** The keyboard was on an answer, and the answers are gone now. */
  onKeyboardFree: () => void;
}

/**
 * After a finished focus round: whether to write it into the focus log, a note of its own. The question
 * waits, also while another page is open, until it is answered. What was done is said in the quiet line.
 */
export function RoundDone({ onOpenNotes, onKeyboardFree }: RoundDoneProps) {
  const { lastCompletedSprint: round, clearLastCompletedSprint } = usePomodoroContext();
  const say = useSay();
  // A double press must not write the round down twice.
  const isSaving = useRef(false);
  if (!round) return null;

  const answered = () => {
    if (document.activeElement?.closest('.timer-done')) onKeyboardFree();
    clearLastCompletedSprint();
  };
  const save = async () => {
    if (isSaving.current) return;
    isSaving.current = true;
    try {
      await appendFocusLogToNotes(round.taskLabel, round.minutes);
      answered();
      say('Saved in your Daily Focus Log', { also: { label: 'Open Notes', run: onOpenNotes } });
    } catch {
      say('That was not saved. The question is still here');
    }
    isSaving.current = false;
  };

  return (
    <Notice
      className="timer-done"
      onClose={answered}
      closeLabel="Dismiss focus log prompt"
      actions={
        <button type="button" className="btn" onClick={() => void save()}>
          Save to Notes
        </button>
      }
    >
      Round done. <span className="max-md:sr-only">Keep it in your focus log?</span>
    </Notice>
  );
}
