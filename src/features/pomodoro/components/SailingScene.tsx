import { memo, type CSSProperties } from 'react';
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
        <StartIsland />
        {/* In twenty steps, because every new shade has to be drawn once. */}
        <FarIsland awake={Math.round(sailed * 20) / 20} />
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

const Boat = memo(() => (
  <svg viewBox="0 0 100 132">
    <path className="sea-hull" d="M50 100V4h3v96z" />
    <path className="sea-sail" d="M57 6Q105 50 91 94H57z" />
    <path className="sea-sail-shade" d="M46 16Q16 58 20 94H46z" />
    <path className="sea-hull" d="M2 104H98Q88 126 70 128H28Q8 126 2 104z" />
    <path className="sea-lamp" d="M2 104H98L96 109H4z" />
  </svg>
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

const StartIsland = memo(() => (
  <svg className="scene-start" viewBox="0 0 240 240">
    <path className="sea-stone-deep" d="M34 142L52 66L70 142zM74 140L96 48L118 140z" />
    <path className="sea-stone" d="M0 136Q70 112 134 138Q182 156 226 172Q120 190 0 186z" />
    <path className="sea-stone-dark" d="M0 160Q90 150 226 172Q120 190 0 186z" />
    <path className="sea-stone-deep" d="M128 140V116H158V148z" />
    <path className="sea-stone-dark" d="M122 118L143 99L164 118z" />
    <path className="sea-lamp" d="M138 122h10v11h-10z" />
    <path className="sea-line" d="M192 162H238M202 162V180M232 162V180M232 162V132" />
    <circle className="sea-lamp" cx="232" cy="130" r="4" />
  </svg>
));

/** Where a house stands, how wide and high it is, and its colour. */
const HOUSES = [
  [124, 112, 28, 27, 'sea-blue'], [172, 104, 26, 29, 'sea-rose'],
  [86, 145, 30, 27, 'sea-clay'], [134, 143, 27, 34, 'sea-ochre'], [184, 144, 31, 27, 'sea-blue']
] as const;

const FarIsland = memo(({ awake }: { awake: number }) => (
  <svg className="scene-far" viewBox="0 0 240 240" style={{ '--awake': awake } as CSSProperties}>
    <defs>
      <linearGradient id="scene-beam">
        <stop className="sea-beam-end" offset="0" />
        <stop className="sea-beam-start" offset="1" />
      </linearGradient>
    </defs>
    <path d="M-150 -34V70L212 25V19z" fill="url(#scene-beam)" />
    <path className="sea-leaf-deep" d="M70 150Q136 64 200 66Q226 68 240 82V160H70z" />
    <path className="sea-tower" d="M203 78L208 30H221L226 78z" />
    <path className="sea-brick" d="M204.500 64L206 50H223L224.500 64zM207.300 37L208 30H221L221.700 37z" />
    <path className="sea-lamp" d="M206 14H223V30H206z" />
    <path className="sea-roof" d="M202 15L214.500 3L227 15z" />
    <path className="sea-leaf-dark" d="M46 166Q104 94 176 100Q216 102 240 118V170H46z" />
    <path className="sea-leaf" d="M6 170Q66 128 134 130Q200 130 240 142V170H6z" />
    {HOUSES.map(([x, y, w, h, colour]) => (
      <g key={x}>
        <path className={colour} d={`M${x} ${y}V${y - h}H${x + w}V${y}z`} />
        <path className="sea-shade" d={`M${x + w * 0.62} ${y}V${y - h}H${x + w}V${y}z`} />
        <path className="sea-roof" d={`M${x - 3} ${y - h}L${x + w / 2} ${y - h - w * 0.45}L${x + w + 3} ${y - h}z`} />
        <path className="sea-lamp" d={`M${x + w * 0.2} ${y - h * 0.68}h5v8h-5zM${x + w * 0.62} ${y - h * 0.68}h5v8h-5z`} />
      </g>
    ))}
    <path className="sea-leaf-dark" d="M66 154Q58 128 70 110Q82 128 74 154zM222 146Q213 116 226 98Q239 116 230 146z" />
    <g className="sea-rose">
      <circle cx="120" cy="126" r="9" />
      <circle cx="110" cy="131" r="7" />
    </g>
    <g className="sea-ochre">
      <circle cx="170" cy="129" r="8" />
      <circle cx="178" cy="133" r="6" />
    </g>
    <path className="sea-line" d="M115 134V150M173 134V150" />
    <path className="sea-sand" d="M4 170Q110 152 240 164V184Q90 188 4 170z" />
    {/* The lights of the houses on the water. */}
    <g className="scene-mirror">
      <path className="sea-rose" d="M84 192h28v3H84zM90 201h18v3H90zM94 210h10v3H94z" />
      <path className="sea-lamp" d="M130 194h32v3h-32zM136 203h22v3h-22zM141 212h12v3h-12zM144 221h6v3h-6z" />
      <path className="sea-blue" d="M184 192h26v3h-26zM188 201h17v3h-17zM192 210h9v3h-9z" />
    </g>
  </svg>
));
