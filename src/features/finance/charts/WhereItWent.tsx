import { useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type Ref } from 'react';
import { ignoreSecond } from '../../../core/ui/pressed';
import { useNarrow } from '../../../core/ui/useNarrow';
import { REST, partsOf } from '../../../domain/finance/find';
import type { Category, Part, PartInside } from '../../../domain/finance/types';
import { inkOf } from '../colours';
import { linesInside, linesOfPart } from '../shown';
import { useGoesOn } from '../useGoesOn';
import { count, dollars, inTime, shareWords, wholeDollars } from '../words';
import { wordsIn } from './boxNames';
import { GAP, boxBeside, boxesOf, type Box } from './boxes';
import { Beside } from './card/Beside';
import { Named, Reading } from './card/Reading';
import { textWidth } from './card/textWidth';
import type { ChartProps } from './card/types';
import { InHead } from './card/InHead';
import { useRemembered } from './card/remembered';
import { useWidth } from './card/useWidth';
import { boxesForFingers, isForFinger, manyForFingers } from './forFingers';
import { Pie } from './Pie';
import './whereItWent.css';

/** From this width on, in pixels, the names and numbers stand in a list beside the drawing. */
const WIDE = 560;
/** So much of the width the drawing has then. */
const MAP = 0.6;
/** The height of the drawing. It never depends on the amounts, so nothing below it moves. */
const HEIGHT = { wide: 250, narrow: 260 };
/** On the smallest phones it is never higher than wide. So a small box stands upright there, and does not lie flat at the bottom. */
const sizeOf = (width: number): [number, number] => (width >= WIDE ? [Math.round(width * MAP), HEIGHT.wide] : [width, Math.min(HEIGHT.narrow, width)]);
/** How much ink each box has, the biggest first, in percent. */
const INK = [19, 15, 12.5, 10.5, 9, 8, 7, 6];
/** In the dark a faint box is harder to tell from the card, so there even the palest one has more. */
const INK_DARK = [23, 20, 18, 16.5, 15, 14, 13, 12];
/** The line of paper after the last box is outside. So the drawing ends where its last box ends. */
const withLine = ([width, height]: [number, number]): [number, number] => [width + GAP, height + GAP];

const SHAPES = ['boxes', 'pie'] as const;
/** How strong the colour of each company is inside one category. The biggest has all of it. */
const INSIDE = [1, 0.84, 0.7, 0.58, 0.48, 0.4, 0.33, 0.28];

/** One box: a category, or a company inside it. */
type One = Part | PartInside;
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

/** Where the money went: a box for every category, as big as its amount. One of them can be split by company. */
export function WhereItWent({ rows, stretch, onLead }: ChartProps) {
  const [splitBy, setSplitBy] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [pointed, setPointed] = useState<string | null>(null);
  const [shape, setShape] = useRemembered<(typeof SHAPES)[number]>('workspace.finance.where', SHAPES, 'boxes');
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
    drawing.current?.querySelectorAll<HTMLElement>('button')[all.findIndex((one) => one.label === label)]?.focus({ preventScroll: true });
  };

  // Not every box can be split. So the button that is always there stands at the edge, and never moves: at the right end
  // of the line on a computer, and first on a phone.
  const turning = canSplit
    ? <button type="button" className="btn plain is-strong" onClick={() => turn(chosen.label)}>Split by company</button>
    : split && <button type="button" className="btn plain is-strong" onClick={() => turn(null)}>Back to categories</button>;

  /** The colour of a category. All companies inside one have the colour of it. */
  const colourOf = (one: One, at: number) => {
    const of = split ?? one;
    return { ...inkOf('category' in of ? (of.category as Category) : undefined), style: { '--strength': `${INK[at] ?? 6}%`, '--strength-dark': `${INK_DARK[at] ?? 12}%`, ...(split ? { '--part': INSIDE[at] ?? 0.28, '--part-dot': INSIDE[at] ?? 0.28 } : {}) } as CSSProperties };
  };
  const isPie = shape === 'pie';

  return (
    <div ref={place} onKeyDownCapture={forgetMouse} onKeyUp={forgetMouse}>
      <InHead>
        <div className="seg" role="group" aria-label="How it is drawn">
          {SHAPES.map((one) => (
            <button key={one} type="button" aria-pressed={one === shape} onClick={() => setShape(one)}>{one === 'pie' ? 'Pie' : 'Boxes'}</button>
          ))}
        </div>
      </InHead>
      <Reading words={<><Named name={read.label} amount={read.amount} />{' '}<span>{about(read, split?.label)}</span></>}>
        {!isNarrow && turning}
        <button type="button" className="btn plain is-strong" onClick={showLines}>Show these lines</button>
        {isNarrow && turning}
      </Reading>
      <div className="finance-where" data-wide={isWide || undefined}>
        {isPie ? (
          <Pie
            all={all}
            chosen={chosen.label}
            width={sizeOf(width)[0]}
            colourOf={colourOf}
            under={split?.label ?? 'went out'}
            onPress={press}
            onPoint={setPointed}
          />
        ) : <Boxes
          colourOf={colourOf}
          key={splitBy}
          ref={drawing}
          all={all}
          chosen={chosen}
          size={sizeOf(width)}
          name={split ? `${split.label} by company` : 'Where it went, by category'}
          wordsOf={(one) => `${one.label} ${dollars(one.amount)}, ${aboutWords(one, split?.label)}`}
          isWide={isWide}
          shared={shared}
          hasMore={hasMore}
          onPress={press}
          onPoint={setPointed}
          onEnter={showLines}
          onEscape={split ? () => turn(null) : undefined}
        />}
        {(isWide || isPie) && (
          <Beside
            rows={all.map((one, at) => ({ key: one.label, name: one.label, dot: <i className="dot" {...colourOf(one, at)} />, amount: one.amount, share: one.share }))}
            chosen={chosen.label}
            onPress={press}
            onPoint={setPointed}
          />
        )}
      </div>
    </div>
  );
}

interface BoxesProps {
  ref: Ref<HTMLDivElement>;
  all: One[];
  chosen: One;
  colourOf: (one: One, at: number) => { style?: CSSProperties };
  size: [number, number];
  name: string;
  /** All that the reading line would say about one of them, for a screen reader. */
  wordsOf: (one: One) => string;
  /** The names stand beside the drawing, so those without room need no sentence below it. */
  isWide: boolean;
  /** Those without a box of their own. They are in 'Everything else', and `hasMore` says that smaller ones are in it, too. */
  shared: readonly One[];
  hasMore: boolean;
  onPress: (label: string) => void;
  onPoint: (label: string | null) => void;
  onEnter: () => void;
  onEscape?: () => void;
}

/** Without its line of paper. Beside a very large payment a small one is thinner than that line, and would have no size at all. */
const thick = (length: number) => Math.max(2, length - GAP);
const placeOf = ({ x, y, w, h }: Box) => ({ left: x, top: y, width: thick(w), height: thick(h) });

/** The drawing itself. The keyboard comes to the chosen box, and the arrows go to the one beside it. */
function Boxes({ ref, all, chosen, colourOf, size: [width, height], name, wordsOf, isWide, shared, hasMore, onPress, onPoint, onEnter, onEscape }: BoxesProps) {
  const boxes = useMemo(
    () => (isWide ? boxesOf(all.map(({ amount }) => amount), ...withLine([width, height])) : boxesForFingers(all, ...withLine([width, height]))),
    [all, isWide, width, height]
  );
  const words = useMemo(() => wordsIn(all, boxes), [all, boxes]);
  const unnamed = all.filter((_, at) => words[at] === 'none');

  const onKey = (event: KeyboardEvent) => {
    const at = all.indexOf(chosen);
    const next = all[boxBeside(boxes, at, event.key)];
    if (event.key === 'Enter') onEnter();
    else if (event.key === 'Escape' && onEscape) onEscape();
    else if (next && next !== chosen) onPress(next.label);
    else return;
    event.preventDefault();
    event.stopPropagation();
  };

  return (
    <div className="fade-in">
      <div ref={ref} className="finance-boxes" role="group" aria-label={name} style={{ width, height }} onKeyDown={onKey}>
        {all.map((one, at) => (
          <button
            key={one.label}
            type="button"
            {...colourOf(one, at)}
            style={{ ...colourOf(one, at).style, ...placeOf(boxes[at]!), '--strength': `${INK[at] ?? 6}%`, '--strength-dark': `${INK_DARK[at] ?? 12}%` } as CSSProperties}
            tabIndex={one === chosen ? 0 : -1}
            aria-pressed={one === chosen}
            aria-label={wordsOf(one)}
            data-words={words[at]}
            data-thin={(!isWide && !isForFinger(boxes[at]!)) || undefined}
            onClick={() => onPress(one.label)}
            onPointerMove={({ pointerType }) => pointerType === 'mouse' && onPoint(one.label)}
            onPointerLeave={() => onPoint(null)}
          >
            {words[at] !== 'none' && <span>{one.label}</span>}
            {(words[at] === 'both' || words[at] === 'small') && <span>{wholeDollars(one.amount)}</span>}
          </button>
        ))}
      </div>
      {!isWide && (
        <p className="finance-unnamed">
          {unnamed.length > 0 && <span aria-hidden="true">Not named above: <Amounts of={unnamed} />. </span>}
          {shared.length > 0 && <span>In {REST}: <Amounts of={shared} />{hasMore && ' and smaller ones'}.</span>}
        </p>
      )}
    </div>
  );
}

/** 'Health $362, Home $244' */
const Amounts = ({ of }: { of: readonly One[] }) => of.map(({ label, amount }, at) => <span key={label}>{at > 0 && ', '}{label} <b>{wholeDollars(amount)}</b></span>);
