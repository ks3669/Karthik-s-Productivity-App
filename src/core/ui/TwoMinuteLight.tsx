import { useState } from 'react';
import './twoMinuteLight.css';

/**
 * The light behind the words while two minutes run. It leaves as slowly as they pass, so nobody has
 * to look at the clock. `gone` says how many seconds had passed already when it came up.
 */
export function TwoMinuteLight({ isResting, gone = 0 }: { isResting: boolean; gone?: number }) {
  const [from] = useState(gone);
  return (
    <i
      className="two-minute-light"
      aria-hidden="true"
      style={{ animationDelay: `${-from}s`, animationPlayState: isResting ? 'paused' : 'running' }}
    />
  );
}
