import { useId } from 'react';
import { usePomodoroContext } from '../PomodoroContext';
import { RoundLength } from './RoundLength';

const LENGTHS = [
  { mode: 'focus', label: 'Focus minutes' },
  { mode: 'short', label: 'Short break minutes' },
  { mode: 'long', label: 'Long break minutes' }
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
      {LENGTHS.map(({ mode, label }) => (
        <label key={mode} className="timer-option">
          {label}
          <RoundLength mode={mode} />
        </label>
      ))}
    </div>
  );
}
