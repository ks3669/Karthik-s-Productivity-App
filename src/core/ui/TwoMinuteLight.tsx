import { useState } from 'react';
import './twoMinuteLight.css';

/**
 * The light behind the words while two minutes run. It leaves as slowly as they pass, so nobody has
 * to look at the clock. `gone` says how many seconds had passed already when it came up, and `whole` how many there
 * are. When somebody adds time it needs a new `key`.
 */
export function TwoMinuteLight({ isResting, gone = 0, whole = 120 }: { isResting: boolean; gone?: number; whole?: number }) {
  const [from] = useState(gone);
  return (
    <i
      className="two-minute-light"
      aria-hidden="true"
      style={{ animationDuration: `${whole}s`, animationDelay: `${-from}s`, animationPlayState: isResting ? 'paused' : 'running' }}
    />
  );
}
