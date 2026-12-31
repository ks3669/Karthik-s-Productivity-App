import { useEffect, useRef } from 'react';
import { AddTime } from '../../core/ui/AddTime';
import { KindLine } from '../../core/ui/KindLine';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import { ClockWords } from './components/ClockWords';
import { ModeSwitch } from './components/ModeSwitch';
import { ProgressRing } from './components/ProgressRing';
import { SailingScene } from './components/SailingScene';
import { RoundDone } from './components/RoundDone';
import { TaskLine } from './components/TaskLine';
import { TimerHeader } from './components/TimerHeader';
import { useQuiet } from './components/useQuiet';
import { MODE_LABELS, usePomodoroContext } from './PomodoroContext';
import { roundsInWords } from './tasks';
import './timer.css';

/** Here every key belongs to the field, the menu or the window, not to the timer. */
const KEYS_TAKEN = 'input, textarea, select, [contenteditable=true], .menu *, [role=dialog] *';

/** After so many rounds comes a long break. */
const ROUNDS = 4;

/**
 * Whether Space presses a button, because the keyboard went to it. A button that was only clicked
 * keeps the focus too, but there Space is for the timer. The browser tells the two apart only at
 * the moment the focus arrives: with the next key it calls every focus a keyboard focus.
 */
function useKeyboardOnButton() {
  const onButton = useRef(false);
  useEffect(() => {
    const look = () => {
      // Pressing the name of the page that is already open does nothing.
      onButton.current = Boolean(document.activeElement?.matches('button:focus-visible:not([aria-current=page])'));
    };
    look();
    document.addEventListener('focusin', look);
    document.addEventListener('focusout', look);
    return () => {
      document.removeEventListener('focusin', look);
      document.removeEventListener('focusout', look);
    };
  }, []);
  return onButton;
}

/** One clock and one button to press. What rarely changes waits in the bar, and nothing asks to be set first. */
export function PomodoroPage({ onOpenNotes, onBackHome }: { onOpenNotes: () => void; onBackHome: () => void }) {
  const pomo = usePomodoroContext();
  const isScene = pomo.view === 'scene';
  const quiet = useQuiet(isScene && pomo.isRunning);
  const start = useRef<HTMLButtonElement>(null);
  const { highlightedId: isFound, clearHighlight } = useScrollAndHighlight(
    'pomodoro',
    () => '[data-pomodoro-card="true"]',
    1
  );

  useEffect(() => {
    pomo.applyPendingTaskIfAny();
  }, [pomo.applyPendingTaskIfAny]);

  useEffect(() => {
    document.title = `${pomo.formattedTime} | ${MODE_LABELS[pomo.currentMode]} · Focus Timer`;
  }, [pomo.currentMode, pomo.formattedTime]);

  const onButton = useKeyboardOnButton();
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // Cmd+R or Ctrl+R loads the page again. That is not a reset.
      if (e.metaKey || e.ctrlKey || e.altKey || document.activeElement?.matches(KEYS_TAKEN)) return;
      if (e.code === 'Space' && !onButton.current) {
        e.preventDefault();
        if (!e.repeat) pomo.toggleStartPause();
      } else if (e.key === 'r' || e.key === 'R') {
        pomo.resetTimer();
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [pomo]);

  const clock = {
    totalSeconds: pomo.totalSeconds,
    remainingSeconds: pomo.remainingSeconds,
    formattedTime: pomo.formattedTime,
    statusText: pomo.statusText,
    isRunning: pomo.isRunning
  };
  const done = pomo.completedFocusSessions % ROUNDS;
  const doneInWords = `${done} of ${ROUNDS} rounds before a long break`;
  // Not in a break: there nothing has to get done. Its place stays, so the buttons do not move.
  const kind = <div className="timer-kind">{pomo.currentMode === 'focus' && <KindLine />}</div>;

  return (
    <section
      className="page timer spread"
      data-mode={pomo.currentMode}
      data-running={pomo.isRunning}
      data-view={pomo.view}
      data-quiet={quiet}
      aria-label="Focus Timer"
    >
      {isScene && <SailingScene mode={pomo.currentMode} {...clock} />}
      <TimerHeader onBackHome={onBackHome} />
      {/* Its words have other sizes in each view, so each has a line of its own. */}
      <TaskLine key={pomo.view} task={pomo.taskLabel} onTask={pomo.setTaskLabel} />

      <div className="timer-room">
        <ModeSwitch className="timer-modes" />

        <div
          data-pomodoro-card="true"
          onPointerEnter={() => {
            if (isFound) clearHighlight();
          }}
          className={`timer-place${isFound ? ' just-found' : ''}`}
        >
          {isScene ? <ClockWords {...clock} /> : <ProgressRing {...clock} />}
          {isScene && kind}
        </div>

        <div className="timer-side">
          {!isScene && kind}
          <div className="timer-buttons">
            <button id="resetBtn" type="button" onClick={pomo.resetTimer} className="btn btn-ghost">
              Reset
            </button>
            <button id="startPauseBtn" ref={start} type="button" onClick={pomo.toggleStartPause} className="btn btn-primary">
              {pomo.primaryBtnText}
            </button>
            <button id="skipBtn" type="button" onClick={() => pomo.advanceSession(false)} className="btn btn-ghost">
              Skip
            </button>
          </div>
          {pomo.currentMode === 'focus' && <AddTime onAdd={pomo.addMinutes} />}

          <p className="timer-today">
            <span className="timer-rounds" role="img" aria-label={doneInWords} title={doneInWords}>
              {Array.from({ length: ROUNDS }, (_, index) => (
                <i key={index} className={index < done ? 'is-done' : undefined} />
              ))}
            </span>
            {roundsInWords({
              today: pomo.todayFocusSessions,
              minutes: pomo.todayFocusMinutes,
              all: pomo.completedFocusSessions
            })}
          </p>

          <RoundDone onOpenNotes={onOpenNotes} onKeyboardFree={() => start.current?.focus({ preventScroll: true })} />
        </div>
      </div>

      <p className="timer-keys">
        Press <kbd className="kbd">Space</kbd> to start or pause, <kbd className="kbd">R</kbd> to reset
      </p>
    </section>
  );
}
