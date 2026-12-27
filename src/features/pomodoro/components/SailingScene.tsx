import { memo, type CSSProperties } from 'react';
import { Boat, FarIsland, StartIsland } from '../../../core/ui/Sea';
import type { PomodoroMode } from '../PomodoroContext';
import { ClockWords, type ClockWordsProps } from './ClockWords';
import './scene.css';

/** The trail behind the boat. */
const DOTS = 28;

/**
 * The clock above a boat. In a focus round it sails from the quiet island to the colourful one, and in
 * a break it rests there. Only the boat and the dots of the trail move, and only while the clock runs:
 * they are shifted as they are, so nothing has to be drawn again (see scene.css).
 */
export function SailingScene({ mode, ...clock }: ClockWordsProps & { mode: PomodoroMode }) {
  const { totalSeconds, remainingSeconds } = clock;
  // Somebody can choose a shorter length while the clock runs. Then more is left than a full round.
  const sailed = mode !== 'focus' ? 1 : totalSeconds > 0 ? 1 - Math.min(1, remainingSeconds / totalSeconds) : 0;
  return (
    <div className="scene" data-running={clock.isRunning}>
      <div className="scene-view" aria-hidden="true">
        <Backdrop />
        <div className="scene-start"><StartIsland /></div>
        {/* In twenty steps, because every new shade has to be drawn once. */}
        <div className="scene-far"><FarIsland awake={Math.round(sailed * 20) / 20} /></div>
        <div className="scene-way">
          <Trail shown={Math.ceil(sailed * (DOTS - 1))} />
          <div className="scene-boat" style={{ '--sailed': sailed } as CSSProperties}>
            <Boat />
          </div>
        </div>
      </div>
      <ClockWords {...clock} />
    </div>
  );
}

const Trail = memo(({ shown }: { shown: number }) => (
  <div className="scene-trail">
    {Array.from({ length: DOTS }, (_, index) => (
      <i key={index} className={index < shown ? 'is-on' : undefined} style={{ '--at': index } as CSSProperties} />
    ))}
  </div>
));

const STARS = [
  [60, 60], [118, 118], [176, 34], [232, 92], [300, 150], [344, 52], [398, 104], [452, 22], [520, 70], [570, 130],
  [640, 40], [702, 100], [748, 18], [806, 64], [868, 128], [930, 36], [1000, 88], [1056, 24], [1110, 110], [1160, 58]
];

const Backdrop = memo(() => (
  <>
    <svg className="scene-sky" viewBox="0 0 1200 300" preserveAspectRatio="xMidYMax slice">
      {STARS.map(([x, y], index) => (
        <circle key={x} className="sea-star" cx={x} cy={y} r={index % 3 ? 1 : 1.5} opacity={index % 2 ? 0.3 : 0.55} />
      ))}
      <path className="sea-far" d="M0 252C160 214 260 262 400 236S640 168 790 214S1040 252 1200 206V300H0z" />
      <path className="sea-near" d="M0 280C140 252 300 284 450 268S700 226 860 262S1080 280 1200 258V300H0z" />
    </svg>
    <i className="scene-moon" />
    <div className="scene-water" />
  </>
));
