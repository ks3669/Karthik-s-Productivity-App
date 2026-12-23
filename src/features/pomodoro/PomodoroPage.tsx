import { useEffect, useId, useRef, useState } from 'react';
import { CloudRain, SlidersHorizontal, Waves } from 'lucide-react';
import { m, useIsPresent } from 'motion/react';
import { appendFocusLogToNotes } from '../../core/bridge/playgroundBridge';
import { MoreMenu } from '../../core/ui/MoreMenu';
import { Notice } from '../../core/ui/Notice';
import { PageHeader } from '../../core/ui/PageHeader';
import { useScrollAndHighlight } from '../../core/ui/useScrollAndHighlight';
import { ProgressRing } from './components/ProgressRing';
import { MODE_LABELS, usePomodoroContext, type PomodoroMode } from './PomodoroContext';
import './timer.css';

const MODES_ORDER: PomodoroMode[] = ['focus', 'short', 'long'];

const MINUTES = [
  { mode: 'focus', label: 'Focus minutes', most: 90, usual: 25 },
  { mode: 'short', label: 'Short break minutes', most: 30, usual: 5 },
  { mode: 'long', label: 'Long break minutes', most: 60, usual: 15 }
] as const;

const SOUNDS = { off: 'Off', rain: 'Rain', brown: 'Brown noise' } as const;

/** Here every key belongs to the field, the menu or the window, not to the timer. */
const KEYS_TAKEN = 'input, textarea, select, [contenteditable=true], .menu *, [role=dialog] *';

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

/** What rarely changes: the sound at the end, going on by itself, and how long each round is. */
function TimerOptions() {
  const pomo = usePomodoroContext();
  const id = useId();
  const switches = [
    { name: 'Chime at the end', on: pomo.soundEnabled, set: pomo.setSoundEnabled },
    { name: 'Start the next round by itself', on: pomo.autoStart, set: pomo.setAutoStart }
  ];
  return (
    <div className="timer-options">
      {switches.map(({ name, on, set }, index) => (
        <div key={name} className="timer-option">
          <span id={`${id}-${index}`}>{name}</span>
          <button
            type="button"
            role="switch"
            className="switch"
            aria-checked={on}
            aria-labelledby={`${id}-${index}`}
            onClick={() => set(!on)}
          />
        </div>
      ))}
      {MINUTES.map(({ mode, label, most, usual }) => (
        <label key={mode} className="timer-option">
          {label}
          <input
            type="number"
            min={1}
            max={most}
            value={pomo.durations[mode]}
            onChange={(e) => pomo.updateDuration(mode, e.target.value, usual)}
            className="field"
          />
        </label>
      ))}
    </div>
  );
}

export function PomodoroPage({ onOpenNotes }: { onOpenNotes: () => void }) {
  const isPresent = useIsPresent();
  const [sprintLogged, setSprintLogged] = useState(false);
  const pomo = usePomodoroContext();
  const { highlightedId: highlightedPomo, clearHighlight } = useScrollAndHighlight(
    'pomodoro',
    () => '[data-pomodoro-card="true"]',
    1
  );

  useEffect(() => {
    pomo.applyPendingTaskIfAny();
  }, [pomo.applyPendingTaskIfAny]);

  useEffect(() => {
    if (pomo.lastCompletedSprint) {
      setSprintLogged(false);
    }
  }, [pomo.lastCompletedSprint]);

  // While this page fades out, the next one has already named the browser tab.
  useEffect(() => {
    if (isPresent) document.title = `${pomo.formattedTime} | ${MODE_LABELS[pomo.currentMode]} · Focus Timer`;
  }, [isPresent, pomo.currentMode, pomo.formattedTime]);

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

  const cyclePos = pomo.completedFocusSessions % 4;

  return (
    <m.section
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.13, ease: 'easeOut' }}
      className="page timer"
      data-mode={pomo.currentMode}
      data-running={pomo.isRunning}
      aria-label="Focus Timer"
    >
      <PageHeader title="Focus Timer">
        <button
          type="button"
          className="icon-btn"
          aria-pressed={pomo.ambientMode !== 'off'}
          title={`Background sound: ${SOUNDS[pomo.ambientMode]}`}
          aria-label="Toggle ambient focus soundscape"
          aria-description={SOUNDS[pomo.ambientMode]}
          onClick={pomo.cycleAmbientMode}
        >
          {pomo.ambientMode === 'brown' ? <Waves size={17} aria-hidden="true" /> : <CloudRain size={17} aria-hidden="true" />}
        </button>
        <MoreMenu label="Timer settings" icon={<SlidersHorizontal size={17} aria-hidden="true" />}>
          {() => <TimerOptions />}
        </MoreMenu>
      </PageHeader>

      <div
        data-pomodoro-card="true"
        onPointerEnter={() => {
          if (highlightedPomo) clearHighlight();
        }}
        className={`timer-card${highlightedPomo ? ' just-found' : ''}`}
      >
        <div className="seg" role="tablist" aria-label="Timer mode">
          {MODES_ORDER.map((mode) => {
            const active = pomo.currentMode === mode;
            return (
              <button
                key={mode}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => {
                  if (!active) pomo.switchMode(mode);
                }}
              >
                {MODE_LABELS[mode]}
              </button>
            );
          })}
        </div>

        <ProgressRing
          totalSeconds={pomo.totalSeconds}
          remainingSeconds={pomo.remainingSeconds}
          formattedTime={pomo.formattedTime}
          statusText={pomo.statusText}
        />

        <div className="timer-buttons">
          <button id="resetBtn" type="button" onClick={pomo.resetTimer} className="btn btn-ghost btn-lg">
            Reset
          </button>
          <button id="startPauseBtn" type="button" onClick={pomo.toggleStartPause} className="btn btn-primary btn-lg">
            {pomo.primaryBtnText}
          </button>
          <button id="skipBtn" type="button" onClick={() => pomo.advanceSession(false)} className="btn btn-ghost btn-lg">
            Skip
          </button>
        </div>

        <input
          type="text"
          maxLength={80}
          value={pomo.taskLabel}
          onChange={(e) => pomo.setTaskLabel(e.target.value)}
          placeholder="What are you focusing on?"
          aria-label="Current focus task"
          className="timer-task"
        />

        <div className="timer-today">
          <span className="timer-rounds" role="img" aria-label={`${cyclePos} of 4 rounds before a long break`}>
            {[0, 1, 2, 3].map((idx) => (
              <i key={idx} className={idx < cyclePos ? 'is-done' : undefined} />
            ))}
          </span>
          {pomo.todayFocusSessions > 0
            ? `Today ${pomo.todayFocusMinutes} min · ${pomo.todayFocusSessions} ${pomo.todayFocusSessions === 1 ? 'round' : 'rounds'}`
            : 'No rounds yet today'}
        </div>

        {pomo.lastCompletedSprint && (
          <Notice
            className="w-full"
            onClose={pomo.clearLastCompletedSprint}
            closeLabel="Dismiss focus log prompt"
            actions={
              sprintLogged ? (
                <button type="button" className="btn" onClick={onOpenNotes}>
                  Open Notes
                </button>
              ) : (
                <button
                  type="button"
                  className="btn"
                  onClick={async () => {
                    if (!pomo.lastCompletedSprint) return;
                    await appendFocusLogToNotes(pomo.lastCompletedSprint.taskLabel, pomo.lastCompletedSprint.minutes);
                    setSprintLogged(true);
                  }}
                >
                  Save to Notes
                </button>
              )
            }
          >
            {sprintLogged ? 'Saved in your Daily Focus Log.' : 'Round done. Keep it in your focus log?'}
          </Notice>
        )}
      </div>

      <p className="hint timer-keys">
        <kbd className="kbd">Space</kbd> start or pause · <kbd className="kbd">R</kbd> reset
      </p>
    </m.section>
  );
}
