import { useState } from 'react';
import { usePomodoroContext } from '../PomodoroContext';

const MINUTES = {
  focus: { most: 90, usual: 25 },
  short: { most: 30, usual: 5 },
  long: { most: 60, usual: 15 }
} as const;

/** The field for how many minutes one kind of round has. The timer page and Settings show the same one. */
export function RoundLength({ mode }: { mode: keyof typeof MINUTES }) {
  const { durations, updateDuration } = usePomodoroContext();
  const { most, usual } = MINUTES[mode];
  // An emptied field counts as the usual length at once. It only shows that when somebody leaves it:
  // before, it filled itself with "25" while "30" was being typed, and that made 90 of it.
  const [isEmpty, setIsEmpty] = useState(false);
  return (
    <input
      type="number"
      inputMode="numeric"
      min={1}
      max={most}
      value={isEmpty ? '' : durations[mode]}
      onChange={({ target }) => {
        setIsEmpty(target.value === '');
        updateDuration(mode, target.value, usual);
      }}
      onBlur={() => setIsEmpty(false)}
      className="field"
    />
  );
}
