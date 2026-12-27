import { Sky } from '../../../core/ui/Sky';
import type { PomodoroMode } from '../PomodoroContext';

interface SailingSceneProps {
  mode: PomodoroMode;
  totalSeconds: number;
  remainingSeconds: number;
  isRunning: boolean;
}

/**
 * The picture of Home, as big as the window. In a focus round the boat sails from the quiet island to the
 * colourful one, and in a break it rests there. It moves only while the clock runs.
 */
export function SailingScene({ mode, totalSeconds, remainingSeconds, isRunning }: SailingSceneProps) {
  // Somebody can choose a shorter length while the clock runs. Then more is left than a full round.
  const sailed = mode !== 'focus' ? 1 : totalSeconds > 0 ? 1 - Math.min(1, remainingSeconds / totalSeconds) : 0;
  return <Sky sailed={sailed} isMoving={isRunning} />;
}
