import { useMemo, useRef, useState, type ReactNode } from 'react';
import { ignoreSecond } from '../../../core/ui/pressed';
import { useNarrow } from '../../../core/ui/useNarrow';
import { REST, partsOf } from '../../../domain/finance/find';
import type { Part } from '../../../domain/finance/types';
import { linesInside, linesOfPart } from '../shown';
import { useGoesOn } from '../useGoesOn';
import { count, dollars, inTime, shareWords } from '../words';
import { Amounts, BoxMap, withLine } from './BoxMap';
import { Beside } from './card/Beside';
import { InHead } from './card/InHead';
import { Named, Reading } from './card/Reading';
import { useRemembered } from './card/remembered';
import { textWidth } from './card/textWidth';
import type { ChartProps } from './card/types';
import { useWidth } from './card/useWidth';
import { colourOf, type DrawnProps, type One } from './drawn';
import { manyForFingers } from './forFingers';
import { Pie } from './Pie';
import './whereItWent.css';

const SHAPES = ['boxes', 'pie'] as const;
type Shape = (typeof SHAPES)[number];
const SHAPE_WORDS: Record<Shape, string> = { boxes: 'Boxes', pie: 'Pie' };

/** From this width on, in pixels, the names and numbers stand in a list beside the drawing. */
const WIDE = 560;
/** So much of the width the boxes have then. The ring needs less, and its names stand only in the list. */
const MAP = { boxes: 0.6, pie: 0.48 };
/** The height of the drawing. It never depends on the amounts, so nothing below it moves. */
const HEIGHT = { wide: 250, narrow: 260 };
/** On the smallest phones it is never higher than wide. So a small box stands upright there, and does not lie flat at the bottom. */
const sizeOf = (width: number, shape: Shape = 'boxes'): [number, number] => (width >= WIDE ? [Math.round(width * MAP[shape]), HEIGHT.wide] : [width, Math.min(HEIGHT.narrow, width)]);

/** '21% of what went out', and inside a category '30% of Groceries'. */
const shareOf = (one: One, whole?: string) => `${shareWords(one.share)} of ${whole ?? 'what went out'}`;
const aboutWords = (one: One, whole?: string) => `${shareOf(one, whole)}, ${count(one.count, 'payment')}`;

/**
 * What is drawn: all categories, or one of them as `split` with its companies. `shared` are those that have no box of
 * their own on a phone, because a finger could not hit it. They are in the last box then.
 */
function useDrawn({ rows, stretch }: Pick<ChartProps, 'rows' | 'stretch'>, splitBy: string | null, width: number) {
  const whole = useMemo(() => partsOf(rows, stretch), [rows, stretch]);
  return useMemo(() => {
    const manyOf = (some: readonly One[]) => (width < WIDE ? manyForFingers(some, ...withLine(sizeOf(width))) : null);
    const many = manyOf(whole);
    const parts = many === null ? whole : partsOf(rows, stretch, many);
    const splitIn = (some: readonly Part[]) => some.find(({ label }) => label === splitBy);
    const found = splitIn(parts);
    const few = found ? manyOf(found.inside) : null;
    const split = few === null ? found : splitIn(partsOf(rows, stretch, many ?? undefined, few));
    const all: One[] = (split?.inside ?? parts).filter(({ amount }) => amount > 0);
    const before: One[] = found?.inside ?? whole;
    return {
      parts, split, all,
      shared: before.filter(({ label }) => !all.some((one) => one.label === label)),
      hasMore: before.some(({ label }) => label === REST)
    };
  }, [rows, stretch, whole, splitBy, width]);
}

/** The same numbers as boxes or as a ring. This device remembers which. */
const Shapes = ({ shape, onShape }: { shape: Shape; onShape: (shape: Shape) => void }) => (
  <InHead>
    <div className="seg" role="group" aria-label="How it is drawn">
      {SHAPES.map((one) => <button key={one} type="button" aria-pressed={one === shape} onClick={() => onShape(one)}>{SHAPE_WORDS[one]}</button>)}
    </div>
  </InHead>
);

/** Where the money went: a box or a slice for every category, as big as its amount. One of them can be split by company. */
export function WhereItWent({ rows, stretch, onLead }: ChartProps) {
  const [splitBy, setSplitBy] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [shape, setShape] = useRemembered<Shape>('workspace.finance.where', SHAPES, 'boxes');
  const [place, width] = useWidth();
  const drawing = useRef<HTMLDivElement>(null);
  const isNarrow = useNarrow();
  const goesOn = useGoesOn();

  const { parts, split, all, shared, hasMore } = useDrawn({ rows, stretch }, splitBy, width);
  const biggest = all[0];
  if (!biggest) return <p className="finance-quiet">Nothing went out {inTime(stretch.months)}.</p>;

  const chosen = all.find(({ label }) => label === picked) ?? biggest;
  // The mouse only has a look. What was pressed stays chosen, and the buttons are for that.
  const read = all.find(({ label }) => label === pointed) ?? chosen;
  const whole = split ? undefined : parts.find(({ label }) => label === chosen.label);
  const canSplit = (whole?.inside.length ?? 0) > 1;
  const isWide = width >= WIDE;
  // Inside a category with a long name a small phone has no room for the payments. Then no company says them.
  const about = all.every((one) => textWidth(aboutWords(one, split?.label), 'ui') < width) ? aboutWords : shareOf;

  /**
   * Whoever goes on with the keys reads what is chosen, also while the mouse still rests on another box. The Tab key goes
   * down outside and comes up in here, so a key that comes up counts, too.
   */
  const forgetMouse = () => setPointed(null);
  const showLines = () => {
    if (split) onLead(linesInside(chosen, split, parts));
    else if (whole) onLead(linesOfPart(whole, parts));
  };
  /** Into one category, or back out of it. Other boxes come up under the finger, so a double tap stops here. */
  const turn = (into: string | null) => {
    ignoreSecond();
    setSplitBy(into);
    setPicked(into ? null : splitBy);
    forgetMouse();
    goesOn(() => drawing.current?.querySelector<HTMLElement>('[tabindex="0"]'));
  };
  const press = (label: string) => {
    // A press on the one that is chosen already goes into it.
    if (label === chosen.label && canSplit) return turn(label);
    setPicked(label);
    drawing.current?.querySelectorAll<HTMLElement>('[aria-pressed]')[all.findIndex((one) => one.label === label)]?.focus({ preventScroll: true });
  };

  // Not every box can be split. So the button that is always there stands at the edge, and never moves: at the right end
  // of the line on a computer, and first on a phone.
  const turning = canSplit
    ? <button type="button" className="btn plain is-strong" onClick={() => turn(chosen.label)}>Split by company</button>
    : split && <button type="button" className="btn plain is-strong" onClick={() => turn(null)}>Back to categories</button>;

  const drawn: DrawnProps = {
    ref: drawing, all, chosen, split,
    name: split ? `${split.label} by company` : 'Where it went, by category',
    wordsOf: (one) => `${one.label} ${dollars(one.amount)}, ${aboutWords(one, split?.label)}`,
    onPress: press,
    onPoint: setPointed,
    onEnter: showLines,
    onEscape: split && (() => turn(null))
  };
  const inRest = shared.length > 0 && <span>In {REST}: <Amounts of={shared} />{hasMore && ' and smaller ones'}.</span>;

  return (
    <div ref={place} onKeyDownCapture={forgetMouse} onKeyUp={forgetMouse}>
      <Shapes shape={shape} onShape={setShape} />
      <Reading words={<><Named name={read.label} amount={read.amount} />{' '}<span>{about(read, split?.label)}</span></>}>
        {!isNarrow && turning}
        <button type="button" className="btn plain is-strong" onClick={showLines}>Show these lines</button>
        {isNarrow && turning}
      </Reading>
      <div className="finance-where" data-wide={isWide || undefined}>
        <Drawing key={`${shape} ${splitBy}`} shape={shape} drawn={drawn} size={sizeOf(width, shape)} isWide={isWide} inRest={inRest} />
      </div>
    </div>
  );
}

interface DrawingProps {
  shape: Shape;
  drawn: DrawnProps;
  size: [number, number];
  isWide: boolean;
  /** What is in the last piece on a phone. */
  inRest: ReactNode;
}

/** The boxes or the ring, and the names with their numbers. A slice has no room for its name, so the ring always has them. */
function Drawing({ shape, drawn, size, isWide, inRest }: DrawingProps) {
  const { all, chosen, split, onPress, onPoint } = drawn;
  const list = (
    <Beside
      rows={all.map((one, at) => ({ key: one.label, name: one.label, dot: <i className="dot" {...colourOf(one, at, split)} />, amount: one.amount, share: one.share }))}
      chosen={chosen.label}
      onPress={onPress}
      onPoint={onPoint}
    />
  );
  if (shape === 'boxes') return <><BoxMap {...drawn} size={size} isWide={isWide}>{inRest}</BoxMap>{isWide && list}</>;
  return <><Pie {...drawn} width={size[0]} />{list}{!isWide && <p className="finance-unnamed">{inRest}</p>}</>;
}
