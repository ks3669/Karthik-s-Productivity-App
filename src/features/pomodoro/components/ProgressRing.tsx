const RADIUS = 120;
const LENGTH = 2 * Math.PI * RADIUS;

interface ProgressRingProps {
  totalSeconds: number;
  remainingSeconds: number;
  formattedTime: string;
  statusText: string;
}

/** The clock, inside a ring that gets shorter as the time runs out. */
export function ProgressRing({ totalSeconds, remainingSeconds, formattedTime, statusText }: ProgressRingProps) {
  const left = totalSeconds > 0 ? remainingSeconds / totalSeconds : 0;

  return (
    <div className="timer-ring">
      <svg viewBox="0 0 248 248" aria-hidden="true">
        <circle className="is-track" cx="124" cy="124" r={RADIUS} />
        <circle
          className="is-left"
          cx="124"
          cy="124"
          r={RADIUS}
          strokeDasharray={LENGTH}
          strokeDashoffset={LENGTH * (1 - left)}
        />
      </svg>
      <div>
        <div id="timerDisplay" role="timer" className="timer-clock">
          {formattedTime}
        </div>
        <div id="timerStatus" role="status" className="hint">
          {statusText}
        </div>
      </div>
    </div>
  );
}
