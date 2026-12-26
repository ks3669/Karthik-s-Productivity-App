import { timeInWords } from '../tasks';

export interface ClockWordsProps {
  totalSeconds: number;
  remainingSeconds: number;
  formattedTime: string;
  statusText: string;
  isRunning: boolean;
}

/** The time and the word below it. Both views show them, so both are read out in the same way. */
export function ClockWords({ totalSeconds, remainingSeconds, formattedTime, statusText, isRunning }: ClockWordsProps) {
  return (
    <div className="timer-words">
      <div id="timerDisplay" role="timer" className="timer-clock">
        {formattedTime}
      </div>
      <div id="timerStatus" role="status" className="timer-status">
        {statusText}
        <span className="sr-only">, {timeInWords(remainingSeconds, { total: totalSeconds, isRunning })}</span>
      </div>
    </div>
  );
}
