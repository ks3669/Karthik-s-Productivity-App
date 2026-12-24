import { useId } from 'react';
import { usePomodoroContext } from '../PomodoroContext';

const MINUTES = [
  { mode: 'focus', label: 'Focus minutes', most: 90, usual: 25 },
  { mode: 'short', label: 'Short break minutes', most: 30, usual: 5 },
  { mode: 'long', label: 'Long break minutes', most: 60, usual: 15 }
] as const;

/** What rarely changes: the sound at the end, going on by itself, and how long each round is. */
export function TimerOptions() {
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
