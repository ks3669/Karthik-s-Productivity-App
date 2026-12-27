import { memo, type CSSProperties } from 'react';
import { useOptionalAppTheme, type ThemePalette } from '../theme/ThemeContext';
import './sea.css';

/** The trail behind the boat. */
const DOTS = 28;

export interface SeaProps {
  /** How far the boat is, from 0 at the quiet island to 1 at the colourful one. */
  sailed: number;
  /** The boat rocks and the trail hops. Otherwise the picture stands still. */
  isMoving?: boolean;
}

/**
 * A boat between two islands, below hills that are different in every look. All of it is drawn once.
 * What moves are the boat and the dots, and they are only shifted, so nothing has to be drawn again.
 * Every size is a part of the picture around it (sea.css), so nobody has to measure anything.
 */
export function Sea({ sailed, isMoving = false }: SeaProps) {
  const look = useOptionalAppTheme()?.effectivePalette ?? 'velvet';
  return (
    <div className="sea" data-moving={isMoving}>
      <Stars />
      <i className="sea-glow" />
      <i className="sea-edge" />
      <i className="sea-orb" />
      <Hills look={look} />
      <Glints />
      <div className="sea-isle is-start"><StartIsland /></div>
      {/* In twenty steps, because every new shade has to be drawn once. */}
      <div className="sea-isle is-far"><FarIsland awake={Math.round(sailed * 20) / 20} /></div>
      <div className="sea-way">
        <Trail shown={Math.ceil(sailed * (DOTS - 1))} />
        <div className="sea-boat" style={{ '--sailed': sailed } as CSSProperties}>
          <Boat />
          <Boat />
        </div>
      </div>
    </div>
  );
}

/** The same numbers every time, so the picture never changes by itself. */
const seeded = (seed: number) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

/** What the hills of a look are like. The first one is the farthest and the highest. */
interface Land {
  seed: number;
  /** How high each of the four may be, in parts of the sky. */
  high: readonly [number, number, number, number];
  /** Peaks like in the Alps (`peaks`), soft hills (`hills`), or rocks with a flat top (`rocks`). */
  shape: 'peaks' | 'hills' | 'rocks';
}
const LANDS: Record<ThemePalette, Land> = {
  velvet: { seed: 77, high: [0.36, 0.25, 0.14, 0.065], shape: 'peaks' },
  monochrome: { seed: 903, high: [0.42, 0.27, 0.13, 0.05], shape: 'peaks' },
  classic: { seed: 2711, high: [0.2, 0.15, 0.09, 0.045], shape: 'hills' },
  matcha: { seed: 419, high: [0.34, 0.26, 0.17, 0.08], shape: 'hills' },
  sandstone: { seed: 1523, high: [0.3, 0.2, 0.12, 0.055], shape: 'rocks' },
  lavender: { seed: 3307, high: [0.31, 0.2, 0.13, 0.06], shape: 'hills' }
};

/** The hills are drawn on a sheet of this size. It is laid on the water line and cut at the sides. */
const [WIDE, HIGH] = [1800, 300];

/** The line of one chain of hills: four waves of different lengths on top of each other. */
function ridge(seed: number, high: number, shape: Land['shape']): string {
  const pick = seeded(seed);
  const waves = [1.1, 2.3, 4.7, 9.1].map((often, at) => ({
    often: (often * (0.8 + pick() * 0.5) * WIDE) / 900, from: pick() * 7, strong: 1 / (1 + at * (shape === 'hills' ? 2.6 : 1.5))
  }));
  const all = waves.reduce((sum, { strong }) => sum + strong, 0);
  let line = `M0 ${HIGH}`;
  for (let x = 0; x <= WIDE; x += 6) {
    let up = waves.reduce((sum, { often, from, strong }) => {
      const wave = Math.sin((x / WIDE) * often * Math.PI + from);
      return sum + strong * (shape === 'peaks' ? 1 - Math.abs(wave) * 1.6 : wave);
    }, 0) / all;
    if (shape === 'rocks') up = Math.max(-0.75, Math.min(0.42, up * 1.9));
    line += `L${x} ${(HIGH - HIGH * high * (0.5 + up / 2)).toFixed(1)}`;
  }
  return `${line}V${HIGH}z`;
}

const Hills = memo(({ look }: { look: ThemePalette }) => {
  const { seed, high, shape } = LANDS[look];
  // The two near ones are round everywhere. Rocks close by would look like a wall.
  const lines = high.map((one, at) => ridge(seed + at * 1301, one, at < 2 ? shape : 'hills'));
  return (
    <svg className="sea-hills" viewBox={`0 0 ${WIDE} ${HIGH}`} preserveAspectRatio="xMidYMax slice">
      <defs>
        <linearGradient id="sea-mist" x1="0" y1="0" x2="0" y2="1">
          <stop className="sea-mist-end" offset="0" />
          <stop className="sea-mist-start" offset="1" />
        </linearGradient>
      </defs>
      <path className="sea-hill-1" d={lines[0]} />
      <path d={`M0 ${HIGH * 0.7}H${WIDE}V${HIGH}H0z`} fill="url(#sea-mist)" fillOpacity="0.7" />
      <path className="sea-hill-2" d={lines[1]} />
      <path d={`M0 ${HIGH * 0.8}H${WIDE}V${HIGH}H0z`} fill="url(#sea-mist)" fillOpacity="0.55" />
      <path className="sea-hill-3" d={lines[2]} />
      <path className="sea-hill-4" d={lines[3]} />
    </svg>
  );
});

/** Dots or short strokes in three groups. A group is one path, so hundreds of them cost nothing. */
function strewn(seed: number, count: number, draw: (pick: () => number) => { group: number; line: string }): string[] {
  const pick = seeded(seed);
  const groups = ['', '', ''];
  for (let i = 0; i < count; i += 1) {
    const { group, line } = draw(pick);
    groups[group] += line;
  }
  return groups;
}

const STARS = strewn(41, 120, (pick) => {
  const [x, y] = [pick() * 1000, pick() ** 1.5 * 720];
  return { group: Math.floor(pick() * 3), line: `M${x.toFixed(1)} ${y.toFixed(1)}h.01` };
});
/** Light on the water. Near the hills the strokes are short and close together. */
const GLINTS = strewn(97, 130, (pick) => {
  const near = pick() ** 1.7;
  const long = 14 + near * 90 * pick();
  return { group: Math.min(2, Math.floor(near * 3)), line: `M${(pick() * 1200).toFixed(1)} ${(3 + near * 88).toFixed(1)}h${long.toFixed(1)}` };
});
/** The way the light takes over the water, right below the sun or the moon. */
const LIGHT = strewn(59, 26, (pick) => {
  const near = pick();
  const long = (12 + near * 74) * (0.55 + pick() * 0.7);
  return { group: Math.min(2, Math.floor(near * 3)), line: `M${(50 - long / 2 + (pick() - 0.5) * 14).toFixed(1)} ${(3 + near * 88).toFixed(1)}h${long.toFixed(1)}` };
});

const strokes = (groups: string[]) => groups.map((line, at) => <path key={at} d={line} />);

const Stars = memo(() => (
  <svg className="sea-stars" viewBox="0 0 1000 1000" preserveAspectRatio="none">{strokes(STARS)}</svg>
));
const Glints = memo(() => (
  <>
    <svg className="sea-glints" viewBox="0 0 1200 100" preserveAspectRatio="none">{strokes(GLINTS)}</svg>
    <svg className="sea-light" viewBox="0 0 100 100" preserveAspectRatio="none">{strokes(LIGHT)}</svg>
  </>
));

const Trail = memo(({ shown }: { shown: number }) => (
  <div className="sea-trail">
    {Array.from({ length: DOTS }, (_, index) => (
      <i key={index} className={index < shown ? 'is-on' : undefined} style={{ '--at': index } as CSSProperties} />
    ))}
  </div>
));

export const Boat = memo(() => (
  <svg viewBox="0 0 100 132">
    <path className="sea-hull" d="M50 100V4h3v96z" />
    <path className="sea-sail" d="M57 6Q105 50 91 94H57z" />
    <path className="sea-sail-shade" d="M46 16Q16 58 20 94H46z" />
    <path className="sea-hull" d="M2 104H98Q88 126 70 128H28Q8 126 2 104z" />
    <path className="sea-lamp" d="M2 104H98L96 109H4z" />
  </svg>
));

export const StartIsland = memo(() => (
  <svg viewBox="0 0 240 240">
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

export const FarIsland = memo(({ awake }: { awake: number }) => (
  <svg className="sea-far-isle" viewBox="0 0 240 240" style={{ '--clear': `${Math.round(62 + 38 * awake)}%` } as CSSProperties}>
    <defs>
      <linearGradient id="sea-beam">
        <stop className="sea-beam-end" offset="0" />
        <stop className="sea-beam-start" offset="1" />
      </linearGradient>
    </defs>
    <path d="M-150 -34V70L212 25V19z" fill="url(#sea-beam)" />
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
    <g className="sea-mirror">
      <path className="sea-rose" d="M84 192h28v3H84zM90 201h18v3H90zM94 210h10v3H94z" />
      <path className="sea-lamp" d="M130 194h32v3h-32zM136 203h22v3h-22zM141 212h12v3h-12zM144 221h6v3h-6z" />
      <path className="sea-blue" d="M184 192h26v3h-26zM188 201h17v3h-17zM192 210h9v3h-9z" />
    </g>
  </svg>
));
