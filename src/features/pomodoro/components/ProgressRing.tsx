const RADIUS = 112;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

interface ProgressRingProps {
  totalSeconds: number;
  remainingSeconds: number;
  formattedTime: string;
  statusText: string;
}

export function ProgressRing({
  totalSeconds,
  remainingSeconds,
  formattedTime,
  statusText
}: ProgressRingProps) {
  const progress = totalSeconds > 0 ? remainingSeconds / totalSeconds : 0;
  const offset = CIRCUMFERENCE * (1 - progress);

  return (
    <div className="relative w-[248px] h-[248px] mx-auto mb-6 flex items-center justify-center">
      <svg
        className="absolute inset-0 w-full h-full -rotate-90"
        viewBox="0 0 248 248"
        aria-hidden="true"
      >
        <circle className="ring-track" cx="124" cy="124" r={RADIUS} />
        <circle
          className="ring-progress"
          cx="124"
          cy="124"
          r={RADIUS}
          strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
          strokeDashoffset={offset}
        />
      </svg>
      <div className="relative z-10 text-center">
        <div
          id="timerDisplay"
          aria-live="polite"
          className="text-[3.5rem] font-bold tracking-tight tabular-nums leading-[1.05] text-[var(--text)]"
        >
          {formattedTime}
        </div>
        <div
          id="timerStatus"
          className="mt-1.5 text-[0.8rem] font-semibold uppercase tracking-[0.08em] text-[var(--text-muted)]"
        >
          {statusText}
        </div>
      </div>
    </div>
  );
}
