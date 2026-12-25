import { timeInWords } from '../tasks';

interface ProgressRingProps {
  totalSeconds: number;
  remainingSeconds: number;
  formattedTime: string;
  statusText: string;
  isRunning: boolean;
}

/** The dial: the clock, inside a ring that gets shorter as the time runs out. */
export function ProgressRing({ totalSeconds, remainingSeconds, formattedTime, statusText, isRunning }: ProgressRingProps) {
  // Somebody can choose a shorter length while the clock runs. Then more is left than a full ring.
  const left = totalSeconds > 0 ? Math.min(1, remainingSeconds / totalSeconds) : 0;

  return (
    <div className="timer-dial">
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle className="is-track" cx="50" cy="50" r="48" />
        <circle
          className="is-left"
          cx="50"
          cy="50"
          r="48"
          pathLength={100}
          strokeDasharray={100}
          strokeDashoffset={100 * (1 - left)}
        />
      </svg>
      <div>
        <div id="timerDisplay" role="timer" className="timer-clock">
          {formattedTime}
        </div>
        <div id="timerStatus" role="status" className="timer-status">
          {statusText}
          <span className="sr-only">, {timeInWords(remainingSeconds, { total: totalSeconds, isRunning })}</span>
        </div>
      </div>
    </div>
  );
}
